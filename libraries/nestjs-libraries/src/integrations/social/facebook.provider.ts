import { createHash } from 'crypto';
import {
  AdAccount,
  AdObjective,
  AdsAccessError,
  BoostOwner,
  BoostPartialError,
  AnalyticsData,
  AccountStats,
  AuthTokenDetails,
  ConversationMessage,
  ConversationThread,
  MessageConversation,
  MessageParticipant,
  BoostDeliveryStatus,
  BoostInsights,
  BoostPostParams,
  BoostPostResult,
  BoostRef,
  BoostablePost,
  PendingCheckResponse,
  PostDetails,
  PostResponse,
  PublishedPost,
  SocialProvider,
  ViewsMetric,
} from '@gitroom/nestjs-libraries/integrations/social/social.integrations.interface';
import { makeSecureId } from '@gitroom/nestjs-libraries/services/make.secure.id';
import dayjs from 'dayjs';
import {
  BadBody,
  MessagingFailed,
  MessagingFailure,
  SocialAbstract,
  ValidityMedia,
} from '@gitroom/nestjs-libraries/integrations/social.abstract';
import { metaGraphCall } from '@gitroom/nestjs-libraries/integrations/social/meta.graph.call';
import {
  FacebookDto,
  FACEBOOK_PRESET_MAX_CHARS,
} from '@gitroom/nestjs-libraries/dtos/posts/providers-settings/facebook.dto';
import { DribbbleDto } from '@gitroom/nestjs-libraries/dtos/posts/providers-settings/dribbble.dto';
import { Integration } from '@prisma/client';
import { hasExtension } from '@gitroom/helpers/utils/has.extension';
import { minorUnitFactor } from '@gitroom/helpers/utils/ad.budget';
import { timer } from '@gitroom/helpers/utils/timer';
import { Rules } from '@gitroom/nestjs-libraries/chat/rules.description.decorator';
import { DashboardFunction } from '@gitroom/nestjs-libraries/integrations/dashboard.function.decorator';

export const META_GRAPH_API_VERSION = 'v25.0';

// Where the Messages inbox (PD_FF_MESSAGES) reads a Meta inbox: a Page's
// Messenger inbox with Facebook Login (graph.facebook.com), or an Instagram
// professional account with Instagram Login (graph.instagram.com)
export interface MetaInbox {
  host: 'graph.facebook.com' | 'graph.instagram.com';
  platform: 'messenger' | 'instagram';
  // the channel's own username, which also marks its own messages
  username?: string;
}
const MESSENGER_INBOX: MetaInbox = {
  host: 'graph.facebook.com',
  platform: 'messenger',
};
// Meta only returns the details of the 20 most recent messages of a thread
const THREAD_MESSAGES = 20;
const MESSAGE_FIELDS = 'id,created_time,from,to,message';
// error subcodes of a reply Meta refused outside the standard messaging
// window (Messenger, Instagram)
const OUTSIDE_WINDOW_SUBCODES = [2018278, 2534022];
// code 100 is an invalid request: a read Meta refuses with it is read again
// with the documented minimal query (Meta words these errors in many ways,
// so the code decides, not the message); a deleted or unknown object
// (subcode 33) is not a query problem
const metaQueryError = (error: any) =>
  error?.code === 100 && error?.error_subcode !== 33;
// Without field expansion each message is read on its own, one at a time and
// spaced out (Meta allows only a couple of conversation calls a second), and
// a whole read gives up after META_READ_MS instead of hanging
const META_READ_GAP_MS = 500;
const META_READ_MS = 25_000;
const META_CALL_MS = 15_000;
// whether a Page token holds the messaging permissions, per Page (and token)
const MESSAGING_GRANTS = new Map<string, { token: string; granted?: boolean; until: number }>();
const MESSAGING_GRANTS_MS = 5 * 60 * 1000;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
// an object that no longer exists or can't be read: a deleted message
const metaMissing = (error: any) =>
  error?.code === 100 && error?.error_subcode === 33;

// error subcodes Meta answers while the app itself may not message yet (the
// permission is not approved, or the app is in development mode): reconnecting
// would not help
const APP_NOT_ALLOWED_SUBCODES = [2018028];

export const metaMessagingFailure = (
  code?: number,
  subcode?: number
): MessagingFailure => {
  if (subcode && OUTSIDE_WINDOW_SUBCODES.includes(subcode)) return 'window';
  if (subcode && APP_NOT_ALLOWED_SUBCODES.includes(subcode)) return 'unavailable';
  // 190/102 an expired or revoked token
  if (code === 190 || code === 102) return 'reconnect';
  // 10/230/2xx a refused permission: the token may lack it, or the app or
  // the account may not allow messages yet, which the inbox tells apart.
  // Anything else (code 3, rate limits 4/17/613, a recipient who can't be
  // reached, an outage) is not fixed by reconnecting
  if (
    code === 10 ||
    code === 230 ||
    (typeof code === 'number' && code >= 200 && code < 300)
  ) {
    return 'permission';
  }
  return 'unavailable';
};

// Meta sends ISO dates with a +0000 offset, and conversation update times
// as unix seconds on graph.instagram.com
const metaTime = (value: unknown) => {
  const date =
    typeof value === 'number' || /^\d+$/.test(String(value))
      ? new Date(Number(value) * 1000)
      : new Date(String(value));
  return isNaN(date.getTime()) ? new Date(0).toISOString() : date.toISOString();
};

// The ad permissions boosting needs; requested only when listed in
// FACEBOOK_OPTIONAL_SCOPES (PD_FF_ADS). instagram_basic adds Instagram posts
// of accounts linked to the user's Pages.
const ADS_SCOPES = ['ads_management', 'ads_read', 'pages_manage_ads'];
const INSTAGRAM_ADS_SCOPE = 'instagram_basic';
const ADS_ACCESS_MESSAGE =
  'Reconnect the Facebook channel and allow ad access to boost posts';
// the longest one Marketing API call may take. The calls of one boost also
// share the caller's deadline (BoostPostParams.deadline), see AdsService.
const ADS_REQUEST_TIMEOUT_MS = 20000;
// Ads shown in the EU and its associated territories must name who benefits
// from them and who pays for them (EU Digital Services Act)
const DSA_COUNTRIES = [
  'AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR',
  'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK',
  'SI', 'ES', 'SE', 'IS', 'LI', 'NO', 'GF', 'GP', 'MQ', 'RE', 'YT', 'MF',
];

// How each boost objective maps to Meta's outcome-driven objectives (ODAX)
const BOOST_OBJECTIVES: Record<
  AdObjective,
  {
    objective: string;
    optimization_goal: string;
    destination_type?: string;
    promotePage?: boolean;
  }
> = {
  engagement: {
    objective: 'OUTCOME_ENGAGEMENT',
    optimization_goal: 'POST_ENGAGEMENT',
    destination_type: 'ON_POST',
  },
  traffic: { objective: 'OUTCOME_TRAFFIC', optimization_goal: 'LINK_CLICKS' },
  awareness: {
    objective: 'OUTCOME_AWARENESS',
    optimization_goal: 'REACH',
    promotePage: true,
  },
};

const SPECIAL_AD_CATEGORY_VALUES = {
  housing: 'HOUSING',
  employment: 'EMPLOYMENT',
  // replaced CREDIT in January 2025
  financial: 'FINANCIAL_PRODUCTS_SERVICES',
  politics: 'ISSUES_ELECTIONS_POLITICS',
} as const;

// Meta's effective_status of an ad, as the Ads view shows it
const DELIVERY_STATUS: Record<string, BoostDeliveryStatus> = {
  ACTIVE: 'active',
  PAUSED: 'paused',
  CAMPAIGN_PAUSED: 'paused',
  ADSET_PAUSED: 'paused',
  PENDING_REVIEW: 'in_review',
  IN_PROCESS: 'in_review',
  PREAPPROVED: 'in_review',
  DISAPPROVED: 'rejected',
  WITH_ISSUES: 'with_issues',
  PENDING_BILLING_INFO: 'pending_billing',
  ARCHIVED: 'archived',
  DELETED: 'archived',
};

@Rules(
  "Facebook posts can be text only, or include photos or one video, never a video with other media. A comment can have one attachment. If it's a story, it must have at least one attachment (photo or video), and each media is published as a separate story. Video posts (not stories) can carry an optional title."
)
export class FacebookProvider extends SocialAbstract implements SocialProvider {
  identifier = 'facebook';
  name = 'Facebook Page';
  isBetweenSteps = true;
  optionalScopes = [
    'business_management',
    'pages_manage_engagement',
    'pages_manage_metadata',
    'pages_messaging',
    'read_insights',
    // boosting a published post (PD_FF_ADS), see adAccounts / boostPost
    'ads_management',
    'ads_read',
    'pages_manage_ads',
    'instagram_basic',
  ];
  override get analyticsAvailable() {
    return ['read_insights'].every((scope) => this.scopes.includes(scope));
  }
  override get plugsAvailable() {
    return this.scopes.includes('pages_manage_engagement');
  }
  // the Messages inbox (PD_FF_MESSAGES) needs pages_messaging, and Meta lists
  // pages_manage_metadata for reading a Page's conversations; both are only
  // requested when FACEBOOK_OPTIONAL_SCOPES lists them
  override get messagesAvailable() {
    return ['pages_messaging', 'pages_manage_metadata'].every((scope) =>
      this.scopes.includes(scope)
    );
  }
  // Meta's standard messaging window, no message tags are used
  messageReplyWindowHours = 24;
  // Messenger counts characters
  messageMaxChars = 2000;
  override get adsAvailable() {
    return ADS_SCOPES.every((scope) => this.scopes.includes(scope));
  }
  // its own Page posts can be boosted, through itself or another Facebook
  // connection of the same user
  adsNetwork = 'facebook';
  // Instagram posts have no link to send traffic to
  get boostsNetworks(): Record<string, AdObjective[]> {
    return {
      facebook: ['engagement', 'traffic', 'awareness'],
      ...(this.scopes.includes(INSTAGRAM_ADS_SCOPE)
        ? { instagram: ['engagement', 'awareness'] as AdObjective[] }
        : {}),
    };
  }
  get scopes() {
    return this.requestedScopes([
      'pages_show_list',
      'pages_manage_posts',
      'pages_read_engagement',
    ]);
  }
  override maxConcurrentJob = 500; // Facebook has reasonable rate limits
  editor = 'normal' as const;

  // analytics() reports the page's media views per day, each dated by its
  // end_time, which is midnight Pacific at the end of that day. Per post:
  // videos report views, reels plays, and feed posts their unique media views
  // (labelled Impressions)
  viewsMetric: ViewsMetric = {
    channel: 'Media views',
    channelDateOffset: -1,
    post: ['Views', 'Plays', 'Impressions'],
  };

  // only the permalink shapes Facebook returns for a post. A story is
  // login-walled and expires within a day, and facebook.com serves plenty of
  // pages that are not a post at all, so the paths are listed rather than
  // excluded. A single leading segment is what keeps a group post out: that
  // one is /groups/<group>/posts/<id>
  isPublicReleaseURL(releaseURL: string, settings: Partial<FacebookDto>) {
    if (settings?.post_type === 'story') {
      return false;
    }
    try {
      const { protocol, host, username, pathname, searchParams } = new URL(
        releaseURL
      );
      // `host` keeps the port, and credentials in the authority are never
      // something we stored, so both are refused with the wrong host
      if (
        protocol !== 'https:' ||
        username ||
        !/^(www|web)\.facebook\.com$/.test(host)
      ) {
        return false;
      }
      return (
        /^\/reel\/\d+\/?$/.test(pathname) ||
        /^\/[A-Za-z0-9._-]+\/(posts|videos|photos)\/[\w.-]+\/?$/.test(
          pathname
        ) ||
        (pathname === '/permalink.php' && !!searchParams.get('story_fbid')) ||
        (/^\/photo\/?$/.test(pathname) && !!searchParams.get('fbid'))
      );
    } catch (err) {
      return false;
    }
  }

  maxLength() {
    return 63206;
  }
  dto = FacebookDto;

  override async checkValidity(
    [firstPost, ...comments]: Array<ValidityMedia[]>,
    settings: any
  ): Promise<string | true> {
    if (settings?.post_type === 'story') {
      if (!firstPost?.length) {
        return 'Story should have at least one media';
      }
    } else if (
      (firstPost?.length ?? 0) > 1 &&
      firstPost?.some((media) => hasExtension(media?.path, 'mp4'))
    ) {
      return 'A Facebook post can have photos or one video, not both. Remove the video or the other media.';
    }
    if (comments.some((media) => (media?.length ?? 0) > 1)) {
      return 'A Facebook comment can have only one attachment.';
    }
    return true;
  }

  override handleErrors(
    body: string,
    status: number
  ):
    | {
        type: 'refresh-token' | 'bad-body' | 'retry';
        value: string;
      }
    | undefined {
    // Access token validation errors - require re-authentication
    if (body.indexOf('Error validating access token') > -1) {
      return {
        type: 'refresh-token' as const,
        value: 'Please re-authenticate your Facebook account',
      };
    }

    if (body.indexOf('REVOKED_ACCESS_TOKEN') > -1) {
      return {
        type: 'refresh-token' as const,
        value: 'Access token has been revoked, please re-authenticate',
      };
    }

    // The token is valid but belongs to the user, not to the page - the page
    // was never granted to the app, so only reconnecting can fix it
    if (
      body.indexOf(
        'Unpublished posts must be posted to a page as the page itself'
      ) > -1
    ) {
      return {
        type: 'refresh-token' as const,
        value:
          'PostDelegate is not authorized to publish as this page, please reconnect the channel',
      };
    }

    if (body.indexOf('(#200)') > -1) {
      return {
        type: 'bad-body' as const,
        value:
          'Facebook rejected the post due to missing permissions. Make sure your Facebook account has full content access to the Page, then reconnect the channel.',
      };
    }

    if (body.indexOf('1366046') > -1) {
      return {
        type: 'bad-body' as const,
        value: 'Photos should be smaller than 4 MB and saved as JPG, PNG',
      };
    }

    // code 368 "Temporarily blocked for policies violations" (subcode
    // 1390008): Meta documents it as temporary, "wait and retry the operation"
    if (body.indexOf('1390008') > -1) {
      return {
        type: 'retry' as const,
        value: 'You are posting too fast, please slow down',
      };
    }

    // Content policy violations
    if (body.indexOf('1346003') > -1) {
      return {
        type: 'bad-body' as const,
        value: 'Content flagged as abusive by Facebook',
      };
    }

    if (body.indexOf('1404006') > -1) {
      return {
        type: 'bad-body' as const,
        value:
          "We couldn't post your comment, A security check in facebook required to proceed.",
      };
    }

    if (body.indexOf('2069019') > -1) {
      return {
        type: 'bad-body' as const,
        value: 'Invalid file',
      };
    }

    if (body.indexOf('1404102') > -1) {
      return {
        type: 'bad-body' as const,
        value: 'Content violates Facebook Community Standards',
      };
    }

    // Permission errors
    if (body.indexOf('1404078') > -1) {
      return {
        type: 'refresh-token' as const,
        value: 'Page publishing authorization required, please re-authenticate',
      };
    }

    if (body.indexOf('1366051') > -1) {
      return {
        type: 'bad-body' as const,
        value: 'These photos were already posted.',
      };
    }

    if (body.indexOf('1609008') > -1) {
      return {
        type: 'bad-body' as const,
        value: 'Cannot post Facebook.com links',
      };
    }

    // Parameter validation errors
    if (body.indexOf('2061006') > -1) {
      return {
        type: 'bad-body' as const,
        value: 'Invalid URL format in post content',
      };
    }

    if (body.indexOf('1349125') > -1) {
      return {
        type: 'bad-body' as const,
        value: 'Invalid content format',
      };
    }

    if (body.indexOf('1404112') > -1) {
      return {
        type: 'bad-body' as const,
        value:
          'For security reasons, your account has limited access to the site for a few days',
      };
    }

    if (body.indexOf('Name parameter too long') > -1) {
      return {
        type: 'bad-body' as const,
        value: 'Post content is too long',
      };
    }

    // Service errors - checking specific subcodes first
    if (body.indexOf('1363047') > -1) {
      return {
        type: 'bad-body' as const,
        value: 'Facebook service temporarily unavailable',
      };
    }

    if (body.indexOf('1609010') > -1) {
      return {
        type: 'bad-body' as const,
        value: 'Facebook service temporarily unavailable',
      };
    }

    if (body.indexOf('4854002') > -1) {
      return {
        type: 'bad-body' as const,
        value:
          'Confirm your identity before you can publish as this Page. Open the Facebook app on your phone and follow the instructions',
      };
    }
    if (body.indexOf('(#100) No permission to publish the video') > -1) {
      return {
        type: 'bad-body' as const,
        value: 'Facebook return: No permission to publish the video',
      };
    }
    if (/"error_subcode":459\b/.test(body)) {
      return {
        type: 'bad-body' as const,
        value:
          'Facebook is asking you to resolve a security check. Log in at facebook.com, complete it, then try again',
      };
    }
    if (/"error_subcode":492\b/.test(body)) {
      return {
        type: 'bad-body' as const,
        value:
          'Your Facebook user no longer has a role on this Page. Ask a Page admin to grant you a role, then reconnect the channel',
      };
    }
    if (body.indexOf('must be granted before impersonating') > -1) {
      return {
        type: 'refresh-token' as const,
        value:
          'Facebook Page permissions are missing, please reconnect the channel and allow all permissions',
      };
    }
    if (
      /"error_subcode":33\b/.test(body) &&
      body.indexOf('does not exist') > -1
    ) {
      return {
        type: 'bad-body' as const,
        value:
          'The Facebook Page or post this was targeting no longer exists, please reconnect the channel and schedule again',
      };
    }
    if (body.indexOf('Sorry, something went wrong') > -1) {
      return {
        type: 'retry' as const,
        value: 'Facebook is temporarily unavailable, please try again later',
      };
    }
    if (body.indexOf('490') > -1) {
      return {
        type: 'refresh-token' as const,
        value: 'Access token expired, please re-authenticate',
      };
    }

    if (status === 401) {
      return {
        type: 'bad-body' as const,
        value:
          'An unknown error occurred, please try again later or contact support',
      };
    }

    return undefined;
  }

  async refreshToken(refresh_token: string): Promise<AuthTokenDetails> {
    return {
      refreshToken: '',
      expiresIn: 0,
      accessToken: '',
      id: '',
      name: '',
      picture: '',
      username: '',
    };
  }

  async generateAuthUrl() {
    const state = makeSecureId(6);
    return {
      url:
        `https://www.facebook.com/${META_GRAPH_API_VERSION}/dialog/oauth` +
        `?client_id=${process.env.FACEBOOK_APP_ID}` +
        `&redirect_uri=${encodeURIComponent(
          `${process.env.FRONTEND_URL}/integrations/social/facebook`
        )}` +
        `&state=${state}` +
        `&scope=${this.scopes.join(',')}`,
      codeVerifier: makeSecureId(10),
      state,
    };
  }

  async reConnect(
    id: string,
    requiredId: string,
    accessToken: string
  ): Promise<Omit<AuthTokenDetails, 'refreshToken' | 'expiresIn'>> {
    const information = await this.fetchPageInformation(accessToken, {
      page: requiredId,
    });

    return {
      id: information.id,
      name: information.name,
      accessToken: information.access_token,
      picture: information.picture,
      username: information.username,
    };
  }

  async authenticate(params: {
    code: string;
    codeVerifier: string;
    refresh?: string;
  }) {
    const getAccessToken = await (
      await fetch(
        `https://graph.facebook.com/${META_GRAPH_API_VERSION}/oauth/access_token` +
          `?client_id=${process.env.FACEBOOK_APP_ID}` +
          `&redirect_uri=${encodeURIComponent(
            `${process.env.FRONTEND_URL}/integrations/social/facebook${
              params.refresh ? `?refresh=${params.refresh}` : ''
            }`
          )}` +
          `&client_secret=${process.env.FACEBOOK_APP_SECRET}` +
          `&code=${params.code}`
      )
    ).json();

    const { access_token } = await (
      await fetch(
        `https://graph.facebook.com/${META_GRAPH_API_VERSION}/oauth/access_token` +
          '?grant_type=fb_exchange_token' +
          `&client_id=${process.env.FACEBOOK_APP_ID}` +
          `&client_secret=${process.env.FACEBOOK_APP_SECRET}` +
          `&fb_exchange_token=${getAccessToken.access_token}&fields=access_token,expires_in`
      )
    ).json();

    const { data } = await (
      await fetch(
        `https://graph.facebook.com/${META_GRAPH_API_VERSION}/me/permissions?access_token=${access_token}`
      )
    ).json();

    const permissions = data
      .filter((d: any) => d.status === 'granted')
      .map((p: any) => p.permission);
    this.checkScopes(this.scopes, permissions);
    const scopeWarnings = this.scopeWarnings(permissions);

    const { id, name, picture } = await (
      await fetch(
        `https://graph.facebook.com/${META_GRAPH_API_VERSION}/me?fields=id,name,picture&access_token=${access_token}`
      )
    ).json();

    return {
      scopeWarnings,
      id,
      name,
      accessToken: access_token,
      refreshToken: access_token,
      // the Page access taken from this login has no expiration date, Meta
      // answers with an invalid token when it really ends
      expiresIn: dayjs().add(100, 'years').unix() - dayjs().unix(),
      picture: picture?.data?.url || '',
      username: '',
    };
  }

  @DashboardFunction()
  async pages(accessToken: string) {
    const seenIds = new Set<string>();
    const allPages: any[] = [];

    const fetchPaginated = async (startUrl: string) => {
      let nextUrl: string | undefined = startUrl;
      while (nextUrl) {
        const response = await (await fetch(nextUrl)).json();
        if (response.data) {
          for (const page of response.data) {
            if (!seenIds.has(page.id)) {
              seenIds.add(page.id);
              allPages.push(page);
            }
          }
        }
        nextUrl = response.paging?.next;
      }
    };

    // Fetch pages the user explicitly shared during the OAuth dialog
    await fetchPaginated(
      `https://graph.facebook.com/${META_GRAPH_API_VERSION}/me/accounts?fields=id,username,name,access_token,picture.type(large)&limit=100&access_token=${accessToken}`
    );

    // Also fetch pages via Business Manager API to discover pages
    // not selected during the OAuth page selection step
    try {
      let bizUrl:
        | string
        | undefined = `https://graph.facebook.com/${META_GRAPH_API_VERSION}/me/businesses?access_token=${accessToken}`;

      while (bizUrl) {
        const bizResponse = await (await fetch(bizUrl)).json();
        if (bizResponse.data) {
          for (const business of bizResponse.data) {
            try {
              await fetchPaginated(
                `https://graph.facebook.com/${META_GRAPH_API_VERSION}/${business.id}/owned_pages?fields=id,username,name,access_token,picture.type(large)&limit=100&access_token=${accessToken}`
              );
            } catch {
              // Continue with other businesses
            }

            try {
              await fetchPaginated(
                `https://graph.facebook.com/${META_GRAPH_API_VERSION}/${business.id}/client_pages?fields=id,username,name,access_token,picture.type(large)&limit=100&access_token=${accessToken}`
              );
            } catch {
              // Continue with other businesses
            }
          }
        }
        bizUrl = bizResponse.paging?.next;
      }
    } catch {
      // Business Manager API not available for all users
    }

    return allPages;
  }

  async fetchPageInformation(accessToken: string, data: { page: string }) {
    const pageId = data.page;
    const fields = 'id,username,name,access_token,picture.type(large)';
    let foundWithoutToken = false;

    const searchPaginated = async (startUrl: string) => {
      let url: string | undefined = startUrl;
      while (url) {
        const response = await (await fetch(url)).json();
        if (response.data) {
          const page = response.data.find(
            (p: any) => String(p.id) === String(pageId)
          );
          // A page listed through a business the user has no role on comes
          // back without a page token, keep looking for a listing that has one
          if (page && !page.access_token) {
            foundWithoutToken = true;
          } else if (page) {
            return {
              id: page.id,
              name: page.name,
              access_token: page.access_token,
              picture: page.picture?.data?.url || '',
              username: page.username,
            };
          }
        }
        url = response.paging?.next;
      }
      return null;
    };

    // 1. Check /me/accounts
    const fromAccounts = await searchPaginated(
      `https://graph.facebook.com/${META_GRAPH_API_VERSION}/me/accounts?fields=${fields}&limit=100&access_token=${accessToken}`
    );
    if (fromAccounts) return fromAccounts;

    // 2. Check Business Manager owned_pages and client_pages
    try {
      let bizUrl:
        | string
        | undefined = `https://graph.facebook.com/${META_GRAPH_API_VERSION}/me/businesses?access_token=${accessToken}`;

      while (bizUrl) {
        const bizResponse = await (await fetch(bizUrl)).json();
        if (bizResponse.data) {
          for (const business of bizResponse.data) {
            try {
              const fromOwned = await searchPaginated(
                `https://graph.facebook.com/${META_GRAPH_API_VERSION}/${business.id}/owned_pages?fields=${fields}&limit=100&access_token=${accessToken}`
              );
              if (fromOwned) return fromOwned;
            } catch {
              // Continue with other businesses
            }

            try {
              const fromClient = await searchPaginated(
                `https://graph.facebook.com/${META_GRAPH_API_VERSION}/${business.id}/client_pages?fields=${fields}&limit=100&access_token=${accessToken}`
              );
              if (fromClient) return fromClient;
            } catch {
              // Continue with other businesses
            }
          }
        }
        bizUrl = bizResponse.paging?.next;
      }
    } catch {
      // Business Manager API not available for all users
    }

    if (foundWithoutToken) {
      throw new Error(
        'Your Facebook user has no permission to manage this page. Ask a page admin for full content access, then reconnect the channel'
      );
    }

    throw new Error('Page not found in your accounts');
  }

  // Single, read-only status check of a story video - the polling loop that
  // used to live inside post() is now driven by the post workflow.
  private async fbVideoStatus(videoId: string, accessToken: string) {
    const { status } = await (
      await this.fetch(
        `https://graph.facebook.com/${META_GRAPH_API_VERSION}/${videoId}?fields=status&access_token=${accessToken}`,
        undefined,
        '',
        0,
        true
      )
    ).json();

    const videoStatus = status?.video_status || 'in_progress';

    if (videoStatus === 'error') {
      throw new BadBody(
        this.identifier,
        JSON.stringify({ status }),
        '{}',
        'Video processing failed'
      );
    }

    return videoStatus === 'upload_complete' || videoStatus === 'ready';
  }

  async postPending(
    id: string,
    accessToken: string,
    postDetails: PostDetails<FacebookDto>[],
    integration: Integration
  ): Promise<PostResponse[]> {
    const [firstPost] = postDetails;
    const isStory = firstPost?.settings?.post_type === 'story';

    if (isStory) {
      // Only upload the media here - uploads are invisible until the
      // publish calls, which run one at a time in finalizePost so a failure
      // can never re-publish the stories that already went out.
      const items = [];
      for (const media of firstPost?.media || []) {
        if (hasExtension(media.path, 'mp4')) {
          const { video_id, upload_url } = await (
            await this.fetch(
              `https://graph.facebook.com/${META_GRAPH_API_VERSION}/${id}/video_stories?upload_phase=start&access_token=${accessToken}`,
              {
                method: 'POST',
              },
              'start video story upload'
            )
          ).json();

          await this.fetch(
            upload_url,
            {
              method: 'POST',
              headers: {
                Authorization: `OAuth ${accessToken}`,
                file_url: media.path,
              },
            },
            'upload video story'
          );

          items.push({ kind: 'video', mediaId: video_id });
        } else {
          const { id: photoId } = await (
            await this.fetch(
              `https://graph.facebook.com/${META_GRAPH_API_VERSION}/${id}/photos?access_token=${accessToken}`,
              {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                  url: media.path,
                  published: false,
                }),
              },
              'upload photo story'
            )
          ).json();

          items.push({ kind: 'photo', mediaId: photoId });
        }
      }

      return [
        {
          id: firstPost.id,
          postId: '',
          releaseURL: '',
          status: 'pending',
          pendingData: {
            postType: 'story',
            items,
            publishedCount: 0,
            lastPostId: '',
          },
        },
      ];
    }

    return this.postNonStory(id, accessToken, postDetails);
  }

  override async checkPostStatus(
    accessToken: string,
    pendingData: {
      postType: 'story';
      items: { kind: 'video' | 'photo'; mediaId: string }[];
      publishedCount: number;
      lastPostId: string;
      attempting?: number | null;
      confirmed?: boolean;
    },
    integration: Integration
  ): Promise<PendingCheckResponse> {
    // A confirmed publish attempt died without reporting its result: Facebook
    // has no API to ask whether a story was published, so never publish that
    // item again - stop with an explicit warning instead.
    if (pendingData.attempting != null && pendingData.confirmed) {
      throw new BadBody(
        this.identifier,
        '{}',
        '{}',
        'Facebook may have already published part of the story, please check your page before posting again to avoid duplicates'
      );
    }

    // wait for every not-yet-published video to finish processing, photos are
    // ready as soon as they are uploaded
    for (const item of pendingData.items.slice(pendingData.publishedCount)) {
      if (item.kind !== 'video') {
        continue;
      }

      if (!(await this.fbVideoStatus(item.mediaId, accessToken))) {
        return { status: 'pending', pendingData };
      }
    }

    // witness the armed publish so finalizePost knows the attempt is uniquely
    // accounted for before it mutates anything
    if (pendingData.attempting != null && !pendingData.confirmed) {
      return {
        status: 'ready',
        pendingData: { ...pendingData, confirmed: true },
      };
    }

    return { status: 'ready', pendingData };
  }

  override async finalizePost(
    accessToken: string,
    pendingData: {
      postType: 'story';
      items: { kind: 'video' | 'photo'; mediaId: string }[];
      publishedCount: number;
      lastPostId: string;
      attempting?: number | null;
      confirmed?: boolean;
    },
    integration: Integration
  ): Promise<PendingCheckResponse> {
    // Publish exactly one story per call, with an arm -> confirm -> publish
    // handshake: the publish only runs after checkPostStatus witnessed the
    // intent, so a run that dies mid-publish is detectable and the item is
    // never published twice.
    if (pendingData.attempting == null || !pendingData.confirmed) {
      return {
        status: 'pending',
        pendingData: {
          ...pendingData,
          attempting: pendingData.publishedCount,
          confirmed: false,
        },
      };
    }

    const item = pendingData.items[pendingData.publishedCount];

    const { post_id: storyPostId } = await (
      await this.fetch(
        item.kind === 'video'
          ? `https://graph.facebook.com/${META_GRAPH_API_VERSION}/${integration.internalId}/video_stories?upload_phase=finish&video_id=${item.mediaId}&access_token=${accessToken}`
          : `https://graph.facebook.com/${META_GRAPH_API_VERSION}/${integration.internalId}/photo_stories?photo_id=${item.mediaId}&access_token=${accessToken}`,
        {
          method: 'POST',
        },
        item.kind === 'video'
          ? 'finish video story upload'
          : 'publish photo story'
      )
    ).json();

    const publishedCount = pendingData.publishedCount + 1;

    if (publishedCount < pendingData.items.length) {
      return {
        status: 'pending',
        pendingData: {
          ...pendingData,
          publishedCount,
          lastPostId: storyPostId,
          attempting: null,
          confirmed: false,
        },
      };
    }

    return {
      status: 'completed',
      postId: storyPostId,
      releaseURL: `https://www.facebook.com/stories/${storyPostId}`,
    };
  }

  // Old blocking behavior, kept for workflow versions before v1.0.6 that don't
  // know how to resolve a `pending` response.
  async post(
    id: string,
    accessToken: string,
    postDetails: PostDetails<FacebookDto>[],
    integration: Integration
  ): Promise<PostResponse[]> {
    const [firstPost] = postDetails;
    const [response] = await this.postPending(
      id,
      accessToken,
      postDetails,
      integration
    );

    if (response.status !== 'pending') {
      return [response];
    }

    let pendingData = response.pendingData;
    const started = Date.now();

    // eslint-disable-next-line no-constant-condition
    while (true) {
      // Cap below the 10-minute activity timeout of the old workflows using
      // this method: failing here (non-retryable) is safe, timing the
      // activity out is not - a retried activity would publish again.
      if (Date.now() - started > 8 * 60 * 1000) {
        throw new BadBody(
          this.identifier,
          '{}',
          '{}',
          'Video processing timed out'
        );
      }

      const check = await this.checkPostStatus(
        accessToken,
        pendingData,
        integration
      );

      if (check.status === 'pending') {
        pendingData = check.pendingData;
        await timer(10000);
        continue;
      }

      const result =
        check.status === 'ready'
          ? await this.finalizePost(accessToken, check.pendingData, integration)
          : check;

      if (result.status === 'completed') {
        return [
          {
            id: firstPost.id,
            postId: result.postId,
            releaseURL: result.releaseURL,
            status: 'success',
          },
        ];
      }

      pendingData = result.pendingData;
    }
  }

  private async postNonStory(
    id: string,
    accessToken: string,
    postDetails: PostDetails<FacebookDto>[]
  ): Promise<PostResponse[]> {
    const [firstPost] = postDetails;

    let finalId = '';
    let finalUrl = '';
    if (hasExtension(firstPost?.media?.[0]?.path, 'mp4')) {
      const {
        id: videoId,
        permalink_url,
        ...all
      } = await (
        await this.fetch(
          `https://graph.facebook.com/${META_GRAPH_API_VERSION}/${id}/videos?access_token=${accessToken}&fields=id,permalink_url`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              file_url: firstPost?.media?.[0]?.path!,
              description: firstPost.message,
              ...(firstPost?.settings?.title
                ? { title: firstPost.settings.title }
                : {}),
              published: true,
            }),
          },
          'upload mp4'
        )
      ).json();

      finalUrl = 'https://www.facebook.com/reel/' + videoId;
      finalId = videoId;
    } else {
      const uploadPhotos = !firstPost?.media?.length
        ? []
        : await Promise.all(
            firstPost.media.map(async (media) => {
              const { id: photoId } = await (
                await this.fetch(
                  `https://graph.facebook.com/${META_GRAPH_API_VERSION}/${id}/photos?access_token=${accessToken}`,
                  {
                    method: 'POST',
                    headers: {
                      'Content-Type': 'application/json',
                    },
                    body: JSON.stringify({
                      url: media.path,
                      published: false,
                    }),
                  },
                  'upload images slides'
                )
              ).json();

              return { media_fbid: photoId };
            })
          );

      // Background presets are only valid on text-only posts (no media) and
      // Facebook caps them at ~130 chars, so we only attach the preset when it
      // can apply.
      const presetId =
        !uploadPhotos?.length &&
        firstPost?.settings?.text_format_preset_id &&
        (firstPost.message?.length || 0) <= FACEBOOK_PRESET_MAX_CHARS
          ? firstPost.settings.text_format_preset_id
          : undefined;

      const publishFeed = async (withPreset: boolean) =>
        (
          await this.fetch(
            `https://graph.facebook.com/${META_GRAPH_API_VERSION}/${id}/feed?access_token=${accessToken}&fields=id,permalink_url`,
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                ...(uploadPhotos?.length
                  ? { attached_media: uploadPhotos }
                  : {}),
                ...(firstPost?.settings?.url
                  ? { link: firstPost.settings.url }
                  : {}),
                ...(withPreset && presetId
                  ? { text_format_preset_id: presetId }
                  : {}),
                message: firstPost.message,
                published: true,
              }),
            },
            'finalize upload'
          )
        ).json();

      // Facebook exposes no official preset list and adds/retires backgrounds
      // over time, so a stale text_format_preset_id can make FB reject the whole
      // post. Observed Graph API responses for a bad preset:
      //   - malformed id  -> HTTP 400, code 100, message names
      //                      "text_format_preset_id" explicitly
      //   - retired numeric id -> HTTP 500, code 1, generic "unknown error"
      //     (our fetch() retries 500s and then reports it with the body stripped)
      // So retry once without the preset on an explicit preset error or a
      // generic/unknown failure, but never on a recognized auth/token error
      // (dropping the background can't fix that). A retry that only succeeds once
      // the preset is removed confirms the preset was the cause.
      const isPresetRejection = (err: any): boolean => {
        const detail = `${err?.details?.[0]?.json ?? ''} ${err?.message ?? ''}`;
        if (
          /access token|re-authenticate|revoked|"code":\s*190\b/i.test(detail)
        ) {
          return false;
        }
        return (
          /text_format_preset_id/i.test(detail) ||
          /"code":\s*1\b/.test(detail) ||
          String(err?.message) === 'Unknown Error'
        );
      };

      let feedResult: any;
      try {
        feedResult = await publishFeed(!!presetId);
      } catch (err) {
        if (!presetId || !isPresetRejection(err)) {
          throw err;
        }
        // Surface the (recovered) rejection in the logs, since the fallback
        // below makes the activity succeed and Facebook's error would otherwise
        // be swallowed silently.
        console.warn(
          'Facebook rejected text_format_preset_id — dropping the background and publishing as plain text',
          {
            preset: presetId,
            facebook: (err as any)?.details?.[0]?.json,
            message: (err as any)?.message,
          }
        );
        feedResult = await publishFeed(false);
      }

      const { id: postId, permalink_url, ...all } = feedResult;

      finalUrl = permalink_url;
      finalId = postId;
    }

    return [
      {
        id: firstPost.id,
        postId: finalId,
        releaseURL: finalUrl,
        status: 'success',
      },
    ];
  }

  async comment(
    id: string,
    postId: string,
    lastCommentId: string | undefined,
    accessToken: string,
    postDetails: PostDetails<FacebookDto>[],
    integration: Integration
  ): Promise<PostResponse[]> {
    // Existing scheduled replies use their token grants, not consent defaults.
    const [commentPost] = postDetails;
    const replyToId = lastCommentId || postId;

    const data = await (
      await this.fetch(
        `https://graph.facebook.com/${META_GRAPH_API_VERSION}/${replyToId}/comments?access_token=${accessToken}&fields=id,permalink_url`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            ...(commentPost.media?.length
              ? { attachment_url: commentPost.media[0].path }
              : {}),
            message: commentPost.message,
          }),
        },
        'add comment'
      )
    ).json();

    return [
      {
        id: commentPost.id,
        postId: data.id,
        releaseURL: data.permalink_url,
        status: 'success',
      },
    ];
  }

  // pages_manage_posts (a default scope, approved) lets the Page delete its
  // own posts, photos and videos (PD_FF_ENGAGEMENT). Facebook removes the
  // comments under the post with it, so only the post is deleted. A post
  // confirmed gone counts as deleted, so a stopped delete can be retried.
  deleteRepliesWithPost = true;
  // A story with several media went out as several stories and only the
  // last one's id is stored, so stories are refused rather than half
  // deleted (they expire on Facebook after 24 hours anyway)
  deletePublishedRefusal = (published: PublishedPost) =>
    String(published.releaseURL || '').startsWith('https://www.facebook.com/stories/')
      ? 'Facebook stories cannot be deleted from PostDelegate (a story with several media is several stories). Delete it on Facebook, or wait for it to expire.'
      : undefined;
  async deletePublishedPost(id: string, accessToken: string, postId: string) {
    const post = `https://graph.facebook.com/${META_GRAPH_API_VERSION}/${encodeURIComponent(
      postId
    )}`;
    const token = `access_token=${encodeURIComponent(accessToken)}`;
    await metaGraphCall(
      { identifier: this.identifier, network: 'Facebook' },
      `${post}?${token}`,
      { method: 'DELETE' },
      'PostDelegate to delete Page posts',
      'Facebook is limiting requests from this Page right now. Try again later, or delete it only in PostDelegate.',
      `${post}?fields=id&${token}`
    );
  }

  // The Messages inbox (PD_FF_MESSAGES): one Graph call that never retries,
  // so a sent message is never sent twice; a send without an answer (no
  // response, or a Meta server error) is `unconfirmed`, never assumed lost.
  // A failure becomes MessagingFailed without the response, the URL or the
  // token. A read Meta refuses with code 100 is read again from fallbackUrl,
  // the documented minimal query, for this request only (`onFallback` is
  // told). `missing: 'skip'` answers undefined for an object that no longer
  // exists. `deadline` ends the call when a longer read runs out of time.
  private async metaMessaging(
    url: string,
    init: RequestInit = {},
    options: {
      fallbackUrl?: string;
      missing?: 'skip';
      deadline?: number;
      onFallback?: () => void;
    } = {}
  ): Promise<any> {
    const left = options.deadline ? options.deadline - Date.now() : META_CALL_MS * 2;
    if (left <= 0) throw new MessagingFailed('unavailable');
    let response: Response;
    try {
      response = await fetch(url, {
        ...init,
        signal: AbortSignal.timeout(Math.min(left, META_CALL_MS * 2)),
      });
    } catch (err) {
      throw new MessagingFailed(init.method === 'POST' ? 'unconfirmed' : 'unavailable');
    }
    const body: any = await response.json().catch(() => ({}));
    if (response.ok && !body?.error) {
      return body;
    }
    const code = body?.error?.code;
    const subcode = body?.error?.error_subcode;
    if (init.method === 'POST' && response.status >= 500) {
      console.error('messages: Meta Graph send without an answer', response.status, code);
      throw new MessagingFailed('unconfirmed');
    }
    if (options.fallbackUrl && metaQueryError(body?.error)) {
      console.warn('messages: Meta refused field expansion, reading the documented way', code, subcode);
      options.onFallback?.();
      return this.metaMessaging(options.fallbackUrl, init, {
        missing: options.missing,
        deadline: options.deadline,
      });
    }
    if (options.missing === 'skip' && metaMissing(body?.error)) {
      return undefined;
    }
    console.error('messages: Meta Graph call failed', code, subcode);
    throw new MessagingFailed(metaMessagingFailure(code, subcode));
  }

  // the newest messages of a conversation with their details. With field
  // expansion they came with the conversation; otherwise Meta lists the ids
  // and each message is read on its own, the documented way
  private async metaThreadMessages(
    conversation: any,
    accessToken: string,
    inbox: MetaInbox,
    max: number,
    deadline: number
  ): Promise<any[]> {
    let listed: any[] | undefined = conversation?.messages?.data;
    if (!listed) {
      const read = await this.metaMessaging(
        `https://${inbox.host}/${META_GRAPH_API_VERSION}/${encodeURIComponent(
          conversation.id
        )}?fields=messages&access_token=${accessToken}`,
        {},
        { deadline }
      );
      listed = read?.messages?.data || [];
    }
    const newest = listed.slice(0, max);
    if (newest.every((message) => message?.from)) {
      return newest;
    }
    // One at a time, spaced out: Meta allows only a couple of conversation
    // calls a second. A deleted message is skipped; any other failure (a
    // rate limit, a permission, an outage, the read running out of time)
    // fails the whole read, so the reply window is never worked out from a
    // partial thread
    const detailed: any[] = [];
    let first = true;
    for (const message of newest) {
      if (!message?.from) {
        if (!first) await wait(META_READ_GAP_MS);
        first = false;
      }
      const read = message?.from
        ? message
        : await this.metaMessaging(
            `https://${inbox.host}/${META_GRAPH_API_VERSION}/${encodeURIComponent(
              message.id
            )}?fields=${MESSAGE_FIELDS}&access_token=${accessToken}`,
            {},
            { missing: 'skip', deadline }
          );
      if (read) detailed.push(read);
    }
    return detailed;
  }

  private metaIsSelf(id: string, inbox: MetaInbox, person: any) {
    return (
      !!person &&
      (person.id === id ||
        (!!inbox.username && person.username === inbox.username))
    );
  }

  // the other person of a conversation: from its participants, or from its
  // messages when Meta did not list them
  private metaParticipant(
    id: string,
    inbox: MetaInbox,
    conversation: any,
    messages: any[]
  ): MessageParticipant {
    const people = [
      ...(conversation?.participants?.data || []),
      ...messages.flatMap((message) => [
        message?.from,
        ...(message?.to?.data || []),
      ]),
    ];
    const other = people.find(
      (person) => person?.id && !this.metaIsSelf(id, inbox, person)
    );
    return {
      id: other?.id || '',
      name: other?.name || other?.username || '',
      ...(other?.username ? { username: other.username } : {}),
    };
  }

  private metaMessage(
    id: string,
    inbox: MetaInbox,
    message: any
  ): ConversationMessage {
    return {
      id: message.id,
      text: message.message || '',
      createdAt: metaTime(message.created_time),
      own: this.metaIsSelf(id, inbox, message.from),
    };
  }

  // The Messages inbox (PD_FF_MESSAGES), pages_messaging: the Page's latest
  // Messenger conversations. The Instagram Login provider reads its inbox
  // through the same calls on graph.instagram.com
  async listConversations(
    id: string,
    accessToken: string,
    limit: number,
    inbox: MetaInbox = MESSENGER_INBOX
  ): Promise<MessageConversation[]> {
    const root = `https://${inbox.host}/${META_GRAPH_API_VERSION}/${id}/conversations?platform=${inbox.platform}&limit=${limit}&access_token=${accessToken}`;
    const fields = encodeURIComponent(
      `id,updated_time,participants,messages.limit(1){${MESSAGE_FIELDS}}`
    );
    // Without field expansion the list is read with its documented fields
    // only, and shown without the last message: reading it would be one more
    // call for every conversation
    let expanded = true;
    const { data = [] } = await this.metaMessaging(`${root}&fields=${fields}`, {}, {
      fallbackUrl: `${root}&fields=${encodeURIComponent('id,updated_time,participants')}`,
      deadline: Date.now() + META_READ_MS,
      onFallback: () => {
        expanded = false;
      },
    });
    const conversations: MessageConversation[] = [];
    for (const conversation of data) {
      const [latest] = expanded
        ? conversation?.messages?.data || []
        : [];
      conversations.push({
        id: conversation.id,
        participant: this.metaParticipant(
          id,
          inbox,
          conversation,
          latest ? [latest] : []
        ),
        snippet: latest?.message || '',
        updatedAt: metaTime(conversation.updated_time || latest?.created_time),
      });
    }
    return conversations.sort(
      (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
    );
  }

  async conversationMessages(
    id: string,
    accessToken: string,
    conversationId: string,
    inbox: MetaInbox = MESSENGER_INBOX
  ): Promise<ConversationThread> {
    const root = `https://${inbox.host}/${META_GRAPH_API_VERSION}/${encodeURIComponent(
      conversationId
    )}?access_token=${accessToken}`;
    const fields = encodeURIComponent(
      `id,participants,messages.limit(${THREAD_MESSAGES}){${MESSAGE_FIELDS}}`
    );
    const deadline = Date.now() + META_READ_MS;
    const conversation = await this.metaMessaging(`${root}&fields=${fields}`, {}, {
      fallbackUrl: `${root}&fields=messages`,
      deadline,
    });
    const messages = await this.metaThreadMessages(
      { ...conversation, id: conversationId },
      accessToken,
      inbox,
      THREAD_MESSAGES,
      deadline
    );
    return {
      participant: this.metaParticipant(id, inbox, conversation, messages),
      messages: messages
        .map((message) => this.metaMessage(id, inbox, message))
        .sort(
          (a, b) =>
            new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
        ),
    };
  }

  // Whether the Page token holds both messaging permissions (the Page's
  // granted scopes, read with the app token), kept a few minutes per Page and
  // token. undefined when Meta can't say
  async messagingPermissionGranted(id: string, accessToken: string) {
    const token = createHash('sha256').update(accessToken || '').digest('hex');
    const cached = MESSAGING_GRANTS.get(id);
    if (cached && cached.token === token && cached.until > Date.now()) {
      return cached.granted;
    }
    const granted = await this.metaPermissionGranted(accessToken);
    if (MESSAGING_GRANTS.size > 1000) MESSAGING_GRANTS.clear();
    MESSAGING_GRANTS.set(id, { token, granted, until: Date.now() + MESSAGING_GRANTS_MS });
    return granted;
  }

  private async metaPermissionGranted(accessToken: string) {
    try {
      const { data } = await (
        await fetch(
          `https://graph.facebook.com/${META_GRAPH_API_VERSION}/debug_token?input_token=${accessToken}&access_token=${process.env.FACEBOOK_APP_ID}|${process.env.FACEBOOK_APP_SECRET}`,
          { signal: AbortSignal.timeout(30_000) }
        )
      ).json();
      if (!data?.is_valid || !Array.isArray(data.scopes)) return undefined;
      return ['pages_messaging', 'pages_manage_metadata'].every((scope) =>
        data.scopes.includes(scope)
      );
    } catch (err) {
      return undefined;
    }
  }

  // A standard reply (messaging_type RESPONSE on Messenger) inside Meta's
  // 24-hour window; no message tag is sent. Sent once, never retried.
  async sendConversationMessage(
    id: string,
    accessToken: string,
    recipientId: string,
    message: string,
    inbox: MetaInbox = MESSENGER_INBOX
  ) {
    const sent = await this.metaMessaging(
      `https://${inbox.host}/${META_GRAPH_API_VERSION}/${id}/messages?access_token=${accessToken}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          recipient: { id: recipientId },
          ...(inbox.platform === 'messenger'
            ? { messaging_type: 'RESPONSE' }
            : {}),
          message: { text: message },
        }),
      }
    );
    if (typeof sent?.message_id !== 'string' || !sent.message_id.trim()) {
      throw new MessagingFailed('unconfirmed');
    }
    return { id: sent.message_id as string };
  }

  async accountStats(id: string, accessToken: string): Promise<AccountStats> {
    const { followers_count, fan_count, error } = await (
      await fetch(
        `https://graph.facebook.com/${META_GRAPH_API_VERSION}/${id}?fields=followers_count,fan_count&access_token=${accessToken}`
      )
    ).json();

    if (error) {
      throw new Error(error.message);
    }

    const followers =
      typeof followers_count === 'number' ? followers_count : fan_count;
    return typeof followers === 'number' ? { followers } : {};
  }

  async analytics(
    id: string,
    accessToken: string,
    date: number
  ): Promise<AnalyticsData[]> {
    const until = dayjs().endOf('day').unix();
    const since = dayjs().subtract(date, 'day').unix();

    // Reach/impression metrics (page_impressions_unique, page_posts_impressions_unique,
    // page_video_views) were deprecated by Meta on 2026-06-15 and now return an
    // "invalid metric" error. They are replaced by the Media Views metrics, which
    // require Graph API v23.0+:
    //   - page_total_media_view_unique: total unique views on the page's media (reach)
    //   - page_media_view: total media views, broken down between paid and organic
    const { data, error } = await (
      await fetch(
        `https://graph.facebook.com/${META_GRAPH_API_VERSION}/${id}/insights?metric=page_total_media_view_unique,page_media_view,page_post_engagements,page_daily_follows&access_token=${accessToken}&period=day&since=${since}&until=${until}`
      )
    ).json();

    // Throw so checkAnalytics doesn't cache the empty result for an hour.
    if (error) {
      console.warn('Facebook page insights returned an error:', { id, error });
      throw new Error(error.message);
    }

    // page_media_view returns paid/organic breakdowns as an object; sum them to
    // keep the single-total UI working.
    const sumValue = (value: any): number => {
      if (value && typeof value === 'object') {
        return Object.values(value as Record<string, number>).reduce(
          (sum: number, v: number) => sum + (Number(v) || 0),
          0
        );
      }
      return Number(value) || 0;
    };

    return (
      data?.map((d: any) => ({
        label:
          d.name === 'page_total_media_view_unique'
            ? 'Page Impressions'
            : d.name === 'page_post_engagements'
            ? 'Posts Engagement'
            : d.name === 'page_daily_follows'
            ? 'Page followers'
            : 'Media views',
        data: d?.values?.map((v: any) => ({
          total: sumValue(v.value),
          date: dayjs(v.end_time).format('YYYY-MM-DD'),
        })),
      })) || []
    );
  }

  async postAnalytics(
    integrationId: string,
    accessToken: string,
    postId: string,
    date: number
  ): Promise<AnalyticsData[]> {
    const today = dayjs().format('YYYY-MM-DD');

    // The stored id (releaseId) shape depends on the post type set in post():
    //   - feed post  -> `{pageid}_{postid}` (contains `_`), has an `insights` edge
    //   - reel/video -> bare numeric video id, NO `insights` edge (only `video_insights`)
    //   - story      -> bare story id, no usable insights via this path
    // There is no separate stored type, so id shape is the discriminator. Calling
    // `/{videoId}/insights` on a video/story node returns
    // `(#100) Tried accessing nonexisting field (insights)`, which is what surfaced
    // in prod as "Error fetching Facebook post analytics: ApplicationFailure". Route
    // bare ids to the video-only edge instead.
    if (!postId.includes('_')) {
      return this.videoPostAnalytics(accessToken, postId, today);
    }

    try {
      // Fetch post insights from Facebook Graph API.
      // post_impressions_unique was deprecated by Meta on 2026-06-15; it is replaced
      // by post_total_media_view_unique (unique media views = reach), available on
      // Graph API v23.0+. Engagement metrics below are unaffected.
      const { data } = await (
        await fetch(
          `https://graph.facebook.com/${META_GRAPH_API_VERSION}/${postId}/insights?metric=post_total_media_view_unique,post_reactions_by_type_total,post_clicks,post_clicks_by_type&access_token=${accessToken}`
        )
      ).json();

      if (!data || data.length === 0) {
        return [];
      }

      const result: AnalyticsData[] = [];

      for (const metric of data) {
        const value = metric.values?.[0]?.value;
        if (value === undefined) continue;

        let label = '';
        let total = '';

        switch (metric.name) {
          case 'post_total_media_view_unique':
            label = 'Impressions';
            total = String(value);
            break;
          case 'post_clicks':
            label = 'Clicks';
            total = String(value);
            break;
          case 'post_clicks_by_type':
            // This returns an object with click types
            if (typeof value === 'object') {
              const totalClicks = Object.values(
                value as Record<string, number>
              ).reduce((sum: number, v: number) => sum + v, 0);
              label = 'Clicks by Type';
              total = String(totalClicks);
            }
            break;
          case 'post_reactions_by_type_total':
            // This returns an object with reaction types
            if (typeof value === 'object') {
              const totalReactions = Object.values(
                value as Record<string, number>
              ).reduce((sum: number, v: number) => sum + v, 0);
              label = 'Reactions';
              total = String(totalReactions);
            }
            break;
        }

        if (label) {
          result.push({
            label,
            percentageChange: 0,
            data: [{ total, date: today }],
          });
        }
      }

      return result;
    } catch (err) {
      console.error('Error fetching Facebook post analytics:', err);
      return [];
    }
  }

  // Video/reel posts store a bare video id whose node has no `insights` edge; their
  // analytics live on the `/{videoId}/video_insights` edge instead. Story posts also
  // store a bare id but have no usable insights here — the video_insights call comes
  // back with an `error` (or empty data), which we swallow to an empty result so a
  // single story/video can't break the statistics page.
  private async videoPostAnalytics(
    accessToken: string,
    videoId: string,
    today: string
  ): Promise<AnalyticsData[]> {
    try {
      // Metric names verified against the Graph API v23.0 video_insights docs:
      //   - total_video_views: 3s+ (or full, if shorter) plays
      //   - total_video_reactions_by_type_total: reactions object, keyed by type
      // total_video_impressions is no longer accepted (Graph answers
      // "The value must be a valid insights metric", which fails the whole
      // request), so it is not requested.
      // Reels never return the total_video_* metrics (the edge answers with an
      // empty data array), only the reels ones, so both sets are requested at
      // once and Graph simply omits the metrics that don't apply:
      //   - fb_reels_total_plays: plays including replays
      //   - post_video_likes_by_reaction_type: reactions object, keyed by type
      //   - post_video_social_actions: comments/shares object, keyed by type
      // Use plain fetch (not this.fetch) so a `(#100) nonexisting field` / story
      // response doesn't throw an ApplicationFailure — we want a quiet `[]` instead.
      const { data, error } = await (
        await fetch(
          `https://graph.facebook.com/${META_GRAPH_API_VERSION}/${videoId}/video_insights?metric=total_video_views,total_video_reactions_by_type_total,fb_reels_total_plays,post_video_likes_by_reaction_type,post_video_social_actions&access_token=${accessToken}`
        )
      ).json();

      // Stories (and videos without this edge) come back with an error / no data —
      // return an empty result quietly rather than logging a scary error. But a
      // `nonexisting field (video_insights)` is the only "expected" error here; any
      // other error (bad metric name, token, permissions) means the fix is silently
      // returning empty when it shouldn't be, so surface it as a warning (not a throw,
      // not a scary error) so it's diagnosable without breaking the statistics page.
      if (error || !data || data.length === 0) {
        if (error && !/nonexisting field/i.test(error.message || '')) {
          console.warn('Facebook video_insights returned an error:', {
            videoId,
            error,
          });
        }
        return [];
      }

      const result: AnalyticsData[] = [];

      for (const metric of data) {
        const value = metric.values?.[0]?.value;
        if (value === undefined) continue;

        let label = '';
        let total = '';

        switch (metric.name) {
          case 'total_video_views':
            label = 'Views';
            total = String(value);
            break;
          case 'fb_reels_total_plays':
            label = 'Plays';
            total = String(value);
            break;
          case 'total_video_reactions_by_type_total':
          case 'post_video_likes_by_reaction_type':
            // This returns an object with reaction types
            if (typeof value === 'object') {
              const totalReactions = Object.values(
                value as Record<string, number>
              ).reduce((sum: number, v: number) => sum + v, 0);
              label = 'Reactions';
              total = String(totalReactions);
            }
            break;
          case 'post_video_social_actions':
            // This returns an object with action types (comments, shares)
            if (typeof value === 'object') {
              const totalActions = Object.values(
                value as Record<string, number>
              ).reduce((sum: number, v: number) => sum + v, 0);
              label = 'Engagement';
              total = String(totalActions);
            }
            break;
        }

        if (label) {
          result.push({
            label,
            percentageChange: 0,
            data: [{ total, date: today }],
          });
        }
      }

      return result;
    } catch (err) {
      console.error('Error fetching Facebook video post analytics:', err);
      return [];
    }
  }

  // Marketing API calls (PD_FF_ADS). They run with the user token the channel
  // was connected with (kept as refreshToken), a Page token can't manage an
  // ad account. Plain fetch on purpose: a create call is never retried (a
  // retry could create a second campaign), and a failure never flags the
  // channel for a reconnect, publishing keeps working whatever an ad does.
  // With a deadline (epoch ms) the call never runs past it.
  private async adsRequest(
    integration: Integration,
    path: string,
    params: Record<string, unknown> = {},
    method: 'GET' | 'POST' = 'GET',
    deadline?: number
  ): Promise<any> {
    const token = integration.refreshToken;
    if (!token) {
      throw new AdsAccessError(ADS_ACCESS_MESSAGE);
    }
    const timeout = Math.min(
      ADS_REQUEST_TIMEOUT_MS,
      deadline ? deadline - Date.now() : ADS_REQUEST_TIMEOUT_MS
    );
    if (timeout <= 0) {
      throw new Error('Facebook took too long to answer, try again');
    }
    const url = new URL(
      `https://graph.facebook.com/${META_GRAPH_API_VERSION}${path}`
    );
    const init: RequestInit = {
      method,
      signal: AbortSignal.timeout(timeout),
    };
    if (method === 'GET') {
      for (const [key, value] of Object.entries(params)) {
        url.searchParams.set(
          key,
          typeof value === 'string' ? value : JSON.stringify(value)
        );
      }
      url.searchParams.set('access_token', token);
    } else {
      init.headers = { 'Content-Type': 'application/json' };
      init.body = JSON.stringify({ ...params, access_token: token });
    }
    const response = await fetch(url.toString(), init);
    const json = await response.json().catch(() => ({}));
    if (json?.error || !response.ok) {
      const error = json?.error || {};
      const message =
        error.error_user_msg || error.message || 'Facebook did not answer';
      // 190: the token expired or was revoked; 10 / 200 / 294: a permission
      // the ad calls need is missing
      if (
        error.code === 190 ||
        ((error.code === 10 || error.code === 200 || error.code === 294) &&
          /permission|ads_management|ads_read|instagram_basic/i.test(
            error.message || ''
          ))
      ) {
        throw new AdsAccessError(ADS_ACCESS_MESSAGE);
      }
      throw new Error(message);
    }
    return json;
  }

  // A create call of a boost: only with a full call's time left before the
  // deadline, so a boost is refused before an object is created rather than
  // left half way when the time runs out
  private async adsCreate(
    integration: Integration,
    path: string,
    params: Record<string, unknown>,
    deadline: number
  ) {
    if (deadline - Date.now() < ADS_REQUEST_TIMEOUT_MS) {
      throw new Error('Facebook took too long to answer, try again');
    }
    const result = await this.adsRequest(integration, path, params, 'POST', deadline);
    if (typeof result?.id !== 'string' || !result.id.trim() || result.success === false) {
      throw new Error('Facebook did not confirm creation of the ad.');
    }
    return { id: result.id as string };
  }

  // every page of a Graph list, up to 5 pages of 100, stopping at the deadline
  private async adsList(
    integration: Integration,
    path: string,
    fields: string,
    deadline?: number
  ) {
    const items: any[] = [];
    let after: string | undefined;
    for (let page = 0; page < 5; page++) {
      // later pages are skipped at the deadline, the first one never is
      if (page && deadline && Date.now() >= deadline) break;
      const { data = [], paging } = await this.adsRequest(
        integration,
        path,
        { fields, limit: '100', ...(after ? { after } : {}) },
        'GET',
        deadline
      );
      items.push(...data);
      after = paging?.next ? paging?.cursors?.after : undefined;
      if (!after) break;
    }
    return items;
  }

  async adAccounts(
    integration: Integration,
    deadline?: number
  ): Promise<AdAccount[]> {
    const { data: permissions = [] } = await this.adsRequest(
      integration,
      '/me/permissions',
      {},
      'GET',
      deadline
    );
    const granted = permissions
      .filter((p: any) => p.status === 'granted')
      .map((p: any) => p.permission);
    if (!ADS_SCOPES.every((scope) => granted.includes(scope))) {
      throw new AdsAccessError(ADS_ACCESS_MESSAGE);
    }
    const { name: user } = await this.adsRequest(
      integration,
      '/me',
      { fields: 'name' },
      'GET',
      deadline
    );
    const accounts = await this.adsList(
      integration,
      '/me/adaccounts',
      'id,name,currency,account_status,min_daily_budget,business_name,default_dsa_beneficiary,default_dsa_payor',
      deadline
    );
    return accounts.map((account) => ({
      id: String(account.id),
      name: account.name || String(account.id),
      currency: account.currency,
      minDailyBudget: Number(account.min_daily_budget) || 0,
      // 1 ACTIVE; disabled, unsettled, in review or closed accounts don't
      // deliver
      active: Number(account.account_status) === 1,
      // who the account (and so the bill) belongs to
      owner: account.business_name || `${user || 'Facebook user'} (personal)`,
      beneficiary: account.default_dsa_beneficiary || undefined,
      payor: account.default_dsa_payor || undefined,
    }));
  }

  // The Page an ad is run as: the boosted Page itself, or the Page the
  // Instagram account is linked to. The connected user must manage it:
  // their own Pages first (usually one call), then, like the connect flow,
  // a Page they manage through a business portfolio
  private async boostPage(
    integration: Integration,
    owner: BoostOwner,
    deadline?: number
  ) {
    if (!this.boostsNetworks[owner.network]) {
      throw new Error('This ads connection can not boost posts of that channel');
    }
    const instagram = owner.network === 'instagram';
    const fields = instagram ? 'id,instagram_business_account' : 'id';
    const matches = (page: any) =>
      instagram
        ? String(page.instagram_business_account?.id || '') === owner.ownerId
        : String(page.id) === owner.ownerId;
    const own = (
      await this.adsList(integration, '/me/accounts', fields, deadline)
    ).find(matches);
    if (own) {
      return String(own.id);
    }
    const business = this.scopes.includes('business_management')
      ? instagram
        ? await this.businessPage(integration, fields, matches, deadline)
        : await this.managedPage(integration, owner.ownerId, deadline)
      : undefined;
    if (business) {
      return business;
    }
    throw new Error(
      instagram
        ? 'This Instagram account is not linked to a Facebook Page the connected Facebook user manages. In Meta Business Suite, link the Instagram account to a Facebook Page (Settings > Linked accounts), make sure the ad account can use that Page, then try again.'
        : "The Facebook user of this connection doesn't manage that Page. Connect the Page with a user who manages it."
    );
  }

  // the one Page, looked up directly: Meta gives its access token only to a
  // user who can manage it (the token itself is not kept)
  private async managedPage(
    integration: Integration,
    pageId: string,
    deadline?: number
  ) {
    const page = await this.adsRequest(
      integration,
      `/${pageId}`,
      { fields: 'id,access_token' },
      'GET',
      deadline
    ).catch((): null => null);
    return page?.access_token ? pageId : undefined;
  }

  // the Page of the user's business portfolios an Instagram account is
  // linked to: the first match ends the search, and so does the deadline
  private async businessPage(
    integration: Integration,
    fields: string,
    matches: (page: any) => boolean,
    deadline?: number
  ) {
    const businesses = await this.adsList(
      integration,
      '/me/businesses',
      'id',
      deadline
    ).catch((): any[] => []);
    for (const business of businesses) {
      for (const edge of ['owned_pages', 'client_pages']) {
        if (deadline && Date.now() >= deadline) return undefined;
        const found = (
          await this.adsList(
            integration,
            `/${business.id}/${edge}`,
            fields,
            deadline
          ).catch((): any[] => [])
        ).find(matches);
        if (found) return String(found.id);
      }
    }
    return undefined;
  }

  async checkBoostOwner(integration: Integration, owner: BoostOwner) {
    await this.boostPage(integration, owner);
  }

  // Its own Page posts: a story is gone within a day and has no feed post to
  // promote, and Traffic needs a link to send people to
  boostObjectives(post: BoostablePost): AdObjective[] {
    if (post.settings?.post_type === 'story') return [];
    const link =
      !!post.settings?.url || /https?:\/\/\S+/i.test(post.content || '');
    return link
      ? ['engagement', 'traffic', 'awareness']
      : ['engagement', 'awareness'];
  }

  // The ad creative promotes the feed post itself (<page id>_<post id>). A
  // video or reel is stored by its video id, whose feed post is looked up.
  private async objectStoryId(
    integration: Integration,
    pageId: string,
    postId: string,
    deadline: number
  ) {
    let storyId = postId;
    if (!postId.includes('_')) {
      const { post_id } = await this.adsRequest(
        integration,
        `/${postId}`,
        { fields: 'post_id' },
        'GET',
        deadline
      );
      if (!post_id) {
        throw new Error('Facebook does not allow boosting this post');
      }
      storyId = String(post_id).includes('_')
        ? String(post_id)
        : `${pageId}_${post_id}`;
    }
    if (!storyId.startsWith(`${pageId}_`)) {
      throw new Error('This post was not published by the channel');
    }
    return storyId;
  }

  // What the ad shows and where: a Facebook post on Facebook, an Instagram
  // post on Instagram feed and Stories, and Reels when it is a video
  private async boostCreative(
    integration: Integration,
    boost: BoostPostParams,
    pageId: string,
    name: string
  ) {
    if (boost.network === 'facebook') {
      return {
        creative: {
          name,
          object_story_id: await this.objectStoryId(
            integration,
            pageId,
            boost.postId,
            boost.deadline
          ),
        },
        placements: { publisher_platforms: ['facebook'] },
      };
    }
    const media = await this.adsRequest(
      integration,
      `/${boost.postId}`,
      { fields: 'id,media_type,media_product_type' },
      'GET',
      boost.deadline
    );
    const video =
      media.media_type === 'VIDEO' || media.media_product_type === 'REELS';
    return {
      creative: {
        name,
        object_id: pageId,
        instagram_user_id: boost.ownerId,
        source_instagram_media_id: boost.postId,
      },
      placements: {
        publisher_platforms: ['instagram'],
        instagram_positions: video
          ? ['stream', 'story', 'reels']
          : ['stream', 'story'],
      },
    };
  }

  // Campaign, ad set, creative and ad, all left PAUSED: the caller saves
  // the ids and only then turns the campaign on with setAdStatus. The
  // campaign id is handed to onCampaign as soon as it exists. Any failure
  // deletes the campaign (and with it the ad set and ad), or pauses it when
  // the delete fails; BoostPartialError when even that could not be done.
  async boostPost(
    integration: Integration,
    boost: BoostPostParams
  ): Promise<BoostPostResult> {
    if (boost.specialAdCategories.includes('politics')) {
      // needs Meta's ad authorization and a "Paid for by" disclaimer
      throw new Error(
        'Ads about social issues, elections or politics need Meta ad authorization and a disclaimer. Create them in Meta Ads Manager.'
      );
    }
    if (!this.boostsNetworks[boost.network]?.includes(boost.objective)) {
      throw new Error('This objective is not available for this post');
    }
    const dsa = boost.countries.some((code) => DSA_COUNTRIES.includes(code));
    if (dsa && (!boost.beneficiary || !boost.payor)) {
      throw new Error(
        'Ads shown in the EU must say who benefits from them and who pays for them. Add both to the ad account, then try again.'
      );
    }
    const setup = BOOST_OBJECTIVES[boost.objective];
    const name = `PostDelegate boost ${boost.reference}`;
    const pageId = await this.boostPage(integration, boost, boost.deadline);
    const { creative, placements } = await this.boostCreative(
      integration,
      boost,
      pageId,
      name
    );
    const account = `/${boost.adAccountId}`;
    const categories = boost.specialAdCategories.map(
      (category) => SPECIAL_AD_CATEGORY_VALUES[category]
    );

    const { id: campaignId } = await this.adsCreate(
      integration,
      `${account}/campaigns`,
      {
        name,
        objective: setup.objective,
        buying_type: 'AUCTION',
        status: 'PAUSED',
        special_ad_categories: categories,
        ...(categories.length
          ? { special_ad_category_country: boost.countries }
          : {}),
        // required since v24 when the budget is set on the ad set
        is_adset_budget_sharing_enabled: false,
      },
      boost.deadline
    );

    try {
      await boost.onCampaign?.(campaignId);
      const { id: adSetId } = await this.adsCreate(
        integration,
        `${account}/adsets`,
        {
          name,
          campaign_id: campaignId,
          // a lifetime budget is a hard cap on the whole boost, a daily
          // budget may overspend a day by up to 75%
          lifetime_budget: boost.totalBudget,
          start_time: boost.startTime.toISOString(),
          end_time: boost.endTime.toISOString(),
          billing_event: 'IMPRESSIONS',
          optimization_goal: setup.optimization_goal,
          bid_strategy: 'LOWEST_COST_WITHOUT_CAP',
          ...(setup.destination_type
            ? { destination_type: setup.destination_type }
            : {}),
          ...(setup.promotePage ? { promoted_object: { page_id: pageId } } : {}),
          ...(dsa
            ? { dsa_beneficiary: boost.beneficiary, dsa_payor: boost.payor }
            : {}),
          targeting: {
            geo_locations: { countries: boost.countries },
            ...placements,
            // only the countries the customer picked, no audience expansion
            targeting_automation: { advantage_audience: 0 },
          },
          status: 'ACTIVE',
        },
        boost.deadline
      );
      const { id: creativeId } = await this.adsCreate(
        integration,
        `${account}/adcreatives`,
        creative,
        boost.deadline
      );
      const { id: adId } = await this.adsCreate(
        integration,
        `${account}/ads`,
        {
          name,
          adset_id: adSetId,
          creative: { creative_id: creativeId },
          status: 'ACTIVE',
        },
        boost.deadline
      );
      return { campaignId, adSetId, creativeId, adId };
    } catch (err) {
      try {
        await this.stopBoost(integration, {
          adAccountId: boost.adAccountId,
          campaignId,
          adId: '',
        });
      } catch (stop) {
        throw new BoostPartialError(
          `${(err as Error)?.message || 'The boost failed'}. Check campaign "${name}" in Meta Ads Manager and stop it there.`,
          campaignId
        );
      }
      throw err;
    }
  }

  // deletes a campaign, or at least pauses it when it can't be deleted (a
  // turn-on call may have reached Meta even when it failed here)
  async stopBoost(integration: Integration, boost: BoostRef) {
    for (const status of ['DELETED', 'PAUSED'] as const) {
      try {
        await this.changeCampaignStatus(integration, boost, status);
        return status === 'DELETED' ? ('deleted' as const) : ('paused' as const);
      } catch (err) {
        // try the next way to stop it
      }
    }
    console.error('facebook ads: could not stop a boost', boost.campaignId);
    throw new Error('Facebook did not stop the campaign');
  }

  async adsInsights(
    integration: Integration,
    boosts: BoostRef[]
  ): Promise<Record<string, BoostInsights>> {
    const result: Record<string, BoostInsights> = {};
    if (!boosts.length) return result;

    // the ad's status says paused, in review or rejected
    const statuses = await this.adsRequest(integration, '/', {
      ids: boosts.map((boost) => boost.adId).join(','),
      fields: 'effective_status,ad_review_feedback,issues_info',
    });

    const metrics: Record<string, any> = {};
    const accounts = [...new Set(boosts.map((boost) => boost.adAccountId))];
    for (const account of accounts) {
      const campaignIds = boosts
        .filter((boost) => boost.adAccountId === account)
        .map((boost) => boost.campaignId);
      const { data = [] } = await this.adsRequest(
        integration,
        `/${account}/insights`,
        {
          level: 'campaign',
          fields: 'campaign_id,account_currency,spend,impressions,reach,clicks',
          date_preset: 'maximum',
          filtering: [
            { field: 'campaign.id', operator: 'IN', value: campaignIds },
          ],
          limit: '100',
        }
      );
      for (const row of data) {
        metrics[row.campaign_id] = row;
      }
    }

    for (const boost of boosts) {
      const ad = statuses?.[boost.adId] || {};
      const row = metrics[boost.campaignId] || {};
      const feedback = [
        ...Object.values(ad.ad_review_feedback?.global || {}),
        ...(ad.issues_info || []).map(
          (issue: any) => issue.error_message || issue.error_summary
        ),
      ].filter(Boolean);
      result[boost.campaignId] = {
        status: DELIVERY_STATUS[ad.effective_status] || 'with_issues',
        ...(feedback.length ? { reviewFeedback: String(feedback[0]) } : {}),
        // in the minor unit of the account's currency, like the budgets
        spend: Math.round(
          (Number(row.spend) || 0) * minorUnitFactor(row.account_currency)
        ),
        impressions: Number(row.impressions) || 0,
        reach: Number(row.reach) || 0,
        clicks: Number(row.clicks) || 0,
      };
    }
    return result;
  }

  // A campaign edited in Ads Manager could now spend a different amount,
  // run longer or contain additional ad sets. Only resume a verified match.
  async checkBoostBudget(
    integration: Integration,
    boost: BoostRef & { adSetId: string; maxTotal: number; endTime: Date }
  ) {
    const campaign = await this.adsRequest(integration, `/${boost.campaignId}`, {
      fields: 'id,account_id,adsets.limit(2){id,lifetime_budget,end_time}',
    });
    const sets = campaign?.adsets;
    const adSet = sets?.data?.[0];
    if (
      campaign?.id !== boost.campaignId ||
      `act_${campaign.account_id}` !== boost.adAccountId ||
      !Array.isArray(sets?.data) || sets.data.length !== 1 || sets.paging?.next ||
      adSet?.id !== boost.adSetId ||
      Number(adSet.lifetime_budget) !== boost.maxTotal ||
      !(Date.parse(adSet.end_time) <= boost.endTime.getTime()) ||
      !(Date.parse(adSet.end_time) > Date.now())
    ) {
      throw new Error('Could not verify the original ad account, budget and end date. Review this campaign in Meta Ads Manager.');
    }
  }

  async setAdStatus(
    integration: Integration,
    boost: BoostRef,
    active: boolean,
    deadline?: number
  ) {
    await this.changeCampaignStatus(
      integration, boost, active ? 'ACTIVE' : 'PAUSED', deadline
    );
  }

  private async changeCampaignStatus(
    integration: Integration,
    boost: BoostRef,
    status: 'ACTIVE' | 'PAUSED' | 'DELETED',
    deadline?: number
  ) {
    const result = await this.adsRequest(
      integration,
      `/${boost.campaignId}`,
      { status },
      'POST',
      deadline
    );
    if (result?.success !== true) {
      throw new Error('Facebook did not confirm the campaign status. Check Meta Ads Manager.');
    }
  }
}
