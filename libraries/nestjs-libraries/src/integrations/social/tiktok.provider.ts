import {
  AnalyticsData,
  AccountStats,
  AuthTokenDetails,
  PendingCheckResponse,
  PostDetails,
  PostResponse,
  RecentPostStat,
  SocialProvider,
  ViewsMetric,
} from '@gitroom/nestjs-libraries/integrations/social/social.integrations.interface';
import dayjs from 'dayjs';
import { makeSecureId } from '@gitroom/nestjs-libraries/services/make.secure.id';
import {
  BadBody,
  Disconnect,
  RefreshToken,
  RefreshTransient,
  SocialAbstract,
  ValidityMedia,
  rangeReadFailure,
} from '@gitroom/nestjs-libraries/integrations/social.abstract';
import {
  TikTokDto,
  TIKTOK_CONSENT_MESSAGE,
} from '@gitroom/nestjs-libraries/dtos/posts/providers-settings/tiktok.dto';
import { tikTokPostFailureReason } from '@gitroom/nestjs-libraries/integrations/social/tiktok.publish.failure';
import {
  recordTikTokPublicationSubmission,
  recordTikTokPublishStatus,
} from '@gitroom/nestjs-libraries/integrations/social/tiktok.publish.progress';
import { timer } from '@gitroom/helpers/utils/timer';
import { setHeartbeatDetails } from '@gitroom/nestjs-libraries/temporal/temporal.heartbeat';
import { createReadStream, statSync } from 'fs';
import { resolve, sep } from 'path';
import { spawn } from 'child_process';
import { Readable } from 'stream';
import { getSsrfSafeDispatcher } from '@gitroom/nestjs-libraries/dtos/webhooks/ssrf.safe.dispatcher';
import { Integration } from '@prisma/client';
import { Rules } from '@gitroom/nestjs-libraries/chat/rules.description.decorator';
import { DashboardFunction } from '@gitroom/nestjs-libraries/integrations/dashboard.function.decorator';
import { isSafePublicHttpsUrl } from '@gitroom/nestjs-libraries/dtos/webhooks/webhook.url.validator';

type TikTokCreatorInfo = {
  creatorUsername: string;
  creatorNickname: string;
  privacyLevelOptions: string[];
  commentDisabled: boolean;
  duetDisabled: boolean;
  stitchDisabled: boolean;
  maxDurationSeconds: number;
  publicPostingAvailable: boolean;
};

export type TikTokProfileInfo = {
  username?: string;
  profileUrl?: string;
  bioDescription?: string;
  isVerified?: boolean;
};

// TikTok profile links open on TikTok itself; anything else is dropped so the
// composer never renders a link TikTok did not send.
export const safeTikTokProfileUrl = (value: unknown): string | undefined => {
  if (typeof value !== 'string' || value.length > 2048) return undefined;
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    return url.protocol === 'https:' &&
      (host === 'tiktok.com' || host.endsWith('.tiktok.com'))
      ? url.toString()
      : undefined;
  } catch {
    return undefined;
  }
};

// Until TikTok's Direct Post audit passes, an unaudited app can only post
// "Only me" posts, to accounts set to private; anything else fails when it
// publishes (unaudited_client_can_only_post_to_private_accounts). Set
// TIKTOK_DIRECT_POST_PUBLIC=true once the audit is approved.
// Local uploads (STORAGE_PROVIDER=local) are stored as
// `${FRONTEND_URL}/uploads/...` URLs on this server. TikTok cannot pull those
// when the site is behind access control or the host is not a verified URL
// prefix, so a video URL that maps to an existing file inside UPLOAD_DIRECTORY
// is sent with FILE_UPLOAD instead. Any other URL (hosted media such as the
// media bucket) is left alone and keeps PULL_FROM_URL.
export const tikTokLocalUploadPath = (path?: string): string | undefined => {
  const frontend = (process.env.FRONTEND_URL || '').replace(/\/+$/, '');
  const uploadDirectory = process.env.UPLOAD_DIRECTORY;
  const prefix = `${frontend}/uploads/`;
  if (!path || !frontend || !uploadDirectory || !path.startsWith(prefix)) {
    return undefined;
  }
  let relative: string;
  try {
    relative = decodeURIComponent(path.slice(prefix.length).split(/[?#]/)[0]);
  } catch {
    return undefined;
  }
  const base = resolve(uploadDirectory);
  const file = resolve(base, relative);
  if (!file.startsWith(base + sep)) {
    return undefined;
  }
  try {
    return statSync(file).isFile() ? file : undefined;
  } catch {
    return undefined;
  }
};

export const isTikTokPublicPostingApproved = () =>
  ['true', 'on'].includes(
    (process.env.TIKTOK_DIRECT_POST_PUBLIC || '').trim().toLowerCase()
  );
export const TIKTOK_PRIVATE_ONLY_NOTICE =
  'TikTok is still reviewing PostDelegate for public posting. Until it approves, posts published straight to TikTok can only be set to "Only me", and the TikTok account has to be private.';

export const TIKTOK_ONLY_ME_UNTIL_APPROVED_MESSAGE =
  'Until TikTok approves PostDelegate for public posting, TikTok only publishes posts set to "Only me". Choose "Only me" in the composer to post now.';

export const TIKTOK_DAILY_APP_LIMIT_MESSAGE =
  "TikTok's daily posting limit for this app has been reached. Try again later.";

// a token lasts two hours, even if TikTok still answers with a day
const TOKEN_SECONDS = 2 * 60 * 60;

@Rules(
  [
    'TikTok can have one video or one picture or multiple pictures, it cannot be without an attachment.',
    'content_posting_method=UPLOAD does not publish: it only sends the media to the user inbox of the TikTok app, where the user must manually complete and publish it within 24 hours or it is discarded. Posts created or changed through this connection always use UPLOAD: content_posting_method is left out or set to UPLOAD. content_posting_method=DIRECT_POST is only available in the PostDelegate composer, where TikTok requires the user to confirm the account, who can see the post and the Music Usage Confirmation; a DIRECT_POST request here is refused. A post made through this connection goes to the user TikTok inbox, and a TikTok post that was set up as a Direct Post in the composer can only be changed in the composer.',
    'With content_posting_method=UPLOAD, video inbox uploads accept only media; the user adds the caption inside TikTok. Photo inbox uploads also accept the photo title and description. In UPLOAD mode video_made_with_ai, privacy_level, duet, stitch, comment, autoAddMusic, brand_content_toggle and brand_organic_toggle are not applied. Those settings require DIRECT_POST.',
    'video_made_with_ai, duet and stitch are applied by this integration to video posts only. They are not sent when the attachment is a picture.',
  ].join(' ')
)

// No deletePublishedPost: TikTok's Content Posting API has no endpoint to
// delete a published video, so the network delete is never offered.
export class TiktokProvider extends SocialAbstract implements SocialProvider {
  identifier = 'tiktok';
  observesPublicationProgress = true;
  name = 'TikTok';
  isBetweenSteps = false;
  convertToJPEG = true;
  // TikTok wants creators to post their own content, not feed items
  autoPostUnsupported = true;
  optionalScopes = ['video.list', 'user.info.profile', 'user.info.stats'];
  override get analyticsAvailable() {
    return ['user.info.stats', 'video.list'].every((scope) =>
      this.scopes.includes(scope)
    );
  }
  get scopes() {
    return this.requestedScopes([
      'user.info.basic',
      'video.publish',
      'video.upload',
    ]);
  }
  override maxConcurrentJob = 10000;
  dto = TikTokDto;
  editor = 'normal' as const;

  // analytics() only totals the latest videos for today, so the daily gains
  // come from the history of each video's view count
  viewsMetric: ViewsMetric = { post: ['Views'] };
  maxLength() {
    return 2000;
  }

  // UPLOAD only drops the media into the creator's TikTok inbox
  publishedLabel(settings: Partial<TikTokDto>) {
    return settings?.content_posting_method === 'UPLOAD'
      ? 'Sent to TikTok inbox'
      : undefined;
  }

  postFailureReason(response: unknown) {
    const reason = tikTokPostFailureReason(response);
    return reason
      ? { reason, message: this.handleErrors(reason)?.value }
      : undefined;
  }

  publishedLinkLabel(settings: Partial<TikTokDto>) {
    return settings?.content_posting_method === 'UPLOAD'
      ? 'Open TikTok inbox'
      : undefined;
  }

  private isVideo(path: string) {
    return /\.(mp4|mov|webm)(?:[?#]|$)/i.test(path || '');
  }

  override async checkValidity(
    items: Array<ValidityMedia[]>
  ): Promise<string | true> {
    const [firstItems] = items ?? [];
    if ((firstItems?.length ?? 0) === 0) {
      return 'Add a video, or one or more photos, to post to TikTok';
    }
    if (
      (firstItems?.length ?? 0) > 1 &&
      firstItems?.some((p) => this.isVideo(p?.path))
    ) {
      return 'TikTok takes one video or several photos, not both';
    } else if (
      firstItems?.length !== 1 &&
      this.isVideo(firstItems?.[0]?.path)
    ) {
      return 'TikTok takes one video per post, remove the other files';
    }

    // TikTok fails the whole photo post when a single image is oversized, and
    // the status only says `picture_size_check_failed` without naming it.
    if (firstItems?.every((p) => !this.isVideo(p?.path))) {
      const dimensions = await Promise.all(
        firstItems?.map((p) => this.getImageDimensions(p?.path)) ?? []
      );
      const tooBig = dimensions.findIndex(
        (p) => Math.min(p?.width ?? 0, p?.height ?? 0) > 1080
      );
      if (tooBig > -1) {
        return `Image ${tooBig + 1} is ${dimensions[tooBig]?.width}x${
          dimensions[tooBig]?.height
        }, TikTok allows a maximum of 1080px on the shorter side`;
      }
    }
    return true;
  }

  override handleErrors(body: string):
    | {
        type: 'refresh-token' | 'bad-body' | 'disconnect';
        value: string;
      }
    | undefined {
    // Authentication/Authorization errors - require re-authentication
    if (body.indexOf('access_token_invalid') > -1) {
      return {
        type: 'refresh-token' as const,
        value:
          'Access token invalid, please re-authenticate your TikTok account',
      };
    }

    if (body.indexOf('scope_not_authorized') > -1) {
      return {
        type: 'bad-body' as const,
        value:
          'Missing required permissions, please re-authenticate with all scopes',
      };
    }

    if (body.indexOf('scope_permission_missed') > -1) {
      return {
        type: 'bad-body' as const,
        value: 'Additional permissions required, please re-authenticate',
      };
    }

    // Rate limiting errors
    if (body.indexOf('rate_limit_exceeded') > -1) {
      return {
        type: 'bad-body' as const,
        value: 'TikTok API rate limit exceeded, please try again later',
      };
    }

    if (body.indexOf('file_format_check_failed') > -1) {
      return {
        type: 'bad-body' as const,
        value: 'File format is invalid, please check video specifications',
      };
    }

    if (body.indexOf('app_version_check_failed') > -1) {
      return {
        type: 'bad-body' as const,
        value:
          'In order to use the TikTok upload feature, you have to update your app to the latest version',
      };
    }

    if (body.indexOf('duration_check_failed') > -1) {
      return {
        type: 'bad-body' as const,
        value: 'Video duration is invalid, please check video specifications',
      };
    }

    if (body.indexOf('frame_rate_check_failed') > -1) {
      return {
        type: 'bad-body' as const,
        value: 'Video frame rate is invalid, please check video specifications',
      };
    }

    if (body.indexOf('video_pull_failed') > -1) {
      return {
        type: 'bad-body' as const,
        value: 'Failed to pull video from URL, please check the URL',
      };
    }

    if (body.indexOf('photo_pull_failed') > -1) {
      return {
        type: 'bad-body' as const,
        value: 'Failed to pull photo from URL, please check the URL',
      };
    }

    if (body.indexOf('spam_risk_user_banned_from_posting') > -1) {
      return {
        type: 'bad-body' as const,
        value:
          'Account banned from posting, please check TikTok account status',
      };
    }

    if (body.indexOf('spam_risk_text') > -1) {
      return {
        type: 'bad-body' as const,
        value: 'TikTok detected potential spam in the post text',
      };
    }

    if (body.indexOf('spam_risk_too_many_posts') > -1) {
      return {
        type: 'bad-body' as const,
        value:
          'TikTok says your daily post limit reached, please try again tomorrow',
      };
    }

    if (body.indexOf('spam_risk_too_many_pending_share') > -1) {
      return {
        type: 'bad-body' as const,
        value:
          'TikTok limits pending posts to 5 within any 24-hour period. Please check your TikTok inbox in the TikTok mobile app and try again after 24 hours.',
      };
    }

    if (body.indexOf('spam_risk_user_banned_from_posting') > -1) {
      return {
        type: 'bad-body' as const,
        value:
          'Account banned from posting, please check TikTok account status',
      };
    }

    if (body.indexOf('spam_risk') > -1) {
      return {
        type: 'bad-body' as const,
        value: 'TikTok detected potential spam',
      };
    }

    // TikTok's daily cap on active creators for this app (an app-wide quota,
    // not a problem with the account): keep the channel connected and ask the
    // user to try again later, as TikTok's Direct Post guidelines require.
    if (body.indexOf('reached_active_user_cap') > -1) {
      return {
        type: 'bad-body' as const,
        value: TIKTOK_DAILY_APP_LIMIT_MESSAGE,
      };
    }

    if (
      body.indexOf('unaudited_client_can_only_post_to_private_accounts') > -1
    ) {
      return {
        type: 'bad-body' as const,
        value: 'App not approved for public posting, contact support',
      };
    }

    if (body.indexOf('url_ownership_unverified') > -1) {
      return {
        type: 'bad-body' as const,
        value:
          'You have to upload the picture/video to PostDelegate when sending a URL',
      };
    }

    if (body.indexOf('privacy_level_option_mismatch') > -1) {
      return {
        type: 'bad-body' as const,
        value: 'Privacy level mismatch, please check privacy settings',
      };
    }

    // Content/Format validation errors
    if (body.indexOf('invalid_file_upload') > -1) {
      return {
        type: 'bad-body' as const,
        value: 'Invalid file format or specifications not met',
      };
    }

    if (body.indexOf('invalid_params') > -1) {
      return {
        type: 'bad-body' as const,
        value: 'Invalid request parameters, please check content format',
      };
    }

    // Server errors
    if (body.indexOf('internal') > -1) {
      return {
        type: 'bad-body' as const,
        value: 'There is a problem with TikTok servers, please try again later',
      };
    }

    // Generic TikTok API errors
    if (body.indexOf('picture_size_check_failed') > -1) {
      return {
        type: 'bad-body' as const,
        value:
          'Media size not supported by TikTok: images up to 1080px on the shorter side, videos at least 360px on both sides',
      };
    }

    if (body.indexOf('TikTok API error') > -1) {
      return {
        type: 'bad-body' as const,
        value: 'TikTok API error, please try again',
      };
    }

    // Fall back to parent class error handling
    return undefined;
  }

  // Only TikTok saying the refresh token is no longer valid asks for a
  // reconnect; without an answer the next use of the channel tries again. The
  // request is never cut short: TikTok may have replaced the refresh token
  // already, and the new one would be lost
  async refreshToken(refreshToken: string): Promise<AuthTokenDetails> {
    const value = {
      client_key: process.env.TIKTOK_CLIENT_ID!,
      client_secret: process.env.TIKTOK_CLIENT_SECRET!,
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
    };

    const response = await fetch(
      'https://open.tiktokapis.com/v2/oauth/token/',
      {
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        method: 'POST',
        body: new URLSearchParams(value).toString(),
      }
    ).catch(() => undefined);
    const body = await response?.json().catch(() => ({}));
    if (body?.error === 'invalid_grant') {
      throw new Error('The refresh token is no longer valid');
    }
    if (!body?.access_token) {
      console.error(
        'tiktok: could not refresh a token',
        response?.status,
        body?.error
      );
      throw new RefreshTransient();
    }

    // the refresh token we sent has stopped working: the new one is returned
    // right away, a failed profile request would lose it
    return {
      refreshToken: body.refresh_token,
      expiresIn: Math.min(
        Number(body.expires_in) || TOKEN_SECONDS,
        TOKEN_SECONDS
      ),
      accessToken: body.access_token,
      id: '',
      name: '',
      picture: '',
      username: '',
    };
  }

  async generateAuthUrl() {
    const state = makeSecureId(16);

    return {
      url:
        'https://www.tiktok.com/v2/auth/authorize/' +
        `?client_key=${process.env.TIKTOK_CLIENT_ID}` +
        `&redirect_uri=${encodeURIComponent(
          `${
            process?.env?.FRONTEND_URL?.indexOf('https') === -1
              ? 'https://redirectmeto.com/'
              : ''
          }${process?.env?.FRONTEND_URL}/integrations/social/tiktok`
        )}` +
        `&state=${state}` +
        `&response_type=code` +
        // always show TikTok's consent page with the requested scopes, even
        // when the user already authorized the app (TikTok skips it otherwise)
        `&disable_auto_auth=1` +
        `&scope=${encodeURIComponent(this.scopes.join(','))}`,
      codeVerifier: state,
      state,
    };
  }

  async authenticate(params: {
    code: string;
    codeVerifier: string;
    refresh?: string;
  }) {
    const value = {
      client_key: process.env.TIKTOK_CLIENT_ID!,
      client_secret: process.env.TIKTOK_CLIENT_SECRET!,
      code: params.code,
      grant_type: 'authorization_code',
      code_verifier: params.codeVerifier,
      redirect_uri: `${
        process?.env?.FRONTEND_URL?.indexOf('https') === -1
          ? 'https://redirectmeto.com/'
          : ''
      }${process?.env?.FRONTEND_URL}/integrations/social/tiktok`,
    };

    const { access_token, refresh_token, scope, expires_in } = await (
      await fetch('https://open.tiktokapis.com/v2/oauth/token/', {
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        method: 'POST',
        body: new URLSearchParams(value).toString(),
      })
    ).json();

    this.checkScopes(this.scopes, scope);
    const scopeWarnings = this.scopeWarnings(scope);

    const {
      data: {
        user: { avatar_url, display_name, open_id },
      },
    } = await (
      await fetch(
        'https://open.tiktokapis.com/v2/user/info/?fields=open_id,avatar_url,display_name,union_id',
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${access_token}`,
          },
        }
      )
    ).json();

    // Direct Post creator info provides the username without user.info.profile.
    const username = await this.creatorUsername(access_token);

    return {
      scopeWarnings,
      id: open_id.replace(/-/g, ''),
      name: display_name,
      accessToken: access_token,
      refreshToken: refresh_token,
      expiresIn: Math.min(Number(expires_in) || TOKEN_SECONDS, TOKEN_SECONDS),
      picture: avatar_url,
      username,
    };
  }

  composerNotice() {
    return isTikTokPublicPostingApproved()
      ? undefined
      : TIKTOK_PRIVATE_ONLY_NOTICE;
  }

  @DashboardFunction()
  async creatorInfo(accessToken: string): Promise<TikTokCreatorInfo> {
    const response = await (
      await this.fetch(
        'https://open.tiktokapis.com/v2/post/publish/creator_info/query/',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json; charset=UTF-8',
            Authorization: `Bearer ${accessToken}`,
          },
        }
      )
    ).json();

    // A spam_risk_* code means the creator can't make more posts at this
    // moment: stop and ask to try again later (a ban keeps its own message).
    // Rejected requests already get these messages from handleErrors.
    const code = String(response?.error?.code || '');
    if (code === 'reached_active_user_cap') {
      throw new BadBody(
        'tiktok-creator-info',
        JSON.stringify(response),
        '{}',
        TIKTOK_DAILY_APP_LIMIT_MESSAGE
      );
    }
    if (code.indexOf('spam_risk') === 0) {
      throw new BadBody(
        'tiktok-creator-info',
        JSON.stringify(response),
        '{}',
        code === 'spam_risk_user_banned_from_posting'
          ? this.handleErrors(code)!.value
          : "TikTok says this account can't make more posts right now. Try again later."
      );
    }

    const data = response?.data;
    if (
      response?.error?.code !== 'ok' ||
      !Array.isArray(data?.privacy_level_options) ||
      !data.privacy_level_options.every(
        (option: unknown) => typeof option === 'string'
      ) ||
      typeof data.comment_disabled !== 'boolean' ||
      typeof data.duet_disabled !== 'boolean' ||
      typeof data.stitch_disabled !== 'boolean' ||
      !Number.isFinite(data.max_video_post_duration_sec) ||
      data.max_video_post_duration_sec <= 0
    ) {
      throw new BadBody(
        'tiktok-creator-info',
        '{}',
        '{}',
        'Could not load current TikTok account permissions. Reopen the composer and try again.'
      );
    }

    return {
      creatorUsername: data.creator_username || '',
      creatorNickname: data.creator_nickname || data.creator_username || '',
      privacyLevelOptions: data.privacy_level_options,
      commentDisabled: data.comment_disabled,
      duetDisabled: data.duet_disabled,
      stitchDisabled: data.stitch_disabled,
      maxDurationSeconds: data.max_video_post_duration_sec,
      // the composer offers only "Only me" while this is false
      publicPostingAvailable: isTikTokPublicPostingApproved(),
    };
  }

  // user.info.profile: the creator's profile link, username, bio and verified
  // badge, shown next to "Posting to" in the composer. Display only: it never
  // gates publishing, so a missing scope or a TikTok error returns {}.
  @DashboardFunction()
  async profileInfo(accessToken: string): Promise<TikTokProfileInfo> {
    try {
      // Plain fetch like accountStats: an error here must never trigger a
      // token refresh or a re-connect prompt for the channel.
      const response = await (
        await fetch(
          'https://open.tiktokapis.com/v2/user/info/?fields=username,profile_deep_link,bio_description,is_verified',
          {
            method: 'GET',
            headers: {
              Authorization: `Bearer ${accessToken}`,
            },
          }
        )
      ).json();
      if (response?.error?.code !== 'ok') return {};
      const user = response?.data?.user || {};
      const info: TikTokProfileInfo = {};
      if (typeof user.username === 'string' && user.username.trim()) {
        info.username = user.username.trim().slice(0, 100);
      }
      const profileUrl = safeTikTokProfileUrl(user.profile_deep_link);
      if (profileUrl) info.profileUrl = profileUrl;
      if (typeof user.bio_description === 'string' && user.bio_description.trim()) {
        info.bioDescription = user.bio_description.trim().slice(0, 300);
      }
      if (typeof user.is_verified === 'boolean') info.isVerified = user.is_verified;
      return info;
    } catch {
      return {};
    }
  }

  async maxVideoLength(accessToken: string) {
    const { maxDurationSeconds } = await this.creatorInfo(accessToken);
    return {
      maxDurationSeconds,
    };
  }

  // TikTok's Direct Post rules need the composer: it shows the account from
  // creator_info, has the user pick who can see the post and asks for consent
  // right before publishing. Anywhere else the media goes to the creator's
  // TikTok inbox, and the composer-only acknowledgements are never taken.
  settingsOutsideComposer(settings: any) {
    if (settings?.content_posting_method === 'DIRECT_POST') {
      return {
        error:
          'TikTok Direct Post is only available in the PostDelegate composer, where you confirm the TikTok account, who can see the post and TikTok\'s Music Usage Confirmation. Leave content_posting_method out or set it to "UPLOAD" to send the media to your TikTok inbox and finish the post in the TikTok app. A Direct Post set up in the composer can only be changed there.',
      };
    }
    const {
      music_usage_consent: _consent,
      creator_info_verified: _verified,
      ...rest
    } = settings || {};
    return { settings: { ...rest, content_posting_method: 'UPLOAD' } };
  }

  // The video's length in seconds as ffprobe reads it: the stored file, or the
  // hosted one streamed through the SSRF-safe fetch. undefined when it can't be
  // read - TikTok checks the duration again when it pulls the video.
  protected async videoDurationSeconds(path: string): Promise<number | undefined> {
    const controller = new AbortController();
    try {
      let input: Readable | undefined;
      let source = path;
      if (/^https?:\/\//i.test(path)) {
        const response = await fetch(path, {
          headers: { 'accept-encoding': 'identity' },
          dispatcher: getSsrfSafeDispatcher(),
          signal: controller.signal,
        } as any);
        if (!response.ok || !response.body) {
          await response.body?.cancel().catch(() => {});
          return undefined;
        }
        input = Readable.fromWeb(response.body as any);
        source = 'pipe:0';
      } else {
        source = this.localMediaPath(path, 'tiktok-error-upload');
      }

      const output = await new Promise<string>((resolve, reject) => {
        const child = spawn(
          'ffprobe',
          [
            '-v',
            'error',
            '-protocol_whitelist',
            input ? 'pipe' : 'file',
            '-show_entries',
            'format=duration',
            '-of',
            'json',
            source,
          ],
          { stdio: [input ? 'pipe' : 'ignore', 'pipe', 'ignore'], timeout: 60000 }
        );
        let stdout = '';
        child.stdout!.on('data', (chunk) => (stdout += chunk));
        child.on('error', reject);
        child.on('close', (code) =>
          code === 0 ? resolve(stdout) : reject(new Error(`ffprobe ${code}`))
        );
        if (input) {
          // ffprobe stops reading once it has the duration
          input.on('error', () => {});
          child.stdin!.on('error', () => {});
          input.pipe(child.stdin!);
        }
      });

      const seconds = Number(JSON.parse(output)?.format?.duration);
      return Number.isFinite(seconds) && seconds > 0 ? seconds : undefined;
    } catch (err) {
      return undefined;
    } finally {
      controller.abort();
    }
  }

  private async validateDirectPost(
    accessToken: string,
    firstPost: PostDetails<TikTokDto>
  ) {
    const creator = await this.creatorInfo(accessToken);
    const settings = firstPost.settings;
    const invalid = (message: string) => {
      throw new BadBody('tiktok-settings', '{}', '{}', message);
    };

    if (
      !settings.privacy_level ||
      !creator.privacyLevelOptions.includes(settings.privacy_level)
    ) {
      invalid(
        'Choose a privacy option currently available for this TikTok account.'
      );
    }
    // TikTok refuses anything but "Only me" from an app it has not approved
    // for public posting; say so before sending any media to TikTok
    if (
      !isTikTokPublicPostingApproved() &&
      settings.privacy_level !== 'SELF_ONLY'
    ) {
      invalid(TIKTOK_ONLY_ME_UNTIL_APPROVED_MESSAGE);
    }
    if (settings.music_usage_consent !== true) {
      invalid(TIKTOK_CONSENT_MESSAGE);
    }
    if (creator.commentDisabled && this.assetBoolean(settings.comment)) {
      invalid('Comments are disabled by this TikTok account.');
    }
    const isPhoto = !this.isVideo(firstPost?.media?.[0]?.path);
    if (!isPhoto && creator.duetDisabled && this.assetBoolean(settings.duet)) {
      invalid('Duet is disabled by this TikTok account.');
    }
    if (
      !isPhoto &&
      creator.stitchDisabled &&
      this.assetBoolean(settings.stitch)
    ) {
      invalid('Stitch is disabled by this TikTok account.');
    }
    const branded = this.assetBoolean(settings.brand_content_toggle);
    const ownBrand = this.assetBoolean(settings.brand_organic_toggle);
    if (settings.disclose && !branded && !ownBrand) {
      invalid(
        'You need to indicate if your content promotes yourself, a third party, or both.'
      );
    }
    if (branded && settings.privacy_level === 'SELF_ONLY') {
      invalid('Branded content visibility cannot be set to private.');
    }
    return creator;
  }

  // The composer checked the length against creator_info when the post was
  // made; a scheduled post is checked again against the limit TikTok gives
  // the account now.
  private async validateDirectPostDuration(
    maxDurationSeconds: number,
    path: string
  ) {
    const seconds = await this.videoDurationSeconds(path);
    if (seconds !== undefined && seconds > maxDurationSeconds) {
      throw new BadBody(
        'tiktok-settings',
        '{}',
        '{}',
        `This video is too long for this TikTok account. Choose a video no longer than ${maxDurationSeconds} seconds.`
      );
    }
  }

  // Single status check for a publish_id, no loops and no timers: `post` returns
  // a `pending` PostResponse right after the upload, and the post workflow polls
  // this method with durable timers, so a stuck/retried check can never re-run
  // the publish and duplicate the post.
  override async checkPostStatus(
    accessToken: string,
    pendingData: { publishId: string },
    integration: Integration
  ): Promise<PendingCheckResponse> {
    let post: any;
    let publicPostId: string | undefined;
    try {
      const raw = await (
        await this.fetch(
          'https://open.tiktokapis.com/v2/post/publish/status/fetch/',
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json; charset=UTF-8',
              Authorization: `Bearer ${accessToken}`,
            },
            body: JSON.stringify({
              publish_id: pendingData.publishId,
            }),
          },
          '',
          0,
          true
        )
      ).text();
      ({ post, publicPostId } = this.parsePublishStatus(raw));
    } catch (err) {
      if (err instanceof RefreshToken || err instanceof Disconnect) {
        throw err;
      }

      // Transient API error while checking the status: the post may already
      // be live, so keep polling instead of failing it - if the API stays
      // broken the caller exhausts its checks and warns the user properly.
      return { status: 'pending', pendingData };
    }

    const { status } = post?.data || {};
    recordTikTokPublishStatus(
      integration,
      pendingData.publishId,
      status,
      publicPostId
    );

    if (status === 'SEND_TO_USER_INBOX') {
      // the id stays 'missing' until the user publishes the draft - the
      // publish id rides in the URL fragment so resolveReleaseId can ask later
      return {
        status: 'completed',
        releaseURL: `https://www.tiktok.com/messages?lang=en#${pendingData.publishId}`,
        postId: 'missing',
        inboxDelivery: { provider: 'tiktok', publishId: pendingData.publishId },
      };
    }

    if (status === 'PUBLISH_COMPLETE') {
      // the id only shows up once moderation approves the post - fall back to
      // the profile URL and keep the publish_id (resolveReleaseId fixes it later)
      return {
        status: 'completed',
        releaseURL: !publicPostId
          ? await this.profileUrl(integration, accessToken)
          : await this.postUrl(integration, pendingData.publishId, publicPostId, accessToken),
        postId: !publicPostId ? pendingData.publishId : publicPostId,
      };
    }

    if (status === 'FAILED') {
      const handleError = this.handleErrors(JSON.stringify(post));
      throw new BadBody(
        'titok-error-upload',
        JSON.stringify(post),
        Buffer.from(JSON.stringify(post)),
        handleError?.value || ''
      );
    }

    return { status: 'pending', pendingData };
  }

  // photo posts (p_pub_... / p_inbox_...) live under /photo/, TikTok rejects
  // /video/ for them
  private async creatorUsername(accessToken: string): Promise<string> {
    try {
      return (await this.creatorInfo(accessToken)).creatorUsername;
    } catch {
      // Posting limits and temporary creator-info errors must not block OAuth.
      return '';
    }
  }

  private async profileUrl(integration: Integration, accessToken: string) {
    const username = integration.profile || await this.creatorUsername(accessToken);
    return username ? `https://www.tiktok.com/@${username}` : 'https://www.tiktok.com';
  }

  private async postUrl(integration: Integration, publishId: string, postId: string, accessToken: string) {
    const profileUrl = await this.profileUrl(integration, accessToken);
    if (profileUrl === 'https://www.tiktok.com') return profileUrl;
    return `${profileUrl}/${
      publishId.indexOf('p_') === 0 ? 'photo' : 'video'
    }/${postId}`;
  }

  // TikTok returns publicaly_available_post_id as an int64, which JSON.parse
  // rounds past 2^53 - pull the digits out of the raw body before parsing.
  private parsePublishStatus(raw: string) {
    const [, publicPostId] =
      raw.match(/"publicaly_available_post_id"\s*:\s*\[\s*"?(\d+)/) || [];

    return { post: JSON.parse(raw), publicPostId };
  }

  // UPLOAD does not publish - it only drops the media into the user's TikTok
  // inbox - so only an explicit UPLOAD selects it. A missing value (drafts, or
  // any caller that skipped the setting) publishes instead of silently landing
  // in the inbox.
  private contentPostingMethod(
    firstPost: PostDetails<TikTokDto>
  ): TikTokDto['content_posting_method'] {
    return firstPost?.settings?.content_posting_method === 'UPLOAD'
      ? 'UPLOAD'
      : 'DIRECT_POST';
  }

  private postingMethod(
    method: TikTokDto['content_posting_method'],
    isPhoto: boolean
  ): string {
    switch (method) {
      case 'UPLOAD':
        return isPhoto ? '/content/init/' : '/inbox/video/init/';
      case 'DIRECT_POST':
      default:
        return isPhoto ? '/content/init/' : '/video/init/';
    }
  }

  private buildTikokPostInfoBody(firstPost: PostDetails<TikTokDto>) {
    const isPhoto = !this.isVideo(firstPost?.media?.[0]?.path);
    const method = this.contentPostingMethod(firstPost);

    if (method === 'DIRECT_POST') {
      return {
        post_info: {
          ...(isPhoto && firstPost.settings.title
            ? { title: firstPost.settings.title.slice(0, 90) }
            : {}),
          ...(!isPhoto && firstPost.message
            ? { title: firstPost.message }
            : {}),
          ...(isPhoto ? { description: firstPost.message } : {}),
          privacy_level: firstPost.settings.privacy_level,
          ...(isPhoto
            ? {}
            : { disable_duet: !this.assetBoolean(firstPost.settings.duet) }),
          disable_comment: !this.assetBoolean(firstPost.settings.comment),
          ...(isPhoto
            ? {}
            : {
                disable_stitch: !this.assetBoolean(firstPost.settings.stitch),
              }),
          ...(isPhoto
            ? {}
            : {
                is_aigc: this.assetBoolean(
                  firstPost.settings.video_made_with_ai
                ),
              }),
          brand_content_toggle: this.assetBoolean(
            firstPost.settings.brand_content_toggle
          ),
          brand_organic_toggle: this.assetBoolean(
            firstPost.settings.brand_organic_toggle
          ),
          ...(isPhoto
            ? {
                auto_add_music: firstPost.settings.autoAddMusic === 'yes',
              }
            : {}),
          ...(!isPhoto && firstPost?.media?.[0]?.thumbnailTimestamp != null
            ? {
                video_cover_timestamp_ms:
                  firstPost?.media?.[0]?.thumbnailTimestamp,
              }
            : {}),
        },
      };
    }

    // The video inbox endpoint accepts source_info only. Photo MEDIA_UPLOAD
    // additionally supports post_info.title and post_info.description.
    if (!isPhoto) {
      return {};
    }

    return {
      post_info: {
        ...(firstPost.settings.title
          ? { title: firstPost.settings.title }
          : {}),
        description: firstPost.message,
      },
    };
  }

  // TikTok video chunk constraints: a chunk must be between 5MB and 64MB.
  // When the whole file fits in a single chunk (<= 64MB) we upload it in one
  // request; otherwise we split it into 10MB chunks (the final chunk carries
  // the remainder, which TikTok allows to exceed chunk_size).
  private static readonly TIKTOK_MAX_SINGLE_CHUNK = 64 * 1024 * 1024;
  private static readonly TIKTOK_CHUNK_SIZE = 10 * 1024 * 1024;

  private tiktokChunkPlan(videoSize: number) {
    if (videoSize <= TiktokProvider.TIKTOK_MAX_SINGLE_CHUNK) {
      return { chunkSize: videoSize, totalChunkCount: 1 };
    }

    const chunkSize = TiktokProvider.TIKTOK_CHUNK_SIZE;
    return {
      chunkSize,
      totalChunkCount: Math.floor(videoSize / chunkSize),
    };
  }

  // Returns a streaming body for the [start, end] byte range of the media so we
  // never hold the whole file in memory: a ranged GET for remote URLs, a ranged
  // read stream for local files. `release` drops the source when the upload
  // ends without reading it to the end, so its connection is not held open.
  private async tiktokChunkStream(path: string, start: number, end: number) {
    if (path.indexOf('http') === 0) {
      const controller = new AbortController();
      // identity encoding so the store keeps content-length and can answer
      // with the requested range, matching every other media read
      const response = await fetch(path, {
        headers: {
          Range: `bytes=${start}-${end}`,
          'accept-encoding': 'identity',
        },
        dispatcher: getSsrfSafeDispatcher(),
        signal: controller.signal,
      } as any);

      // A store that ignores Range (200 with the full file) or answers with an
      // error page would corrupt the upload at this offset.
      if (response.status !== 206) {
        await response.body?.cancel().catch(() => {});
        throw new BadBody(
          'tiktok-error-upload',
          rangeReadFailure(response),
          '{}',
          'The media storage did not return the requested byte range, please try again'
        );
      }

      return { body: response.body, release: () => controller.abort() };
    }

    const stream = createReadStream(
      this.localMediaPath(path, 'tiktok-error-upload'),
      { start, end }
    );
    return { body: stream, release: () => stream.destroy() };
  }

  // Streams the video bytes to the upload_url returned by the init call.
  // We use the global fetch (not this.fetch) because chunked uploads answer
  // with 206 (Partial Content), which this.fetch would treat as an error.
  private async uploadTikTokVideoBytes(
    uploadUrl: string,
    path: string,
    videoSize: number,
    contentType: string
  ) {
    const { chunkSize, totalChunkCount } = this.tiktokChunkPlan(videoSize);

    for (let i = 0; i < totalChunkCount; i++) {
      const start = i * chunkSize;
      const end =
        i === totalChunkCount - 1 ? videoSize - 1 : start + chunkSize - 1;

      await this.uploadTikTokChunk(
        uploadUrl,
        path,
        start,
        end,
        videoSize,
        contentType
      );
    }
  }

  // TikTok documents a 5xx on a chunk as a gateway or internal error and asks
  // to submit the chunk again, so the source stream is re-opened per attempt.
  // 429 is retried the same way this.fetch does.
  private async uploadTikTokChunk(
    uploadUrl: string,
    path: string,
    start: number,
    end: number,
    videoSize: number,
    contentType: string,
    totalRetries = 0
  ): Promise<void> {
    const { body, release } = await this.tiktokChunkStream(path, start, end);

    setHeartbeatDetails(`tiktok: upload chunk ${start}-${end}`);

    const upload = await fetch(uploadUrl, {
      method: 'PUT',
      headers: {
        'Content-Type': contentType,
        'Content-Length': String(end - start + 1),
        'Content-Range': `bytes ${start}-${end}/${videoSize}`,
      },
      body,
      // Required by undici when streaming a request body.
      duplex: 'half',
    } as any).catch((err) => {
      release();
      throw err;
    });

    if (
      upload.status === 200 ||
      upload.status === 201 ||
      upload.status === 206
    ) {
      return;
    }

    // TikTok can answer before reading the whole chunk
    release();
    const text = await upload.text().catch(() => '{}');

    if ((upload.status >= 500 || upload.status === 429) && totalRetries <= 2) {
      await timer(5000);
      return this.uploadTikTokChunk(
        uploadUrl,
        path,
        start,
        end,
        videoSize,
        contentType,
        totalRetries + 1
      );
    }

    const handleError = this.handleErrors(text);
    throw new BadBody(
      'tiktok-error-upload',
      text,
      Buffer.from(text),
      handleError?.value || 'Failed to upload the video to TikTok'
    );
  }

  private buildTikokSourceInfoBody(
    firstPost: PostDetails<TikTokDto>,
    videoSize?: number
  ) {
    const isPhoto = !this.isVideo(firstPost?.media?.[0]?.path);

    // TikTok photo posts only support PULL_FROM_URL, there is no FILE_UPLOAD
    // path for photos, so this branch keeps pulling from the URL.
    if (isPhoto) {
      return {
        post_mode:
          this.contentPostingMethod(firstPost) === 'DIRECT_POST'
            ? 'DIRECT_POST'
            : 'MEDIA_UPLOAD',
        media_type: 'PHOTO',
        source_info: {
          source: 'PULL_FROM_URL',
          photo_cover_index: 0,
          photo_images: firstPost.media?.map((p) => p.path),
        },
      };
    }

    const videoPath = firstPost?.media?.[0]?.path;
    if (/^https?:\/\//i.test(videoPath || '')) {
      return {
        source_info: {
          source: 'PULL_FROM_URL',
          video_url: videoPath,
        },
      };
    }

    const { chunkSize, totalChunkCount } = this.tiktokChunkPlan(videoSize || 0);

    return {
      source_info: {
        source: 'FILE_UPLOAD',
        video_size: videoSize,
        chunk_size: chunkSize,
        total_chunk_count: totalChunkCount,
      },
    };
  }

  async postPending(
    id: string,
    accessToken: string,
    postDetails: PostDetails<TikTokDto>[],
    integration: Integration
  ): Promise<PostResponse[]> {
    const [storedPost] = postDetails;
    // a video kept on this server's disk is uploaded with FILE_UPLOAD
    const localVideo = this.isVideo(storedPost?.media?.[0]?.path)
      ? tikTokLocalUploadPath(storedPost.media![0].path)
      : undefined;
    const firstPost = localVideo
      ? {
          ...storedPost,
          media: [
            { ...storedPost.media![0], path: localVideo },
            ...storedPost.media!.slice(1),
          ],
        }
      : storedPost;
    const isPhoto = !this.isVideo(firstPost?.media?.[0]?.path);
    const videoPath = firstPost?.media?.[0]?.path!;
    const hostedVideo = !isPhoto && /^https?:\/\//i.test(videoPath || '');

    const creator =
      this.contentPostingMethod(firstPost) === 'DIRECT_POST'
        ? await this.validateDirectPost(accessToken, firstPost)
        : undefined;

    // TikTok pulls media already hosted by the app. Require public HTTPS URLs
    // (including every photo), and reject embedded credentials. TikTok also
    // requires domain/prefix ownership verification in the developer console.
    const hostedPaths = isPhoto
      ? firstPost.media?.map((media) => media.path) || []
      : hostedVideo
      ? [videoPath]
      : [];
    for (const path of hostedPaths) {
      let url: URL;
      try {
        url = new URL(path);
      } catch {
        throw new BadBody(
          'tiktok-media-url',
          '{}',
          '{}',
          'TikTok media must have a public HTTPS URL.'
        );
      }
      if (url.username || url.password || !(await isSafePublicHttpsUrl(path))) {
        throw new BadBody(
          'tiktok-media-url',
          '{}',
          '{}',
          'TikTok media must have a public HTTPS URL without embedded credentials.'
        );
      }
    }

    // read only once the hosted url passed the public-HTTPS checks above
    if (creator && !isPhoto) {
      await this.validateDirectPostDuration(
        creator.maxDurationSeconds,
        videoPath
      );
    }

    // Local files still use TikTok's streaming FILE_UPLOAD fallback. Hosted
    // videos need neither HEAD nor an application-side download/upload.
    const videoSize =
      isPhoto || hostedVideo
        ? undefined
        : await this.mediaSize(videoPath, 'tiktok-error-upload');

    const startedAt = Date.now();
    const {
      data: { publish_id, upload_url },
    } = await (
      await this.fetch(
        `https://open.tiktokapis.com/v2/post/publish${this.postingMethod(
          this.contentPostingMethod(firstPost),
          isPhoto
        )}`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json; charset=UTF-8',
            Authorization: `Bearer ${accessToken}`,
          },
          body: JSON.stringify({
            ...this.buildTikokPostInfoBody(firstPost),
            ...this.buildTikokSourceInfoBody(firstPost, videoSize),
          }),
        }
      )
    ).json();

    recordTikTokPublicationSubmission(
      integration,
      firstPost.id,
      publish_id,
      startedAt
    );

    // Videos: stream the bytes to the upload_url returned by the init call.
    if (!isPhoto && upload_url && videoSize) {
      try {
        await this.uploadTikTokVideoBytes(
          upload_url,
          videoPath,
          videoSize,
          /\.mov(?:[?#]|$)/i.test(videoPath)
            ? 'video/quicktime'
            : /\.webm(?:[?#]|$)/i.test(videoPath)
            ? 'video/webm'
            : 'video/mp4'
        );
      } catch (err) {
        // An explicit rejection from TikTok: the post won't publish, fail it
        if (err instanceof BadBody) {
          throw err;
        }

        // A network error here is ambiguous - TikTok may have received all
        // the bytes and still publish. Return pending and let checkPostStatus
        // deliver TikTok's own verdict instead of letting the caller retry
        // the publish.
      }
    }

    // The publish is now irreversible on TikTok's side: return `pending` so the
    // workflow polls checkPostStatus instead of blocking (and possibly timing
    // out and re-posting) inside this activity.
    return [
      {
        id: firstPost.id,
        releaseURL: '',
        postId: '',
        status: 'pending',
        pendingData: { publishId: publish_id },
      },
    ];
  }

  // Old blocking behavior, kept for workflow versions before v1.0.6 that still
  // run (scheduled posts sleep inside them until publish time) and don't know
  // how to resolve a `pending` response - they keep polling inside the
  // activity exactly like before.
  async post(
    id: string,
    accessToken: string,
    postDetails: PostDetails<TikTokDto>[],
    integration: Integration
  ): Promise<PostResponse[]> {
    const [response] = await this.postPending(
      id,
      accessToken,
      postDetails,
      integration
    );

    const started = Date.now();

    for (const _ of Array(27).keys()) {
      // ~9 minutes at 20s interval
      const check = await this.checkPostStatus(
        accessToken,
        response.pendingData,
        integration
      );

      if (check.status === 'completed') {
        return [
          {
            id: response.id,
            releaseURL: check.releaseURL,
            postId: String(check.postId),
            status: 'success',
            ...(check.inboxDelivery ? { inboxDelivery: check.inboxDelivery } : {}),
          },
        ];
      }

      // Cap below the 10-minute activity timeout of the old workflows using
      // this method: failing here (non-retryable) is safe, timing the activity
      // out is not - a retried activity would publish the post again.
      if (Date.now() - started > 8 * 60 * 1000) {
        break;
      }

      await timer(20000);
    }

    throw new BadBody(
      'titok-error-upload',
      JSON.stringify({}),
      Buffer.from(JSON.stringify({})),
      'TikTok refused to publish your post'
    );
  }

  async accountStats(id: string, accessToken: string): Promise<AccountStats> {
    const { data, error } = await (
      await fetch(
        'https://open.tiktokapis.com/v2/user/info/?fields=follower_count,following_count,video_count',
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${accessToken}`,
          },
        }
      )
    ).json();

    if (error?.code && error.code !== 'ok') {
      throw new Error(error.message || error.code);
    }

    const user = data?.user || {};
    return {
      ...(typeof user.follower_count === 'number'
        ? { followers: user.follower_count }
        : {}),
      ...(typeof user.following_count === 'number'
        ? { following: user.following_count }
        : {}),
      ...(typeof user.video_count === 'number'
        ? { posts: user.video_count }
        : {}),
    };
  }

  async analytics(
    id: string,
    accessToken: string,
    _date: number
  ): Promise<AnalyticsData[]> {
    const today = dayjs().format('YYYY-MM-DD');

    try {
      // Get user stats (follower_count, following_count, likes_count, video_count)
      const userStatsResponse = await fetch(
        'https://open.tiktokapis.com/v2/user/info/?fields=follower_count,following_count,likes_count,video_count',
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${accessToken}`,
          },
        }
      );

      const userStatsData = await userStatsResponse.json();
      const userStats = userStatsData?.data?.user;

      const result: AnalyticsData[] = [];

      if (userStats) {
        if (userStats.follower_count !== undefined) {
          result.push({
            label: 'Followers',
            snapshot: { date: today },
            data: [{ total: String(userStats.follower_count), date: today }],
          });
        }

        if (userStats.following_count !== undefined) {
          result.push({
            label: 'Following',
            snapshot: { date: today },
            data: [{ total: String(userStats.following_count), date: today }],
          });
        }

        if (userStats.likes_count !== undefined) {
          result.push({
            label: 'Total Likes',
            snapshot: { date: today },
            data: [{ total: String(userStats.likes_count), date: today }],
          });
        }

        if (userStats.video_count !== undefined) {
          result.push({
            label: 'Videos',
            snapshot: { date: today },
            data: [{ total: String(userStats.video_count), date: today }],
          });
        }
      }

      // Get recent videos and aggregate their stats
      const videoListResponse = await fetch(
        'https://open.tiktokapis.com/v2/video/list/?fields=id',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${accessToken}`,
          },
          body: JSON.stringify({ max_count: 20 }),
        }
      );

      const videoListData = await videoListResponse.json();
      const videos = videoListData?.data?.videos;

      if (videos && videos.length > 0) {
        const videoIds = videos.map((v: { id: string }) => v.id);

        // Query video details to get engagement metrics
        const videoQueryResponse = await fetch(
          'https://open.tiktokapis.com/v2/video/query/?fields=id,like_count,comment_count,share_count,view_count',
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${accessToken}`,
            },
            body: JSON.stringify({
              filters: { video_ids: videoIds },
            }),
          }
        );

        const videoQueryData = await videoQueryResponse.json();
        const videoDetails = videoQueryData?.data?.videos;

        if (videoDetails && videoDetails.length > 0) {
          // This endpoint returns lifetime counters, never gains for a range.
          // Keep the sampled scope with each card and omit unreported metrics.
          const addTotal = (key: string, label: string) => {
            const counts = videoDetails.map((video: Record<string, number>) => video[key]);
            if (!counts.every(Number.isFinite)) return;
            const total = counts.reduce((sum: number, value: number) => sum + value, 0);
            result.push({
              label,
              snapshot: { date: today, posts: counts.length },
              data: [{ total: String(total), date: today }],
            });
          };
          addTotal('view_count', 'Views');
          addTotal('like_count', 'Recent Likes');
          addTotal('comment_count', 'Recent Comments');
          addTotal('share_count', 'Recent Shares');
        }
      }

      return result;
    } catch (err) {
      console.error('Error fetching TikTok analytics:', err);
      return [];
    }
  }

  // TikTok's video list only returns public videos
  recentPostsEmptyHint =
    "TikTok only lists public videos here. Posts set to 'Only me' won't appear.";

  // Unlike analytics(), a failed call throws so the caller can tell an error
  // from an account without videos
  async recentPosts(
    id: string,
    accessToken: string,
    limit: number
  ): Promise<RecentPostStat[]> {
    const data = await (
      await this.fetch(
        'https://open.tiktokapis.com/v2/video/list/?fields=id,title,video_description,cover_image_url,share_url,create_time,view_count,like_count,comment_count,share_count',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${accessToken}`,
          },
          // TikTok returns at most 20 videos per page
          body: JSON.stringify({ max_count: Math.min(Math.max(limit, 1), 20) }),
        }
      )
    ).json();

    if (data?.error?.code && data.error.code !== 'ok') {
      throw new BadBody(
        'tiktok-recent-posts',
        JSON.stringify(data.error),
        Buffer.from('{}'),
        'Could not load the TikTok videos'
      );
    }

    const count = (value: unknown) =>
      typeof value === 'number' && Number.isFinite(value) ? value : undefined;

    return ((data?.data?.videos || []) as any[])
      .filter((video) => video?.id)
      .map((video) => ({
        id: String(video.id),
        title: String(video.title || video.video_description || '').trim(),
        thumbnailUrl:
          typeof video.cover_image_url === 'string' &&
          video.cover_image_url.startsWith('https://')
            ? video.cover_image_url
            : undefined,
        // share_url carries tracking params (the app's client key among them)
        url:
          typeof video.share_url === 'string' &&
          video.share_url.startsWith('https://')
            ? video.share_url.split('?')[0]
            : undefined,
        publishedAt:
          Number(video.create_time) > 0
            ? dayjs.unix(Number(video.create_time)).toISOString()
            : '',
        views: count(video.view_count),
        likes: count(video.like_count),
        comments: count(video.comment_count),
        shares: count(video.share_count),
      }));
  }

  async missing(
    id: string,
    accessToken: string
  ): Promise<{ id: string; url: string }[]> {
    try {
      const videoListResponse = await this.fetch(
        'https://open.tiktokapis.com/v2/video/list/?fields=id,cover_image_url,title',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${accessToken}`,
          },
          body: JSON.stringify({ max_count: 20 }),
        }
      );

      const videoListData = await videoListResponse.json();
      const videos = videoListData?.data?.videos;

      if (!videos || videos.length === 0) {
        return [];
      }

      return videos.map((v: { id: string; cover_image_url: string }) => ({
        id: String(v.id),
        url: v.cover_image_url,
      }));
    } catch (err) {
      console.error('Error fetching TikTok missing content:', err);
      return [];
    }
  }

  // Posts published before moderation finished keep their publish_id
  // (v_pub_file~... / p_pub_url~...) as releaseId - resolve it to the post id
  async resolveReleaseId(
    accessToken: string,
    releaseId: string,
    integration: Integration,
    settings: any,
    releaseURL: string
  ) {
    // a draft sent to the inbox (UPLOAD) is stored as 'missing' with its
    // publish id in the URL fragment
    const draft = releaseId === 'missing';
    const publishId = draft ? releaseURL?.split('#')[1] || '' : releaseId;
    if (
      publishId.indexOf('_pub_') === -1 &&
      publishId.indexOf('_inbox_') === -1
    ) {
      return undefined;
    }

    // TikTok only gives a post id to posts published for public viewership
    // (a draft ignores the privacy setting, the user picks it in the app)
    if (
      !draft &&
      ['SELF_ONLY', 'MUTUAL_FOLLOW_FRIENDS'].includes(settings?.privacy_level)
    ) {
      return { unavailable: true as const };
    }

    const { publicPostId } = this.parsePublishStatus(
      await (
        await this.fetch(
          'https://open.tiktokapis.com/v2/post/publish/status/fetch/',
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json; charset=UTF-8',
              Authorization: `Bearer ${accessToken}`,
            },
            body: JSON.stringify({
              publish_id: publishId,
            }),
          }
        )
      ).text()
    );

    if (!publicPostId) {
      // a draft with no public post (not published yet, or published as
      // non-public) keeps opening the inbox instead of asking to retry
      return draft ? undefined : { pending: true as const };
    }

    return {
      postId: publicPostId,
      releaseURL: await this.postUrl(integration, publishId, publicPostId, accessToken),
    };
  }

  async releaseUrl(accessToken: string, releaseId: string) {
    const data = await (
      await this.fetch(
        'https://open.tiktokapis.com/v2/video/query/?fields=id,share_url',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${accessToken}`,
          },
          body: JSON.stringify({
            filters: {
              video_ids: [releaseId],
            },
          }),
        }
      )
    ).json();

    // share_url carries tracking params (the app's client key among them)
    return data?.data?.videos?.[0]?.share_url?.split('?')[0] as
      | string
      | undefined;
  }

  async postAnalytics(
    integrationId: string,
    accessToken: string,
    postId: string,
    fromDate: number
  ): Promise<AnalyticsData[]> {
    const today = dayjs().format('YYYY-MM-DD');

    try {
      // Query video details using the video ID
      const response = await fetch(
        'https://open.tiktokapis.com/v2/video/query/?fields=id,like_count,comment_count,share_count,view_count',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${accessToken}`,
          },
          body: JSON.stringify({
            filters: {
              video_ids: [postId],
            },
          }),
        }
      );

      const data = await response.json();
      const video = data?.data?.videos?.[0];

      if (!video) {
        return [];
      }

      const result: AnalyticsData[] = [];

      if (video.view_count !== undefined) {
        result.push({
          label: 'Views',
          percentageChange: 0,
          data: [{ total: String(video.view_count), date: today }],
        });
      }

      if (video.like_count !== undefined) {
        result.push({
          label: 'Likes',
          percentageChange: 0,
          data: [{ total: String(video.like_count), date: today }],
        });
      }

      if (video.comment_count !== undefined) {
        result.push({
          label: 'Comments',
          percentageChange: 0,
          data: [{ total: String(video.comment_count), date: today }],
        });
      }

      if (video.share_count !== undefined) {
        result.push({
          label: 'Shares',
          percentageChange: 0,
          data: [{ total: String(video.share_count), date: today }],
        });
      }

      return result;
    } catch (err) {
      console.error('Error fetching TikTok post analytics:', err);
      return [];
    }
  }
}
