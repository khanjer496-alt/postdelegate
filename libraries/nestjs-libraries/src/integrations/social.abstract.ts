import { timer } from '@gitroom/helpers/utils/timer';
import { Integration } from '@prisma/client';
import {
  AuthTokenDetails,
  PendingCheckResponse,
} from '@gitroom/nestjs-libraries/integrations/social/social.integrations.interface';
import { ApplicationFailure } from '@temporalio/activity';
import { setHeartbeatDetails } from '@gitroom/nestjs-libraries/temporal/temporal.heartbeat';
import {
  getSsrfSafeAxios,
  getSsrfSafeDispatcher,
} from '@gitroom/nestjs-libraries/dtos/webhooks/ssrf.safe.dispatcher';
import sharp from 'sharp';
import { createReadStream, readFileSync, statSync } from 'fs';
import { resolve, sep } from 'path';
import { Readable } from 'stream';
import { DashboardFunction } from '@gitroom/nestjs-libraries/integrations/dashboard.function.decorator';

// Media reads answer headers in well under a second and the chunk sizes the
// providers ask for finish in under two, with the slowest healthy read we
// measured at about eleven, so two minutes is only ever reached by a stalled
// transfer.
const MEDIA_READ_TIMEOUT = 120_000;

// AbortSignal.timeout rejects with a TimeoutError, which undici may surface
// directly or wrap as the cause of the fetch rejection.
const isReadTimeout = (err: any) =>
  err?.name === 'TimeoutError' || err?.cause?.name === 'TimeoutError';

export const stripQuery = (url: string) => {
  try {
    const parsed = new URL(url);
    return `${parsed.origin}${parsed.pathname}`;
  } catch (err) {
    return url.split('?')[0];
  }
};

export type ValidityMedia = {
  path: string;
  thumbnail?: string;
  alt?: string;
};

// Temporal serializes the whole ApplicationFailure (message + details) into the
// workflow history and ships it over gRPC, which has a hard frame limit (4MB by
// default). Provider error messages/bodies can be huge (full HTML error pages,
// base64 media echoed back, stack traces), so we cap every string that goes into
// the failure to keep the history small and avoid "GRPC Message too large".
const MAX_FAILURE_MESSAGE = 2_000;
const MAX_FAILURE_FIELD = 4_000;

export function truncateForTemporal(value: any, max: number): string {
  if (value === null || value === undefined) {
    return '';
  }

  const str = typeof value === 'string' ? value : safeStringify(value);
  if (str.length <= max) {
    return str;
  }

  return `${str.slice(0, max)}… [truncated ${str.length - max} chars]`;
}

// An error we caught ourselves can be two very different things: a message the
// platform sent back, which the customer should read, or one of our own
// failures - a bad decrypt, a parse error quoting the bytes it tried to parse,
// a missing file, a dropped socket - which they must never see on a post.
// Only the first kind comes back from here; the raw text still goes into the
// failure's json, where support can find it.
//
// It judges what an error IS (its class and its node code), not how its
// message reads, because a message can say anything. It is meant for an
// arbitrary caught error, not for the curated strings a provider's
// handleErrors already returns - those are platform messages and should be
// passed through as they are.
export const platformReason = (err: unknown): string | undefined => {
  const error = err as any;
  const message = error?.message;
  if (typeof message !== 'string') {
    return undefined;
  }

  const text = message.trim();
  // a stack trace, a page of HTML or an empty string is never a sentence for a
  // customer
  if (!text || text.length > 300 || text.includes('\n')) {
    return undefined;
  }

  // thrown by our own code or by the runtime, never by a platform.
  // TokenEncryptionError is ours and reads like a sentence - it names
  // TOKEN_ENCRYPTION_KEY, and it carries no code - so the name is the only
  // thing that stops it. Matching the name fails closed: an unrelated error
  // that happened to be named this is hidden, not leaked
  if (
    /^(TypeError|ReferenceError|SyntaxError|RangeError|EvalError|URIError|AssertionError|TokenEncryptionError)$/.test(
      String(error?.name || '')
    )
  ) {
    return undefined;
  }

  // node tags its filesystem, network, crypto and internal errors with a code
  // (ENOENT, ECONNRESET, ERR_OSSL_BAD_DECRYPT, ERR_INVALID_ARG_TYPE...)
  if (/^(E[A-Z0-9_]{2,}|ERR_)/.test(String(error?.code || ''))) {
    return undefined;
  }

  // openssl reports a failed decryption as error:1C800064:... with no code on
  // some node builds, and that message can be followed by what we decrypted
  if (/^error:[0-9a-f]{8}:/i.test(text)) {
    return undefined;
  }

  return text;
};

// The cause a workflow carried back from a provider's RefreshToken, as the
// customer may read it in the "connect it again" notification. 'Unknown Error'
// is the placeholder a provider's handleErrors leaves when it could not map
// the response at all, so it is not a message for a customer either, and an
// empty cause must not leave a stray space in the sentence.
const UNMAPPED_FAILURE = 'Unknown Error';

export const providerCause = (cause?: string | null): string | undefined => {
  const text = (cause || '').trim();
  if (!text || text === UNMAPPED_FAILURE) {
    return undefined;
  }

  return text;
};

export class RefreshToken extends ApplicationFailure {
  constructor(identifier: string, json: string, body: BodyInit, message = '') {
    super(
      truncateForTemporal(message, MAX_FAILURE_MESSAGE),
      'refresh_token',
      true,
      [
        {
          identifier,
          json: truncateForTemporal(json, MAX_FAILURE_FIELD),
          body: truncateForTemporal(body, MAX_FAILURE_FIELD),
        },
      ]
    );
  }
}

// A `disconnect` error means the platform will keep rejecting this channel no
// matter how many times the token is refreshed (e.g. TikTok's daily active
// user cap): the channel must be disconnected so the user re-connects it,
// possibly through another provider (see MIGRATE_PROVIDERS).
export class Disconnect extends ApplicationFailure {
  constructor(identifier: string, json: string, body: BodyInit, message = '') {
    super(
      truncateForTemporal(message, MAX_FAILURE_MESSAGE),
      'disconnect',
      true,
      [
        {
          identifier,
          json: truncateForTemporal(json, MAX_FAILURE_FIELD),
          body: truncateForTemporal(body, MAX_FAILURE_FIELD),
        },
      ]
    );
  }
}

// The platform already accepted the post (it is live) but a follow-up mutation
// on it failed (e.g. YouTube rejected the thumbnail after the upload): the post
// still ends in ERROR, yet its platform id / URL must survive so the user can
// reach the live post instead of re-publishing it. The post activity records
// them and rethrows as BadBody, like Disconnect.
export class PublishedWithError extends ApplicationFailure {
  constructor(
    identifier: string,
    public readonly postDbId: string,
    public readonly releaseId: string,
    public readonly releaseURL: string,
    message = ''
  ) {
    super(
      truncateForTemporal(message, MAX_FAILURE_MESSAGE),
      'published_with_error',
      true,
      [{ identifier, postDbId, releaseId, releaseURL }]
    );
  }
}

export function rangeReadFailure(response: {
  status: number;
  statusText: string;
  ok: boolean;
}) {
  return JSON.stringify({
    status: response.status,
    statusText: response.statusText,
    ok: response.ok,
  });
}

export class BadBody extends ApplicationFailure {
  constructor(identifier: string, json: string, body: BodyInit, message = '') {
    super(truncateForTemporal(message, MAX_FAILURE_MESSAGE), 'bad_body', true, [
      {
        identifier,
        json: truncateForTemporal(json, MAX_FAILURE_FIELD),
        body: truncateForTemporal(body, MAX_FAILURE_FIELD),
      },
    ]);
  }
}

export class NotEnoughScopes {
  constructor(
    public message = 'Not enough scopes, when choosing a provider, please add all the scopes'
  ) {}
}

// The channel's token was granted without a permission this call needs (an
// optional one the customer did not tick, or one added after they connected):
// reconnecting the channel asks for it again. The message is written by the
// provider for the customer, e.g. "Reconnect Threads to allow ...".
export class MissingPermission extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MissingPermission';
  }
}

// The platform's quota for this call is used up for now (a daily search or
// delete limit). The message is written by the provider for the customer.
export class PlatformLimit extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PlatformLimit';
  }
}

// A failed call of the Messages inbox (PD_FF_MESSAGES). `reconnect`: the
// token no longer works; `permission`: the platform refused for a permission,
// which the token may lack or the account or app may not allow yet (the inbox
// checks which); `window`: the platform refused a reply outside its messaging
// window; `billing`: the platform could not charge the customer's own
// account; `unconfirmed`: a send got no answer, it may or may not have gone
// out; `unavailable`: any other failure. `detail` is a sentence the provider
// wrote for the person (never the platform's response). Never attach the
// upstream response, URL or token.
export type MessagingFailure =
  | 'reconnect'
  | 'permission'
  | 'window'
  | 'billing'
  | 'unconfirmed'
  | 'unavailable';
// A token check that could not reach the platform (network, 5xx): thrown by
// refreshToken, it leaves the channel as it is instead of asking for a
// reconnect, and the next refresh checks again
export class RefreshTransient extends Error {
  constructor() {
    super('The token could not be checked right now');
  }
}

export class MessagingFailed extends Error {
  constructor(public reason: MessagingFailure, public detail?: string) {
    super(`Messaging failed: ${reason}`);
  }
}

// An explicit read failure, distinct from a successful empty analytics dataset.
// Never attach the upstream response, request URL, token or exception cause.
export class AnalyticsUnavailable extends Error {
  constructor() {
    super('Analytics are temporarily unavailable. Try again later.');
  }
}

// A read that returned some cards while another request failed. The caller may
// show what it has but must not cache it as if it were complete.
const partialAnalytics = new WeakSet<object>();
export const markPartialAnalytics = <T extends object>(result: T): T => {
  partialAnalytics.add(result);
  return result;
};
export const isPartialAnalytics = (result: unknown): boolean =>
  typeof result === 'object' && result !== null && partialAnalytics.has(result);

function safeStringify(obj: any) {
  const seen = new WeakSet();

  return JSON.stringify(obj, (key, value) => {
    if (typeof value === 'object' && value !== null) {
      if (seen.has(value)) {
        return '[Circular]';
      }
      seen.add(value);
    }
    return value;
  });
}

export abstract class SocialAbstract {
  abstract identifier: string;
  maxConcurrentJob = 1;

  public handleErrors(
    body: string,
    status: number
  ):
    | {
        type: 'refresh-token' | 'bad-body' | 'retry' | 'disconnect';
        value: string;
      }
    | undefined {
    return undefined;
  }

  /**
   * When a provider is migrated to another one (MIGRATE_PROVIDERS env), the two
   * apps return different app-scoped ids, so a reconnect is matched to the
   * existing channel by profile instead. Override when a provider pair needs a
   * different matching rule.
   */
  public migrationMatch(
    auth: Pick<AuthTokenDetails, 'id' | 'username'>,
    integration: Integration
  ): boolean {
    return !!auth.username && auth.username === integration.profile;
  }

  /**
   * Server-side replacement for the old client-side `checkValidity`.
   * Validates the media attached to a post (and its comments) against the
   * provider rules. Returns `true` when valid, or an error message string.
   *
   * `posts` mirrors the client shape: the outer array is the main post followed
   * by each comment, the inner array is the media items for that entry.
   *
   * `texts` holds the text of each of them as `post` receives it, for the
   * rules that depend on the text (e.g. a caption limit with media).
   *
   * Note: video-duration validations that used to run in the browser are not
   * re-implemented here (no ffmpeg dependency). Image-dimension checks use sharp.
   */
  async checkValidity(
    posts: Array<ValidityMedia[]>,
    settings: any,
    additionalSettings: any[],
    texts?: string[]
  ): Promise<string | true> {
    return true;
  }

  /**
   * Providers that return a `pending` PostResponse from `post` / `comment` must
   * override this with a single, read-only status check (no loops, no timers) -
   * the polling loop lives in the post workflow, where a retry is harmless.
   *
   * The defaults throw so a provider that returns `pending` without overriding
   * fails loudly on the first test post instead of silently completing with a
   * bogus releaseURL. They are unreachable for providers that never return
   * `pending`.
   */
  public async checkPostStatus(
    accessToken: string,
    pendingData: any,
    integration: Integration
  ): Promise<PendingCheckResponse> {
    // 'Unknown Error' keeps this developer guard out of the user-facing
    // post.error (changeState only surfaces curated bad_body messages)
    throw new BadBody(
      this.identifier,
      '{"error":"checkPostStatus is not implemented for this provider"}',
      '{}',
      'Unknown Error'
    );
  }

  /** Runs the mutations left after `checkPostStatus` returns `ready`. Same contract as `checkPostStatus`. */
  public async finalizePost(
    accessToken: string,
    pendingData: any,
    integration: Integration
  ): Promise<PendingCheckResponse> {
    throw new BadBody(
      this.identifier,
      '{"error":"finalizePost is not implemented for this provider"}',
      '{}',
      'Unknown Error'
    );
  }

  // axios flavor of the SSRF-safe dispatcher that `this.fetch` applies - for
  // providers that need axios (form-data / stream uploads). Never call plain
  // axios with a user-influenced URL.
  protected getSsrfSafeAxios() {
    return getSsrfSafeAxios();
  }

  protected assetBoolean(value: boolean | string) {
    if (typeof value === 'string') {
      return value.toLowerCase() === 'true';
    }
    return value || false;
  }

  /** Reads the pixel dimensions of an image via sharp (works for http or local paths). */
  protected async getImageDimensions(
    path: string
  ): Promise<{ width: number; height: number }> {
    // Stored media paths are relative (e.g. "uploads/x.png"); resolve them to a
    // fetchable URL the same way posts.service.updateMedia does.
    const url =
      path?.indexOf('http') === -1
        ? `${process.env.FRONTEND_URL}/${path}`
        : path;
    setHeartbeatDetails(`read media ${stripQuery(url)}`);
    const { width = 0, height = 0 } = await sharp(
      await this.readOrFetch(url)
    ).metadata();
    return { width, height };
  }

  // Reads the whole media into memory: used for images, which the providers
  // hand straight to sharp. Lives here rather than in a helper so it can
  // classify a stall like the ranged reads below do.
  protected async readOrFetch(path: string, retried = false): Promise<Buffer> {
    if (path.indexOf('http') !== 0) {
      return readFileSync(this.localMediaPath(path));
    }

    try {
      return (
        // the media path is user-influenced, so it goes through the same
        // SSRF-safe client as every other outbound media read
        (
          await this.getSsrfSafeAxios()({
            url: path,
            method: 'GET',
            responseType: 'arraybuffer',
            // Same stall as the ranged reads: headers arrive fast and the body
            // then stops, and without a deadline the read never settles and
            // holds the activity's worker slot. Images are a few MB and arrive
            // in about a second.
            signal: AbortSignal.timeout(MEDIA_READ_TIMEOUT),
          })
        ).data
      );
    } catch (err: any) {
      // axios reports an aborted signal as a canceled request
      if (err?.code !== 'ERR_CANCELED' && !isReadTimeout(err)) {
        throw err;
      }

      if (!retried) {
        return this.readOrFetch(path, true);
      }

      throw new BadBody(
        '',
        JSON.stringify({
          timeoutMs: MEDIA_READ_TIMEOUT,
          path: stripQuery(path),
        }),
        Buffer.from('{}'),
        'We could not read the media for this post, so it was not published'
      );
    }
  }

  // Resolves the total byte size of the media without loading it into memory:
  // a HEAD request for remote URLs, statSync for local files.
  protected async mediaSize(path: string, identifier = ''): Promise<number> {
    if (path.indexOf('http') === 0) {
      // the media path is user-influenced, keep the SSRF-safe dispatcher that
      // this.fetch applies to every other outbound request. identity encoding
      // so content-length matches the bytes a later GET actually streams
      // (fetch transparently decompresses encoded bodies).
      setHeartbeatDetails(`media size ${stripQuery(path)}`);
      const head = await fetch(path, {
        method: 'HEAD',
        headers: { 'accept-encoding': 'identity' },
        dispatcher: getSsrfSafeDispatcher(),
      } as any);
      const length = Number(head.headers.get('content-length'));
      // A failed HEAD can still carry a content-length (of the error body),
      // and a zero/NaN size would poison chunk-count math downstream.
      if (!head.ok || !Number.isFinite(length) || length <= 0) {
        throw new BadBody(
          identifier,
          '{}',
          Buffer.from('{}'),
          'Could not determine the media size for upload'
        );
      }
      return length;
    }

    return statSync(this.localMediaPath(path, identifier)).size;
  }

  // Media that isn't a remote url is read from the worker's disk. The stored
  // path is user-influenced, so only a file inside UPLOAD_DIRECTORY is ever
  // opened: resolve() collapses any `..` segments before the comparison, the
  // same check the frontend /api/uploads route makes.
  protected localMediaPath(path: string, identifier = '') {
    const base = process.env.UPLOAD_DIRECTORY
      ? resolve(process.env.UPLOAD_DIRECTORY)
      : '';
    const filePath = resolve(path);
    if (!base || !filePath.startsWith(base + sep)) {
      throw new BadBody(
        identifier,
        JSON.stringify({ path }),
        Buffer.from('{}'),
        'The media for this post is not in the upload directory, so it was not published'
      );
    }

    return filePath;
  }

  // Reads a single [start, end] byte range into memory. Used by providers whose
  // chunked-upload APIs require a Buffer per segment: only one small chunk is
  // resident at a time, never the whole file.
  protected async mediaChunk(
    path: string,
    start: number,
    end: number,
    identifier = '',
    retried = false
  ): Promise<Buffer> {
    if (path.indexOf('http') === 0) {
      setHeartbeatDetails(`media chunk ${start}-${end} ${stripQuery(path)}`);
      try {
        const response = await fetch(path, {
          headers: {
            Range: `bytes=${start}-${end}`,
            'accept-encoding': 'identity',
          },
          dispatcher: getSsrfSafeDispatcher(),
          // The store answers the headers in well under a second and then
          // stops mid-body. Without a deadline that read never settles, and
          // the activity keeps its worker slot until the process restarts: a
          // startToCloseTimeout fails the activity on the server but does not
          // stop the function, which nothing here subscribes to cancellation
          // to notice. Healthy reads of these chunk sizes finish in under 2s.
          signal: AbortSignal.timeout(MEDIA_READ_TIMEOUT),
        } as any);
        // Anything but 206 means the server ignored the Range header: buffering
        // response.body here would silently load the whole file into memory and
        // upload corrupted chunks.
        if (response.status !== 206) {
          await response.body?.cancel().catch(() => {});
          throw new BadBody(
            identifier,
            rangeReadFailure(response),
            Buffer.from('{}'),
            `Media server did not honor the range request (status ${response.status})`
          );
        }
        return Buffer.from(await response.arrayBuffer());
      } catch (err) {
        if (!isReadTimeout(err)) {
          throw err;
        }

        // A stall is transient and nothing has been sent to the platform yet,
        // so read the same range once more before giving up.
        if (!retried) {
          return this.mediaChunk(path, start, end, identifier, true);
        }

        // BadBody rather than a retryable error: the read already retried
        // itself, and repeating the publish would re-read the same media and
        // re-upload everything already sent while holding the provider's
        // queue slot. The message is what the user is shown.
        throw new BadBody(
          identifier,
          JSON.stringify({ timeoutMs: MEDIA_READ_TIMEOUT, start, end }),
          Buffer.from('{}'),
          'We could not read the media for this post, so it was not published'
        );
      }
    }

    const filePath = this.localMediaPath(path, identifier);
    return new Promise((resolve, reject) => {
      const chunks: Buffer[] = [];
      createReadStream(filePath, { start, end })
        .on('data', (chunk) => chunks.push(chunk as Buffer))
        .on('end', () => resolve(Buffer.concat(chunks)))
        .on('error', reject);
    });
  }

  // Opens the media as a Node stream. The media path is user-influenced, so
  // remote URLs go through the same SSRF-safe dispatcher as every other
  // outbound request - never fetch these with plain axios/fetch.
  protected async mediaStream(
    path: string,
    identifier = ''
  ): Promise<Readable> {
    if (path.indexOf('http') !== 0) {
      return createReadStream(this.localMediaPath(path, identifier));
    }

    // identity encoding so the streamed byte count matches the size mediaSize
    // reported - a decompressed body would overflow any declared length.
    const response = await fetch(path, {
      headers: { 'accept-encoding': 'identity' },
      dispatcher: getSsrfSafeDispatcher(),
    } as any);

    if (!response.ok || !response.body) {
      throw new BadBody(
        identifier,
        '{}',
        Buffer.from('{}'),
        'Could not read the media for upload'
      );
    }

    return Readable.fromWeb(response.body as any);
  }

  // Streamed request bodies can't be replayed by this.fetch's retry, so
  // providers wrap streamed uploads in a factory that rebuilds the request
  // (re-opening its source streams) on every attempt. Errors carrying a
  // `response` (axios errors, or a thrown { response: { status, data } })
  // go through the same retry and handleErrors classification rules as
  // this.fetch; anything else is rethrown untouched so Temporal keeps its
  // usual retry behavior.
  protected async runStreamedUpload<T>(
    func: () => Promise<T>,
    identifier = '',
    totalRetries = 0
  ): Promise<T> {
    try {
      return await func();
    } catch (err: any) {
      if (!err?.response) {
        throw err;
      }

      const status = err.response.status || 500;
      const data = err.response.data;
      // '|| {}' / "|| '{}'" match this.fetch, which never hands handleErrors
      // an empty string.
      const json =
        (typeof data === 'string' ? data : safeStringify(data || {})) || '{}';
      const handleError = this.handleErrors(json, status);

      if (
        totalRetries <= 2 &&
        (status === 429 ||
          (status === 500 && !handleError) ||
          handleError?.type === 'retry' ||
          json.includes('rate_limit_exceeded') ||
          json.includes('Rate limit'))
      ) {
        await timer(5000);
        return this.runStreamedUpload(func, identifier, totalRetries + 1);
      }

      if (handleError?.type === 'disconnect') {
        throw new Disconnect(identifier, json, '{}', handleError?.value);
      }

      if (
        (status === 401 &&
          (handleError?.type === 'refresh-token' || !handleError)) ||
        handleError?.type === 'refresh-token'
      ) {
        throw new RefreshToken(identifier, json, '{}', handleError?.value);
      }

      throw new BadBody(
        identifier,
        json,
        '{}',
        handleError?.value || 'Unknown Error'
      );
    }
  }

  @DashboardFunction()
  public async mention(
    token: string,
    d: { query: string },
    id: string,
    integration: Integration
  ): Promise<
    | { id: string; label: string; image: string; doNotCache?: boolean }[]
    | { none: true }
  > {
    return { none: true };
  }

  async runInConcurrent<T>(
    func: (...args: any[]) => Promise<T>,
    ignoreConcurrency?: boolean
  ) {
    let globalErr = {};
    let value: any;
    try {
      value = await func();
    } catch (err) {
      // Already classified by the provider (e.g. mediaSize/mediaChunk): keep
      // its message instead of re-wrapping it as 'Unknown Error'.
      if (
        err instanceof BadBody ||
        err instanceof RefreshToken ||
        err instanceof Disconnect
      ) {
        throw err;
      }
      const handle = this.handleErrors(safeStringify(err), 200);
      value = { err: true, value: 'Unknown Error', ...(handle || {}) };
      globalErr = err;
    }

    if (value && value?.err && value?.value) {
      if (value.type === 'refresh-token') {
        throw new RefreshToken(
          '',
          safeStringify({}),
          {} as any,
          value.value || ''
        );
      }
      if (value.type === 'disconnect') {
        throw new Disconnect(
          '',
          safeStringify(globalErr),
          {} as any,
          value.value || ''
        );
      }
      throw new BadBody(
        '',
        safeStringify(globalErr),
        {} as any,
        value.value || ''
      );
    }

    return value;
  }

  async fetch(
    url: string,
    options: RequestInit = {},
    identifier = '',
    totalRetries = 0,
    ignoreConcurrency = false,
    message = ''
  ): Promise<Response> {
    // A platform that accepts the connection and then goes silent leaves the
    // activity with nothing logged until startToCloseTimeout. Record the call
    // first so the timeout failure names it. Query string is dropped - some
    // providers carry access_token there and details are stored by Temporal.
    setHeartbeatDetails(`fetch ${stripQuery(url)}`);

    const request = await fetch(url, {
      ...options,
      // @ts-ignore - undici-only option, not in the lib.dom RequestInit type
      dispatcher: (options as any).dispatcher ?? getSsrfSafeDispatcher(),
    });

    if (request.status === 200 || request.status === 201) {
      return request;
    }

    let json = '{}';
    try {
      json = await request.text();
    } catch (err) {
      json = '{}';
    }

    if (totalRetries > 2) {
      // Include the platform's actual response body so the failure is
      // diagnosable, instead of an empty '{}'.
      throw new BadBody(identifier, json, options.body || '{}', message);
    }

    const handleError = this.handleErrors(json || '{}', request.status);

    if (
      request.status === 429 ||
      (request.status === 500 && !handleError) ||
      json.includes('rate_limit_exceeded') ||
      json.includes('Rate limit')
    ) {
      await timer(5000);
      return this.fetch(
        url,
        options,
        identifier,
        totalRetries + 1,
        ignoreConcurrency,
        handleError?.value || 'Unknown Error'
      );
    }

    if (handleError?.type === 'retry') {
      await timer(5000);
      return this.fetch(
        url,
        options,
        identifier,
        totalRetries + 1,
        ignoreConcurrency,
        handleError?.value || 'Unknown Error'
      );
    }

    if (handleError?.type === 'disconnect') {
      throw new Disconnect(identifier, json, options.body!, handleError?.value);
    }

    if (
      (request.status === 401 &&
        (handleError?.type === 'refresh-token' || !handleError)) ||
      handleError?.type === 'refresh-token'
    ) {
      throw new RefreshToken(
        identifier,
        json,
        options.body!,
        handleError?.value
      );
    }

    throw new BadBody(
      identifier,
      json,
      options.body!,
      handleError?.value || 'Unknown Error'
    );
  }

  optionalScopes: string[] = [];
  get analyticsAvailable() {
    return true;
  }
  get plugsAvailable() {
    return true;
  }
  get commentsAvailable() {
    return true;
  }
  // boosting posts with an ad account (PD_FF_ADS), off unless the provider
  // implements it and its ad permissions are requested
  get adsAvailable() {
    return false;
  }
  get mentionsAvailable() {
    return true;
  }
  get searchAvailable() {
    return true;
  }
  get replyToPostAvailable() {
    return true;
  }
  get deletePublishedAvailable() {
    return true;
  }

  // Deletes each item of one published row (a post sent to several
  // communities or channels, PD_FF_ENGAGEMENT). A failure after some were
  // deleted carries how many went (partialDelete) beside its message, so
  // the caller says so whatever the message becomes.
  protected async deleteEach(
    what: string,
    items: string[],
    remove: (item: string) => Promise<void>
  ) {
    let done = 0;
    for (const item of items) {
      try {
        await remove(item);
        done++;
      } catch (err) {
        if (done && err && typeof err === 'object') {
          Object.assign(err, { partialDelete: { done, total: items.length, what } });
        }
        throw err;
      }
    }
  }

  // One REST delete of a published item (PD_FF_ENGAGEMENT): resolves only
  // when it is gone. A 404 (or 410) counts as deleted only when reading the
  // item back answers 404 or 410 too, and the account or blog it lived in
  // (containerUrl) still reads fine, so a renamed blog or a dead instance is
  // never taken for a deleted post.
  protected async verifiedDelete(
    network: string,
    url: string,
    headers: Record<string, string>,
    options: {
      readUrl?: string;
      method?: string;
      body?: BodyInit;
      containerUrl: string;
    }
  ) {
    const { readUrl = url, method = 'DELETE', body, containerUrl } = options;
    const call = (verb: string, to: string) =>
      fetch(to, {
        method: verb,
        headers,
        signal: AbortSignal.timeout(30_000),
        ...(verb === method && body ? { body } : {}),
        // @ts-ignore - undici-only option; blocks SSRF to internal IPs
        dispatcher: getSsrfSafeDispatcher(),
      });
    const response = await call(method, url);
    if (response.ok) {
      return;
    }
    const text = await response.text().catch(() => '');
    if (response.status === 404 || response.status === 410) {
      const read = await call('GET', readUrl).catch(() => undefined);
      if (read?.status === 404 || read?.status === 410) {
        const container = await call('GET', containerUrl).catch(() => undefined);
        if (container?.ok) {
          return;
        }
        // no answer or a 5xx is the network being down for a moment; a 4xx
        // means the account or blog itself is gone or renamed
        throw new BadBody(
          this.identifier,
          text,
          '{}',
          !container || container.status >= 500
            ? `${network} could not confirm the post was deleted. Try again in a moment.`
            : `${network} could not confirm the post was deleted. Check it on ${network}, then delete it only in PostDelegate.`
        );
      }
      throw new BadBody(
        this.identifier,
        text,
        '{}',
        read?.ok
          ? `${network} did not delete the post, it is still there. Try again later, or delete it only in PostDelegate.`
          : `${network} could not confirm the post was deleted. Try again in a moment.`
      );
    }
    if (response.status === 401) {
      throw new RefreshToken(this.identifier, text, '{}', `${network} access expired`);
    }
    if (response.status === 403) {
      throw new MissingPermission(
        `Reconnect ${network} to allow PostDelegate to delete posts there.`
      );
    }
    if (response.status === 429) {
      throw new PlatformLimit(
        `${network} is limiting requests right now. Try again later, or delete it only in PostDelegate.`
      );
    }
    throw new BadBody(
      this.identifier,
      text,
      '{}',
      `${network} did not delete the post. Try again in a moment.`
    );
  }

  // the Messages inbox is only offered by providers that request a messaging
  // permission (PD_FF_MESSAGES)
  get messagesAvailable() {
    return false;
  }

  // Explicit allowlist: an env typo must never request an unreviewed permission.
  requestedScopes(minimum: string[]) {
    const identifier = this.identifier;
    const enabled = (
      process.env[
        `${identifier.toUpperCase().replace(/-/g, '_')}_OPTIONAL_SCOPES`
      ] || ''
    )
      .split(/[\s,]+/)
      .filter(Boolean);
    return [
      ...minimum,
      ...this.optionalScopes.filter((scope) => enabled.includes(scope)),
    ];
  }

  private grantedScopes(got: string | string[]) {
    if (Array.isArray(got)) return got;
    try {
      return decodeURIComponent(got || '')
        .split(/[\s,]+/)
        .filter(Boolean);
    } catch {
      return [];
    }
  }

  scopeWarnings(got: string | string[]) {
    const granted = this.grantedScopes(got);
    return this.requestedScopes([])
      .filter((scope) => !granted.includes(scope))
      .map(
        (scope) =>
          `Connected for publishing. Optional permission ${scope} was not granted; features that need it are unavailable.`
      );
  }

  checkScopes(required: string[], got: string | string[]) {
    const granted = this.grantedScopes(got);
    const minimum = required.filter(
      (scope) => !this.optionalScopes.includes(scope)
    );
    if (!minimum.every((scope) => granted.includes(scope))) {
      throw new NotEnoughScopes();
    }
    return true;
  }
}
