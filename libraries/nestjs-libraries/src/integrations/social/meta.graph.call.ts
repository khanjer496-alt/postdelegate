import {
  BadBody,
  MissingPermission,
  PlatformLimit,
  RefreshToken,
  RefreshTransient,
} from '@gitroom/nestjs-libraries/integrations/social.abstract';
import { getSsrfSafeDispatcher } from '@gitroom/nestjs-libraries/dtos/webhooks/ssrf.safe.dispatcher';

const metaRequest = (url: string, init: RequestInit = {}) =>
  fetch(url, {
    ...init,
    signal: AbortSignal.timeout(30_000),
    // @ts-ignore - undici-only option, not in the lib.dom RequestInit type
    dispatcher: getSsrfSafeDispatcher(),
  });

// Renews the long-lived token of an Instagram or Threads login, both answer
// the same way. Only Meta saying the token is no longer valid (190) asks for a
// reconnect; without an answer the token still works, and the next refresh
// tries again
export const metaRefreshToken = async (url: string): Promise<string> => {
  const response = await metaRequest(url).catch(() => undefined);
  const body = await response?.json().catch(() => ({}));
  if (body?.access_token) {
    return body.access_token;
  }
  if (Number(body?.error?.code) === 190) {
    throw new Error('The access token is no longer valid');
  }
  throw new RefreshTransient();
};

// 100/33: the object does not exist (any more), or this token may not see it
const isGone = (error: any) =>
  Number(error?.code) === 100 && Number(error?.error_subcode) === 33;

// One Graph call of the engagement features (PD_FF_ENGAGEMENT), shared by
// the Meta providers (Facebook and Threads answer errors the same way). It
// is sent once, without this.fetch's retries, so a call a quota refused is
// not sent again, and Meta's permission and rate limit errors become
// messages for the customer. The publishing paths never use it.
// A delete needs a positive receipt. Two "missing or invisible" errors
// cannot distinguish a removed post from a channel that lost access.
export const metaGraphCall = async (
  provider: { identifier: string; network: string },
  url: string,
  init: RequestInit,
  allow: string,
  limit: string,
  goneUrl?: string
) => {
  const response = await metaRequest(url, init);
  const body = await response.json().catch(() => ({}));
  if (response.ok && !body?.error) {
    if (init.method === 'DELETE') {
      const target = decodeURIComponent(new URL(url).pathname.split('/').pop() || '');
      const confirmed = body === true || body?.success === true;
      if (!confirmed || (body?.deleted_id != null && String(body.deleted_id) !== target)) {
        throw new BadBody(provider.identifier, '{}', '{}',
          `${provider.network} could not confirm the post was deleted. Check the network before trying again.`);
      }
    }
    return body;
  }

  const code = Number(body?.error?.code);
  if (goneUrl && isGone(body?.error)) {
    const read = await metaRequest(goneUrl).catch(() => undefined);
    const readBody = await read?.json().catch(() => ({}));
    throw new BadBody(
      provider.identifier,
      JSON.stringify(readBody || {}),
      '{}',
      read?.ok && readBody?.id
        ? `${provider.network} did not delete the post, it is still there. Try again later, or delete it only in PostDelegate.`
        : `${provider.network} could not confirm the post was deleted. Check the network before trying again.`
    );
  }
  // 10 and 200-299 are Graph's permission errors: the token was granted
  // without the permission this call needs
  if (code === 10 || (code >= 200 && code <= 299)) {
    throw new MissingPermission(
      `Reconnect ${provider.network} to allow ${allow}.`
    );
  }
  if (response.status === 429 || [4, 17, 32, 613].includes(code)) {
    throw new PlatformLimit(limit);
  }
  if (code === 190) {
    throw new RefreshToken(
      provider.identifier,
      JSON.stringify(body),
      '{}',
      `${provider.network} access token expired`
    );
  }
  throw new BadBody(
    provider.identifier,
    JSON.stringify(body),
    '{}',
    body?.error?.message || `${provider.network} did not answer, try again`
  );
};
