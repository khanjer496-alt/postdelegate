import { Integration } from '@prisma/client';

export interface ClientInformation {
  client_id: string;
  client_secret: string;
  instanceUrl: string;
}

// Private service/activity boundary. Credential updates must be persisted by
// that caller and must never be included in workflow results or API responses.
export type ProviderAuthorizationCredentials = {
  accessToken: string;
  refreshToken?: string | null;
  internalId: string;
  rootInternalId?: string | null;
};

export type ProviderAuthorizationGrant = {
  realm: string;
  subject: string;
};

export type ProviderAuthorizationCheck =
  | {
      status: 'valid';
      credentials?: {
        accessToken: string;
        refreshToken?: string;
        expiresIn?: number;
      };
      identity?: { name: string; profile?: string; picture?: string };
      grant?: ProviderAuthorizationGrant;
    }
  | { status: 'revoked' }
  | { status: 'unknown' };

export type ProviderAuthorizationRevocation =
  | { status: 'revoked' }
  | { status: 'unknown' };

// Only the notice is intended for presentation. The realm identifies the
// configured grant family; grouping still requires a verified grant descriptor.
export type ProviderAuthorizationPolicy = {
  deletionNotice: string;
  useRemoteAvatar?: boolean;
  bypassAnalyticsCache?: boolean;
  authorizationRealm: string;
};
export interface IAuthenticator {
  authenticate(
    params: {
      code: string;
      codeVerifier: string;
      refresh?: string;
    },
    clientInformation?: ClientInformation
  ): Promise<AuthTokenDetails | string>;
  refreshToken(refreshToken: string): Promise<AuthTokenDetails>;
  reConnect?(
    id: string,
    requiredId: string,
    accessToken: string
  ): Promise<Omit<AuthTokenDetails, 'refreshToken' | 'expiresIn'>>;
  generateAuthUrl(
    clientInformation?: ClientInformation
  ): Promise<GenerateAuthUrlResponse>;
  analytics?(
    id: string,
    accessToken: string,
    date: number
  ): Promise<AnalyticsData[]>;
  postAnalytics?(
    integrationId: string,
    accessToken: string,
    postId: string,
    fromDate: number,
  ): Promise<AnalyticsData[]>;
  recentPosts?(
    integrationId: string,
    accessToken: string,
    limit: number
  ): Promise<RecentPostStat[]>; // Latest posts of the channel with their stats, newest first. Throws when the platform call fails (an empty array means no posts)
  recentPostsEmptyHint?: string; // Shown when recentPosts returns nothing, e.g. which posts the platform lists
  accountStats?(
    id: string,
    accessToken: string
  ): Promise<AccountStats>; // Current follower / following / post counts for the daily analytics history. Throws when the platform call fails
  postsStats?(
    id: string,
    accessToken: string,
    postIds: string[]
  ): Promise<Record<string, PostStats>>; // Stats of several posts in one call, used by the daily analytics history instead of one postAnalytics call per post. Throws when the platform call fails
  viewsMetric?: ViewsMetric; // Which analytics metric counts views, read by the daily view-gain charts (Analytics > Views), see ViewsMetric
  topViewedPosts?(
    id: string,
    accessToken: string,
    days: number,
    limit: number
  ): Promise<ViewedPost[]>; // The channel's posts with the most views gained in the last `days` days, most first, read live. For networks whose analytics may not be kept in the daily history. Throws when the platform call fails
  resolveReleaseId?(
    accessToken: string,
    releaseId: string,
    integration: Integration,
    settings: any,
    releaseURL: string
  ): Promise<
    | { postId: string; releaseURL: string }
    | { pending: true }
    | { unavailable: true }
    | undefined
  >; // Final id + URL to persist when the stored releaseId is still a publish id, pending when the platform has no final id yet, unavailable when the post will never get one, undefined when nothing to resolve
  releaseUrl?(
    accessToken: string,
    releaseId: string,
    integration: Integration
  ): Promise<string | undefined>; // URL of a post the user connected by hand
  commentPosts?(
    id: string,
    accessToken: string,
    limit: number
  ): Promise<CommentPost[]>; // Latest posts of the channel for the comments view (PD_FF_COMMENTS), newest first. Throws when the platform call fails
  postComments?(
    id: string,
    accessToken: string,
    postId: string
  ): Promise<PostComment[]>; // Comments on one of the channel's posts, with their replies. Throws when the platform call fails
  replyToComment?(
    id: string,
    accessToken: string,
    commentId: string,
    message: string
  ): Promise<{ id: string }>; // Answers a comment as the channel. A reply is not idempotent: a retry after a failure that may have created it checks commentReply first
  commentReply?(
    id: string,
    accessToken: string,
    commentId: string,
    message: string
  ): Promise<{ id: string } | undefined>; // The channel's own reply with this text under the comment, if there is one. Throws when the platform call fails
  hideComment?(
    id: string,
    accessToken: string,
    commentId: string,
    hide: boolean
  ): Promise<void>;
  deleteComment?(
    id: string,
    accessToken: string,
    commentId: string
  ): Promise<void>;
  adAccounts?(
    integration: Integration,
    deadline?: number
  ): Promise<AdAccount[]>; // The ad accounts the connected user can advertise with (PD_FF_ADS). Throws AdsAccessError when the ad permissions were not granted, other errors when the platform call fails
  checkBoostOwner?(
    integration: Integration,
    owner: BoostOwner
  ): Promise<void>; // Throws, with what to link on the platform, when this ads connection can't promote posts of that account
  boostPost?(
    integration: Integration,
    boost: BoostPostParams
  ): Promise<BoostPostResult>; // Creates the boost of a published post with the customer's own ad account, all of it paused: setAdStatus turns it on once the caller saved the ids. Called once per confirmed boost. Leaves nothing behind when a step fails, or throws BoostPartialError when it could not make sure of that
  stopBoost?(
    integration: Integration,
    boost: BoostRef
  ): Promise<'deleted' | 'paused'>; // Deletes a boost's campaign, or pauses it when it can't be deleted; throws when it could do neither
  boostObjectives?(post: BoostablePost): AdObjective[]; // On a channel with an adsNetwork: the objectives one of its published posts can be boosted with, [] when it can't be boosted (a story, a release that is not a post id...). Every objective when not implemented
  adsInsights?(
    integration: Integration,
    boosts: BoostRef[]
  ): Promise<Record<string, BoostInsights>>; // Delivery status and results of boosts, by campaign id. Throws when the platform call fails
  // Check the amount, account, ad set and end time before resuming a paused campaign.
  checkBoostBudget?(
    integration: Integration,
    boost: BoostRef & { adSetId: string; maxTotal: number; endTime: Date }
  ): Promise<void>;
  setAdStatus?(
    integration: Integration,
    boost: BoostRef,
    active: boolean,
    deadline?: number
  ): Promise<void>; // Pauses or resumes a boost, never calling past the deadline (epoch ms) when given
  mentionPosts?(
    id: string,
    accessToken: string,
    limit: number
  ): Promise<PlatformPost[]>; // Public posts of other accounts that mention the channel, newest first (PD_FF_ENGAGEMENT). Throws MissingPermission when the token lacks the grant, PlatformLimit when the platform quota is used up
  searchPublicPosts?(
    id: string,
    accessToken: string,
    search: PlatformSearch,
    limit: number
  ): Promise<PlatformPost[]>; // Public posts that match a keyword or a topic (PD_FF_ENGAGEMENT). Throws MissingPermission / PlatformLimit like mentionPosts
  replyToPost?(
    id: string,
    accessToken: string,
    postId: string,
    message: string
  ): Promise<{ id: string; url?: string }>; // Replies as the channel to a public post from mentionPosts or searchPublicPosts. Throws MissingPermission when the token lacks the grant
  deletePublishedPost?(
    id: string,
    accessToken: string,
    postId: string,
    integration: Integration,
    published: PublishedPost
  ): Promise<string | void>; // Deletes one of the channel's published posts on the platform (postId is the stored releaseId), when the user asked for it while deleting the post here (PD_FF_ENGAGEMENT). Resolves only when the post is gone, with what happened there when it says more than "deleted" (e.g. moved to a Trash); throws MissingPermission / PlatformLimit
  listConversations?(
    id: string,
    accessToken: string,
    limit: number
  ): Promise<MessageConversation[]>; // Latest direct-message threads of the channel for the Messages inbox (PD_FF_MESSAGES), newest first. Throws MessagingFailed when the platform call fails
  conversationMessages?(
    id: string,
    accessToken: string,
    conversationId: string
  ): Promise<ConversationThread>; // The other person and the latest messages of one thread, oldest first. Throws MessagingFailed
  sendConversationMessage?(
    id: string,
    accessToken: string,
    recipientId: string,
    message: string
  ): Promise<{ id: string }>; // Sends a text message as the channel. Not idempotent and never retried. Throws MessagingFailed
  messagingPermissionGranted?(
    id: string,
    accessToken: string
  ): Promise<boolean | undefined>; // Whether the token holds the messaging permission, undefined when the platform can't tell. Never throws
  messageTemplates?(
    id: string,
    accessToken: string
  ): Promise<MessageTemplate[]>; // The channel's message templates with their review status (PD_FF_MESSAGES). Throws MessagingFailed
  createMessageTemplate?(
    id: string,
    accessToken: string,
    template: NewMessageTemplate
  ): Promise<MessageTemplate>; // Submits a text-only template for the platform's review. Throws MessagingFailed
  sendMessageTemplate?(
    id: string,
    accessToken: string,
    recipientId: string,
    template: { name: string; language: string }
  ): Promise<{ id: string; conversationId?: string }>; // Sends an approved template (conversationId: the platform's id of the person, when it differs from recipientId) to one person, also outside the reply window. Not idempotent and never retried. Throws MessagingFailed
  changeNickname?(
    id: string,
    accessToken: string,
    name: string
  ): Promise<{ name: string }>;
  changeProfilePicture?(
    id: string,
    accessToken: string,
    url: string
  ): Promise<{ url: string }>;
  missing?(
    id: string,
    accessToken: string
  ): Promise<{ id: string; url: string }[]>;
}

// Boosting a published post with the customer's own ad account (PD_FF_ADS).
// Amounts are in the minor unit of the ad account's currency (cents for USD,
// whole yen for JPY); the platform bills the ad account directly.
export const AD_OBJECTIVES = ['engagement', 'traffic', 'awareness'] as const;
export type AdObjective = (typeof AD_OBJECTIVES)[number];
// Ads about these topics are restricted by law and platform policy, the
// customer has to declare them
export const SPECIAL_AD_CATEGORIES = [
  'housing',
  'employment',
  'financial',
  'politics',
] as const;
export type SpecialAdCategory = (typeof SPECIAL_AD_CATEGORIES)[number];

export interface AdAccount {
  id: string;
  name: string;
  currency: string;
  // the platform's smallest daily budget for this account, minor units
  minDailyBudget: number;
  // false when the platform would not deliver ads (disabled, unsettled...)
  active: boolean;
  // who the account, and so the bill, belongs to (a business or a person)
  owner: string;
  // the account's defaults for who an ad benefits and who pays for it
  // (EU Digital Services Act), when set
  beneficiary?: string;
  payor?: string;
}

// a published post, as boostObjectives() reads it
export interface BoostablePost {
  releaseId: string;
  content: string;
  // the post's provider settings (post_type, url...)
  settings: any;
}

// The account whose post is promoted: its channel's adsNetwork and internalId
export interface BoostOwner {
  network: string;
  ownerId: string;
}

export interface BoostPostParams extends BoostOwner {
  // our id of the boost, so the platform objects can be traced back to it
  reference: string;
  adAccountId: string;
  // the platform's id of the published post (Post.releaseId)
  postId: string;
  objective: AdObjective;
  // a lifetime budget: the platform never spends more than this in total
  totalBudget: number;
  startTime: Date;
  endTime: Date;
  countries: string[];
  specialAdCategories: SpecialAdCategory[];
  // who the ad benefits and who pays for it; required for EU countries
  beneficiary?: string;
  payor?: string;
  // epoch ms: no platform call of the boost runs past it
  deadline: number;
  // called once the campaign exists, before anything else is created: the
  // caller saves its id so nothing can spend unseen. A throw stops the boost.
  onCampaign?: (campaignId: string) => Promise<void>;
}

export interface BoostPostResult {
  campaignId: string;
  adSetId: string;
  creativeId: string;
  adId: string;
}

export interface BoostRef {
  adAccountId: string;
  campaignId: string;
  // '' when the ad was never created
  adId: string;
}

export type BoostDeliveryStatus =
  | 'active'
  | 'paused'
  | 'in_review'
  | 'rejected'
  | 'with_issues'
  | 'pending_billing'
  | 'archived';

export interface BoostInsights {
  status: BoostDeliveryStatus;
  // why the platform rejected the ad or what holds it, when it says
  reviewFeedback?: string;
  // in the minor unit of the account currency, like the budgets
  spend: number;
  impressions: number;
  reach: number;
  clicks: number;
}

// adAccounts() when the connected user did not grant the ad permissions: the
// channel has to be reconnected, publishing is not affected
export class AdsAccessError extends Error {}

// boostPost() when a step failed and the campaign it made may still exist
// (cleaning it up failed too): the customer has to check it on the platform
export class BoostPartialError extends Error {
  constructor(message: string, public campaignId: string) {
    super(message);
  }
}

// A post of the channel in the comments view (PD_FF_COMMENTS)
export interface CommentPost {
  id: string;
  caption: string;
  permalink?: string;
  thumbnail?: string;
  createdAt: string;
  comments: number;
}

// A comment read back from the platform. `own` is a comment the channel
// itself wrote (its replies), which auto-replies never answer.
export interface PostComment {
  id: string;
  text: string;
  username: string;
  createdAt: string;
  hidden: boolean;
  own: boolean;
  replies: PostComment[];
}

// A published row of the post being deleted on its network (PD_FF_ENGAGEMENT)
export interface PublishedPost {
  releaseId: string;
  publishedMediaCount?: number | null; // count at publication, before any local metadata edits
  releaseURL?: string | null;
  image?: string | null; // the stored media JSON
  settings?: string | null; // the stored settings JSON
  publishDate?: Date;
}

// A public post read from the platform for the mentions and search views
// (PD_FF_ENGAGEMENT), usually written by another account
export interface PlatformPost {
  id: string;
  text: string;
  username: string;
  createdAt: string;
  permalink?: string;
  mediaType?: string;
}

export interface PlatformSearch {
  query: string;
  // newest first instead of the platform's most popular first
  recent: boolean;
  // the query is a topic (tag) instead of a keyword
  topic: boolean;
}

// The person on the other side of a direct-message thread (PD_FF_MESSAGES)
export interface MessageParticipant {
  id: string; // the id the platform sends replies to
  name: string;
  username?: string;
}

// A direct-message thread of the channel in the Messages inbox
export interface MessageConversation {
  id: string;
  participant: MessageParticipant;
  snippet: string; // the newest message, empty when it had no text
  updatedAt: string; // ISO 8601
}

// One message of a thread. `own` is a message the channel itself sent.
// `text` is empty for an attachment, a sticker or a shared post.
export interface ConversationMessage {
  id: string;
  text: string;
  createdAt: string; // ISO 8601
  own: boolean;
  // own messages of stored inboxes: sent, delivered, read or failed, and why
  status?: string;
  error?: string;
}

// A message template of the channel (WhatsApp), with the platform's review
// status: APPROVED, PENDING, REJECTED, PAUSED, DISABLED…
export interface MessageTemplate {
  id: string;
  name: string;
  language: string;
  category: string;
  status: string;
  body: string;
  // how many {{n}} variables the body has; only templates without any can be
  // sent from the inbox
  variables: number;
  rejectedReason?: string;
}

export interface NewMessageTemplate {
  name: string;
  language: string;
  category: 'UTILITY' | 'MARKETING';
  body: string;
}

// What a messaging webhook delivered (messagesByWebhook providers): a message
// someone sent to the channel, or the delivery status of one the channel sent.
// channelId is the channel's internalId. `error` is a provider-authored
// sentence, never the platform's response.
export type MessagingWebhookEvent =
  | {
      type: 'message';
      channelId: string;
      // the platform account the channel belongs to (its rootInternalId)
      accountId?: string;
      conversationId: string;
      participantName: string;
      message: { id: string; text: string; createdAt: string };
    }
  | {
      type: 'status';
      channelId: string;
      accountId?: string;
      messageId: string;
      status: string;
      error?: string;
      // the other person and when the status happened, so a status that
      // arrives before the sent message was stored can still be kept
      conversationId?: string;
      sentAt?: string;
    };

export interface ConversationThread {
  participant: MessageParticipant;
  messages: ConversationMessage[]; // oldest first
}

export interface AnalyticsData {
  label: string;
  data: Array<{ total: string; date: string }>;
  // Omit when there is no measured comparison with the preceding period.
  percentageChange?: number;
  average?: boolean;
  unit?: 'seconds' | 'percent';
  // Averages across the period must account for unequal daily traffic.
  rangeAverage?: number;
  // Totals as of one date, independent of the selected reporting period.
  snapshot?: { date: string; posts?: number };
}

// A post read back from the platform for the channel analytics view. Counts
// the platform does not report are left out rather than set to 0.
export interface RecentPostStat {
  id: string;
  title: string;
  thumbnailUrl?: string;
  url?: string;
  publishedAt: string; // ISO 8601, empty when the platform does not say
  views?: number;
  likes?: number;
  comments?: number;
  shares?: number;
}


// Normalised counts read by the daily analytics history. Counts the platform
// does not report are left out rather than set to 0.
export interface AccountStats {
  followers?: number;
  following?: number;
  posts?: number;
}

export interface PostStats {
  views?: number;
  likes?: number;
  comments?: number;
  shares?: number;
  clicks?: number;
}

// Which analytics metric counts views, read by the daily view-gain charts
// (Analytics > Views). A provider without it shows as a network that does not
// share view counts.
export interface ViewsMetric {
  // label of the analytics() metric whose points are the channel's views per
  // day. Only for networks whose analytics() returns a daily series of views,
  // not a running total
  channel?: string;
  // days to move the dates of that series by, -1 where each point is dated
  // the end of its day (the start of the next one)
  channelDateOffset?: number;
  // labels of the postAnalytics() metrics that hold a post's lifetime views,
  // the first one reported wins. The daily analytics history keeps that count
  // and the daily gains are computed from it
  post?: string[];
}

// A post with the views it gained over a range, read live from the platform
export interface ViewedPost {
  id: string;
  views: number;
  title?: string;
  url?: string;
  publishedAt?: string; // ISO 8601
}

export type GenerateAuthUrlResponse = {
  url: string;
  codeVerifier: string;
  state: string;
};

export type AuthTokenDetails = {
  // In-process setup that can change the external account. Run only after
  // ownership and plan checks. Keep any one-time inputs out of stored data.
  beforeConnect?: () => Promise<string | undefined>;
  scopeWarnings?: string[];
  id: string;
  name: string;
  error?: string;
  accessToken: string; // The obtained access token
  refreshToken?: string; // The refresh token, if applicable
  expiresIn?: number; // The duration in seconds for which the access token is valid
  picture?: string;
  username: string;
  additionalSettings?: {
    title: string;
    description: string;
    type: 'checkbox' | 'text' | 'textarea';
    value: any;
    regex?: string;
  }[];
  // the platform account the channel belongs to (stored as rootInternalId),
  // when it is not the channel's own id
  rootInternalId?: string;
};

export interface ISocialMediaIntegration {
  post(
    id: string,
    accessToken: string,
    postDetails: PostDetails[],
    integration: Integration
  ): Promise<PostResponse[]>; // Schedules a new post

  postPending?(
    id: string,
    accessToken: string,
    postDetails: PostDetails[],
    integration: Integration
  ): Promise<PostResponse[]>; // Like `post`, but may return a `pending` response the workflow resolves via checkPostStatus / finalizePost

  comment?(
    id: string,
    postId: string,
    lastCommentId: string | undefined,
    accessToken: string,
    postDetails: PostDetails[],
    integration: Integration
  ): Promise<PostResponse[]>; // Schedules a new post
}

export type InboxDeliveryReceipt = {
  provider: 'tiktok' | 'tiktok-business';
  publishId: string;
};

export type PostResponse = {
  id: string; // The db internal id of the post
  postId: string; // The ID of the scheduled post returned by the platform
  releaseURL: string; // The URL of the post on the platform
  status: string; // Status of the operation or initial post status, 'pending' means the workflow must poll checkPostStatus
  warning?: string; // Confirmed publication with an ancillary follow-up warning
  pendingData?: any; // Opaque provider state used by checkPostStatus / finalizePost, never inspected by generic code
  inboxDelivery?: InboxDeliveryReceipt; // Verified handoff to a creator inbox before a public post exists
};

// Returned by checkPostStatus / finalizePost:
// 'pending' - the platform is still processing, poll again later
// 'ready' - processing is done, the workflow must call finalizePost to run the remaining mutations
// 'completed' - the provider confirmed publication or delivery to a creator inbox
//
// Contract: once finalizePost's mutations have actually gone through on the
// platform, checkPostStatus must return 'completed' - never 'ready' again -
// otherwise a finalizePost retry after an unknown-outcome failure would re-run
// the mutations and duplicate the post. The only exception: when finalizePost's
// mutation is idempotent (like setting a thumbnail), returning 'ready' again is
// allowed, since re-running it cannot duplicate anything.
export type PendingCheckResponse =
  | { status: 'pending'; pendingData: any }
  | { status: 'ready'; pendingData: any }
  | { status: 'completed'; postId: string; releaseURL: string; inboxDelivery?: InboxDeliveryReceipt };

export type PostDetails<T = any> = {
  // Server-owned identity for adapters that explicitly support safe reconciliation.
  clientReference?: { attemptId: string };
  id: string;
  message: string;
  settings: T;
  media?: MediaContent[];
  poll?: PollDetails;
};

export type PollDetails = {
  options: string[]; // Array of poll options
  duration: number; // Duration in hours for which the poll will be active
};

export type MediaContent = {
  type: 'image' | 'video'; // Type of the media content
  path: string;
  alt?: string;
  thumbnail?: string;
  thumbnailTimestamp?: number;
};

export type FetchPageInformationResult = {
  id: string;
  name: string;
  access_token: string;
  picture: string;
  username: string;
};

export interface SocialProvider
  extends IAuthenticator,
    ISocialMediaIntegration {
  /** Read-only terminal reconciliation; UNPUBLISHED proves this attempt was never accepted/published and no in-flight request can later land. A current 404 is insufficient. */
  reconcileMcpAttempt?(integration: Integration, attempt: { attemptId: string; payloadHash: string; segmentId: string }): Promise<
    { terminal: true; outcome: 'UNPUBLISHED' } |
    { terminal: true; outcome: 'PUBLISHED'; receipt: PostResponse } |
    { terminal: false; outcome: 'UNKNOWN' }
  >;
  identifier: string;
  observesPublicationProgress?: boolean;
  authorizationPolicy?: ProviderAuthorizationPolicy;
  checkAuthorization?(
    credentials: ProviderAuthorizationCredentials
  ): Promise<ProviderAuthorizationCheck>;
  // Revokes the grant at the platform. With authorizationPolicy it is part of
  // the managed deletion lifecycle; without one it runs best effort when the
  // channel is deleted, and the stored tokens are deleted with the channel.
  revokeAuthorization?(
    credentials: ProviderAuthorizationCredentials
  ): Promise<ProviderAuthorizationRevocation>;
  // Idempotently restore an account-wide subscription using a live
  // channel's credentials after connect or a concurrent revocation.
  ensureGrantSubscription?(
    credentials: ProviderAuthorizationCredentials
  ): Promise<boolean>;
  // Providers with the same group (one Google project) share an account's
  // grant: revoking it for one channel ends it for every channel of that
  // account (same rootInternalId) in the group. The deleted channel's tokens
  // still go with it, but the grant is kept while another live channel of the
  // group uses the account. Undefined when it cannot be configured.
  authorizationGrantGroup?: string;
  getAuthorizationGrant?(
    credentials: ProviderAuthorizationCredentials
  ): Promise<ProviderAuthorizationGrant | undefined>;
  refreshWait?: boolean;
  // how many posts per channel the daily analytics history may read (ids sent
  // to postsStats, or postAnalytics calls), 25 when not set
  analyticsHistoryPostLimit?: number;
  // false: the daily analytics history never reads this channel in the
  // background, for providers where the customer pays the platform per read
  // (their own developer app). Opened analytics still load on demand.
  analyticsHistory?: boolean;
  convertToJPEG?: boolean;
  stripLinks?: () => boolean;
  refreshCron?: boolean;
  refreshErrorMessage?(err: any): string | undefined;
  // the calendar label of a published post when these settings did not make it
  // public, e.g. media sent to an inbox to finish in the app
  publishedLabel?(settings: any): string | undefined;
  // The exact documented refusal code, plus optional provider-authored help.
  // The implementation must never return diagnostic payloads or customer data.
  postFailureReason?(response: unknown): {
    reason: string;
    message?: string;
  } | undefined;
  // the label of the link to such a post, e.g. in the digest email
  publishedLinkLabel?(settings: any): string | undefined;
  // Whether the release URL stored for one published post is a permalink any
  // anonymous visitor can open, so the shared preview page may link to it.
  // Opt-in, and answered per post: a release URL is just as often an inbox the
  // creator alone can see, a self-hosted admin page, a workspace-internal
  // link or a profile fallback written when the platform gave us no post id.
  // A provider that does not implement this stays private, which is why the
  // generic code never reads releaseURL for a public page on its own. Decide
  // it from the stored URL and the post's settings only - this runs on an
  // unauthenticated request, so it must do no network call and no token work.
  isPublicReleaseURL?(releaseURL: string, settings: any): boolean;
  // A post saved anywhere but the signed-in composer (public API, CLI, MCP,
  // the agent, CSV import, bulk and auto post): the settings it is stored
  // with instead, or why only the composer can make it - for rules a network
  // ties to the composer, like TikTok's consent before a Direct Post.
  settingsOutsideComposer?(settings: any): { settings: any } | { error: string };
  // A sentence the composer shows while this channel is picked, before the
  // post is scheduled: a limit on what this app may do on the network right
  // now (like a pending API review), so it is said up front instead of in a
  // failed post. Read on every channel list, so no network call.
  composerNotice?(): string | undefined;
  // auto post (RSS feeds) never creates posts for this network
  autoPostUnsupported?: boolean;
  // what lifts the plan's monthly cap on this network
  // (provider_posts_per_month), the end of the message shown at the cap
  planLimitHint?: string;
  // why a repeating or evergreen post can't go to this network while a plan
  // caps it a month, and what lifts that
  planRepeatHint?: string;
  // Platform rules on how often one connected account may publish: at most
  // perDay posts in any 24 hours, at least minSpacingMinutes apart. Checked
  // when a post is saved and again before it publishes
  postingLimits?: { perDay: number; minSpacingMinutes: number };
  dto?: any;
  maxLength: (additionalSettings?: any, settings?: any) => number;
  checkValidity(
    posts: Array<{ path: string; thumbnail?: string; alt?: string }[]>,
    settings: any,
    additionalSettings: any[],
    // each entry's text as the provider receives it when it publishes, in
    // the same order as `posts`
    texts?: string[]
  ): Promise<string | true>;
  checkPostStatus(
    accessToken: string,
    pendingData: any,
    integration: Integration
  ): Promise<PendingCheckResponse>;
  migrationMatch(
    auth: Pick<AuthTokenDetails, 'id' | 'username'>,
    integration: Integration
  ): boolean;
  finalizePost(
    accessToken: string,
    pendingData: any,
    integration: Integration
  ): Promise<PendingCheckResponse>;
  isWeb3?: boolean;
  isChromeExtension?: boolean;
  extensionCookies?: { name: string; domain: string }[];
  editor: 'none' | 'normal' | 'markdown' | 'html';
  inlineImages?: (settings?: any) => boolean;
  customFields?: () => Promise<
    {
      key: string;
      label: string;
      defaultValue?: string;
      validation: string;
      type: 'text' | 'password';
      hint?: string;
    }[]
  >;
  name: string;
  toolTip?: string;
  oneTimeToken?: boolean;
  isBetweenSteps: boolean;
  scopes: string[];
  analyticsAvailable?: boolean;
  plugsAvailable?: boolean;
  commentsAvailable?: boolean; // false when the permission the comments view needs is not requested (PD_FF_COMMENTS)
  adsAvailable?: boolean; // true only when the ad permissions boosting needs are requested (PD_FF_ADS)
  adsNetwork?: string; // The ad network that can promote this channel's published posts (PD_FF_ADS), matched against boostsNetworks
  boostsNetworks?: Record<string, AdObjective[]>; // On an ads connection: the networks whose posts it can promote, with the objectives each allows
  mentionsAvailable?: boolean; // false when the permission mentionPosts needs is not requested (PD_FF_ENGAGEMENT)
  searchAvailable?: boolean; // false when the permission searchPublicPosts needs is not requested (PD_FF_ENGAGEMENT)
  replyToPostAvailable?: boolean; // false when the permission replyToPost needs is not requested (PD_FF_ENGAGEMENT)
  deletePublishedAvailable?: boolean; // false when the permission deletePublishedPost needs is not requested (PD_FF_ENGAGEMENT)
  deleteOnPlatformNotice?: string; // shown under "Also delete it on {network}", e.g. an API cost the customer pays
  deleteOnPlatformLabel?: string; // the checkbox, when the network does something else than delete (e.g. "Also unpublish it on dev.to")
  deleteOnPlatformHint?: string; // what that does, in place of the generic "Removes the post from ..." hint
  deleteOnPlatformVerb?: string; // what deletePublishedPost does, in the past tense, when not "deleted" (e.g. "unpublished"), for the result and partial messages
  deleteRepliesWithPost?: boolean; // the network deletes the thread replies/comments under a post with it, so deletePublishedPost gets only the root
  deletePublishedRefusal?: (published: PublishedPost) => string | undefined; // why this published row can't be deleted there (checked for every row before anything is deleted, then a 409)
  searchLimitHint?: string; // The platform's search quota, shown next to the search box
  messagesAvailable?: boolean; // true only when the permission the Messages inbox needs is requested (PD_FF_MESSAGES)
  messageReplyWindowHours?: number; // replies are only allowed this long after the other person's last message, none when not set
  messageMaxBytes?: number; // the longest text message the platform takes, in UTF-8 bytes
  messageMaxChars?: number; // the longest text message the platform takes, in characters
  // shown when the platform refuses messages for a permission the account
  // itself controls (e.g. Instagram's "Allow access to messages")
  messagingAccessHint?: string;
  // A channel used only by the Messages inbox: never offered to the composer,
  // and every post to it is refused
  messagingOnly?: boolean;
  // Inbound messages arrive by webhook and are stored (DirectMessage); the
  // inbox reads them from the database instead of listConversations /
  // conversationMessages. The webhook is verified and parsed by the provider
  messagesByWebhook?: boolean;
  // the platform routes its webhook by account, so the account can be live
  // in one workspace only: connecting it in a second one is refused
  exclusiveChannel?: boolean;
  messagesWebhookChallenge?(
    query: Record<string, string | undefined>
  ): string | undefined; // the challenge to echo when the platform verifies the webhook URL, undefined to refuse
  messagesWebhookValid?(
    rawBody: Buffer | undefined,
    headers: Record<string, string | string[] | undefined>
  ): boolean; // whether a webhook delivery is signed by the platform
  parseMessagesWebhook?(body: any): MessagingWebhookEvent[];
  // shown with the channel in the Messages inbox, e.g. who bills its messages
  messagingNotice?: { text: string; url?: string; urlLabel?: string };
  // shown before a template is sent, e.g. that the platform charges for it
  templateNotice?: string;
  // false hides the provider from everyone and stops its webhook: its
  // feature flag is off
  featureEnabled?(): boolean;
  externalUrl?: (
    url: string
  ) => Promise<{ client_id: string; client_secret: string }>;
  // The customer brings their own OAuth app: the connect form POSTs the
  // customFields values, this turns them into the app the OAuth flow uses
  // (or an error message), and the callback hands it to authenticate.
  ownAppCredentials?: (
    fields: Record<string, string>
  ) => ClientInformation | string;
  mention?: (
    token: string,
    data: { query: string },
    id: string,
    integration: Integration
  ) => Promise<
    | { id: string; label: string; image: string; doNotCache?: boolean }[]
    | { none: true }
  >;
  mentionFormat?(idOrHandle: string, name: string): string;
  fetchPageInformation?(
    accessToken: string,
    data: any
  ): Promise<FetchPageInformationResult>;
}
