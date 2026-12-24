import { countLength } from '@gitroom/helpers/utils/count.length';
import { Injectable } from '@nestjs/common';
import {
  Activity,
  ActivityMethod,
  TemporalService,
} from 'nestjs-temporal-core';
import { PostsService } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.service';
import {
  NotificationService,
  NotificationType,
} from '@gitroom/nestjs-libraries/database/prisma/notifications/notification.service';
import { Integration, Post, State } from '@prisma/client';
import { applyEvergreen } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.evergreen.schedule';
import { stripHtmlValidation } from '@gitroom/helpers/utils/strip.html.validation';
import { removeMarkdown } from '@gitroom/helpers/utils/remove.markdown';
import { IntegrationManager } from '@gitroom/nestjs-libraries/integrations/integration.manager';
import { withPublicationSchedule } from '@gitroom/nestjs-libraries/integrations/publication.progress';
import { AuthTokenDetails } from '@gitroom/nestjs-libraries/integrations/social/social.integrations.interface';
import { RefreshIntegrationService } from '@gitroom/nestjs-libraries/integrations/refresh.integration.service';
import { timer } from '@gitroom/helpers/utils/timer';
import { IntegrationService } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.service';
import { WebhooksService } from '@gitroom/nestjs-libraries/database/prisma/webhooks/webhooks.service';
import { ssrfSafeFetch } from '@gitroom/nestjs-libraries/dtos/webhooks/ssrf.safe.dispatcher';
import { TypedSearchAttributes } from '@temporalio/common';
import {
  organizationId,
  postId as postIdSearchParam,
} from '@gitroom/nestjs-libraries/temporal/temporal.search.attribute';
import { SubscriptionService } from '@gitroom/nestjs-libraries/database/prisma/subscriptions/subscription.service';
import { isChannelReady } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.state';
import {
  setHeartbeatDetails,
  withHeartbeat,
} from '@gitroom/nestjs-libraries/temporal/temporal.heartbeat';
import {
  BadBody,
  Disconnect,
  PublishedWithError,
  RefreshToken,
  platformReason,
  providerCause,
} from '@gitroom/nestjs-libraries/integrations/social.abstract';

// Drops fields the workflow and downstream activities never read — biggest wins are `error` (grows per retry) and `childrenPost` (Prisma side-loads it on every recursive row).
function slimPost(post: any) {
  if (!post) return post;
  const {
    error,
    childrenPost,
    tags,
    description,
    title,
    submittedForOrderId,
    submittedForOrganizationId,
    submittedForOrder,
    submittedForOrganization,
    lastMessageId,
    parentPostId,
    approvedSubmitForOrder,
    deletedAt,
    createdAt,
    updatedAt,
    payoutProblems,
    comments,
    errors,
    ...rest
  } = post;
  return rest;
}

// A genuinely missed occurrence (dead workflow) is only recovered by the
// missing-posts sweep, which runs every hour - so anything later than the
// sweep period plus retry margin is a stale anchor, not a missed publish.
const REANCHOR_GRACE_MS = 2 * 60 * 60 * 1000;

// A repeat post keeps its original anchor publishDate forever (updatePost only
// flips the state, the calendar expands occurrences virtually). If the workflow
// gets that raw past date, any (re)start - an accidental edit resetting the
// state to QUEUE, or a missing-posts sweep poke - sleeps 0 and publishes
// instantly, machine-gunning the channel. Roll the returned date forward to the
// next occurrence on the anchor grid instead, so fresh starts wait for the next
// real occurrence. Only for the initial QUEUE run: repeat chain children
// (postNow) run against a PUBLISHED post and must keep publishing immediately.
// Occurrences missed within the grace window still catch up and post.
function reanchorInterval(post: any) {
  if (!post?.intervalInDays || post.state !== State.QUEUE) {
    return post;
  }

  const interval = post.intervalInDays * 24 * 60 * 60 * 1000;
  const late = Date.now() - new Date(post.publishDate).getTime();
  if (late <= REANCHOR_GRACE_MS) {
    return post;
  }

  const next =
    new Date(post.publishDate).getTime() +
    Math.ceil(late / interval) * interval;

  return { ...post, publishDate: new Date(next) };
}

@Injectable()
@Activity()
export class PostActivity {
  constructor(
    private _postService: PostsService,
    private _notificationService: NotificationService,
    private _integrationManager: IntegrationManager,
    private _integrationService: IntegrationService,
    private _refreshIntegrationService: RefreshIntegrationService,
    private _webhookService: WebhooksService,
    private _temporalService: TemporalService,
    private _subscriptionService: SubscriptionService
  ) {}

  @ActivityMethod()
  async mcpFailSegment(orgId: string, rootId: string, segmentId: string, generation: number, revisionHash: string, err?: any) {
    await this._postService.failMcpSegment(orgId, rootId, segmentId, generation, revisionHash, err);
  }

  @ActivityMethod()
  async mcpThreadPlan(orgId: string, rootId: string, generation: number, revisionHash: string) {
    return this._postService.mcpPlan(orgId, rootId, generation, revisionHash);
  }

  @ActivityMethod()
  async mcpPublishSegment(orgId: string, rootId: string, segmentId: string, generation: number, revisionHash: string, parent?: string, previous?: string) {
    return this._postService.runMcpSegment(orgId, rootId, segmentId, generation, revisionHash, async (integration, post, predecessors, attemptId) => {
      parent = predecessors.parent; previous = predecessors.previous;
      try {
        if (segmentId === rootId) return await this.postSocialInternal(integration, [post], false, { attemptId });
        if (!parent) throw new Error('A confirmed predecessor receipt is required.');
        return await this.postCommentInternal(parent, previous === parent ? undefined : previous, integration, [post], { attemptId });
      } catch (err) {
        if (!(err instanceof RefreshToken)) throw err;
        // The network refused the token. The post is not sent again, the
        // network may already have it: the channel gets a new token for its
        // next post, or asks for a reconnect
        const refresh = await this.refreshTokenWithCause(integration, err.message).catch(() => false);
        if (!refresh) throw err;
        // not what the network said, which asks to connect again right away.
        // It may still be working on the post, so first a look a bit later
        throw new BadBody(
          integration.providerIdentifier,
          '{}',
          '{}',
          'The network refused the access of this channel, which is renewed now. Wait a few minutes, then check the network: if the post is not there, create it again. If that is refused too, reconnect the channel.'
        );
      }
    });
  }

  private async activeIntegration(
    integration: Integration,
    posts?: Post[],
    requireReady = true,
    capturePosts?: (active: Post[]) => void
  ) {
    const current = await this._integrationService.getIntegrationById(
      integration.organizationId,
      integration.id
    );
    if (!current || current.deletedAt || (requireReady && !isChannelReady(current))) {
      throw new BadBody(
        'channel-unavailable', '{}', '{}',
        'This channel or post is no longer available.'
      );
    }
    if (posts) {
      const active = await Promise.all(posts.map((post) =>
        this._postService.getPostById(post.id, integration.organizationId)
      ));
      if (active.some((post) =>
        !post || post.deletedAt || post.integration?.deletedAt ||
        post.integrationId !== current.id ||
        (requireReady && (post.state === State.DRAFT || post.state === State.ERROR))
      )) {
        throw new BadBody(
          'post-unavailable', '{}', '{}',
          'This channel or post is no longer available.'
        );
      }
      if (capturePosts) {
        capturePosts(active.filter((post): post is NonNullable<typeof post> => !!post));
      }
    }
    return current;
  }

  @ActivityMethod()
  async getIntegrationById(orgId: string, id: string) {
    return this._integrationService.getIntegrationById(orgId, id);
  }

  @ActivityMethod()
  async searchForMissingThreeHoursPosts() {
    const list = await this._postService.searchForMissingThreeHoursPosts();
    for (const post of list) {
      // one tracked MCP post that cannot be recovered must not stop the sweep
      // for the posts after it. It is never handed to the legacy workflow.
      try {
        if (await this._postService.recoverMissingMcpJob(post.organizationId, post.id)) continue;
      } catch (err) {
        console.error(`Missing post sweep could not recover MCP post ${post.id}: ${(err as Error)?.message}`);
        continue;
      }
      await this._temporalService.client
        .getRawClient()
        .workflow.signalWithStart('postWorkflowV113', {
          workflowId: `post_${post.id}`,
          taskQueue: 'main',
          signal: 'poke',
          workflowIdConflictPolicy: 'USE_EXISTING',
          signalArgs: [],
          args: [
            {
              taskQueue: post.integration.providerIdentifier
                .split('-')[0]
                .toLowerCase(),
              postId: post.id,
              organizationId: post.organizationId,
            },
          ],
          typedSearchAttributes: new TypedSearchAttributes([
            {
              key: postIdSearchParam,
              value: post.id,
            },
            {
              key: organizationId,
              value: post.organizationId,
            },
          ]),
        });
    }
  }

  @ActivityMethod()
  async updatePost(id: string, postId: string, releaseURL: string) {
    await this._postService.updatePost(id, postId, releaseURL);
  }

  @ActivityMethod()
  async getPost(orgId: string, postId: string) {
    if (process.env.STRIPE_SECRET_KEY) {
      const subscription = await this._subscriptionService.getSubscription(
        orgId
      );
      if (!subscription) {
        return false;
      }
    }
    const post = await this._postService.getPostById(postId, orgId);
    if (!post || post.deletedAt || post.integration?.deletedAt) {
      return false;
    }

    return reanchorInterval(post);
  }

  @ActivityMethod()
  async getPostsList(orgId: string, postId: string) {
    if (process.env.STRIPE_SECRET_KEY) {
      const subscription = await this._subscriptionService.getSubscription(
        orgId
      );
      if (!subscription) {
        return [];
      }
    }

    const getPosts = await this._postService.getPostsRecursively(
      postId,
      true,
      orgId
    );
    if (!getPosts || getPosts.length === 0 || getPosts[0].parentPostId) {
      return [];
    }

    // only the root drives the pre-publish sleep and the repeat schedule,
    // the rest are comments. An evergreen post rotates its text and drops the
    // interval on its last share, so the workflow stops re-sharing it
    const [root, ...comments] = getPosts.map(slimPost);
    return [
      applyEvergreen(reanchorInterval(root), Date.now(), root.publishDate),
      ...comments,
    ];
  }

  @ActivityMethod()
  async isCommentable(integration: Integration) {
    const getIntegration = this._integrationManager.getSocialIntegration(
      integration.providerIdentifier
    );

    return !!getIntegration.comment;
  }

  @ActivityMethod()
  async postComment(
    postId: string,
    lastPostId: string | undefined,
    integration: Integration,
    posts: Post[]
  ) {
    return this.postCommentInternal(postId, lastPostId, integration, posts, false);
  }

  private async postCommentInternal(postId: string, lastPostId: string | undefined, integration: Integration, posts: Post[], verifyFinal: boolean | { attemptId: string }) {
    // kept only for in-flight postWorkflowV108 runs, which set a
    // heartbeatTimeout on this activity - removing the sender would kill
    // them. Under V109+ (no heartbeatTimeout) this is a no-op and can be
    // dropped once all V108 executions have drained
    return withHeartbeat(async () => {
      integration = await this.activeIntegration(integration, posts);
      return this.handleDisconnect(integration, async () => {
        const getIntegration = this._integrationManager.getSocialIntegration(
          integration.providerIdentifier
        );

        const newPosts = await this._postService.updateTags(
          integration.organizationId,
          posts
        );

        const mappedPosts = await Promise.all(
          (newPosts || []).map(async (p) => ({
            id: p.id,
            message: stripHtmlValidation(
              getIntegration.editor,
              p.content,
              true,
              false,
              !/<\/?[a-z][\s\S]*>/i.test(p.content),
              getIntegration.mentionFormat
            ),
            settings: JSON.parse(p.settings || '{}'),
            media: await this._postService.updateMedia(
              p.id,
              p.organizationId,
              JSON.parse(p.image || '[]'),
              getIntegration?.convertToJPEG || false,
              !verifyFinal
            ),
          }))
        );
        if (verifyFinal) {
          await this.assertMcpFinalPayload(integration, mappedPosts);
          if (typeof verifyFinal === 'object') {
            mappedPosts.forEach(p => Object.assign(p, { clientReference: { attemptId: verifyFinal.attemptId } }));
            await this._postService.bindMcpProviderPayload(integration.organizationId, verifyFinal.attemptId, mappedPosts);
          }
        }
        integration = await this.activeIntegration(integration, posts);
        const result = await getIntegration.comment(
          integration.internalId,
          postId,
          lastPostId,
          integration.token,
          mappedPosts,
          integration
        );
        await this.recordPublished(integration, posts);
        await this.activeIntegration(integration, posts, false);
        return result;
      }, !!verifyFinal);
    });
  }

  // What the plan's monthly cap on the network counts. The post is already
  // out: best-effort, failing the activity here would publish it again
  private async recordPublished(integration: Integration, posts: Post[]) {
    try {
      await this._postService.recordProviderPublish(
        integration.organizationId,
        integration.providerIdentifier,
        posts.map((post) => post.id)
      );
    } catch (err) {
      /**empty**/
    }
  }

  @ActivityMethod()
  async postSocial(integration: Integration, posts: Post[]) {
    return this.postSocialInternal(integration, posts, false);
  }

  // Used by postWorkflowV106 and up: providers that implement `postPending`
  // return a `pending` response the workflow resolves via checkPostStatus /
  // finalizePost. Older workflow versions keep calling `postSocial` and get
  // the old blocking behavior.
  @ActivityMethod()
  async postSocialPending(integration: Integration, posts: Post[]) {
    return this.postSocialInternal(integration, posts, true);
  }

  // A Disconnect error means the platform will keep rejecting this channel no
  // matter how many token refreshes (e.g. TikTok's daily active user cap):
  // mark the channel as needing a re-connect and notify the user, then rethrow
  // as BadBody so every workflow version - frozen once on main - treats it as
  // a terminal error without needing a new workflow.
  private async handleDisconnect<T>(
    integration: Integration,
    func: () => Promise<T>,
    preservePublishedReceipt = false
  ): Promise<T> {
    try {
      return await func();
    } catch (err) {
      if (preservePublishedReceipt && err instanceof PublishedWithError) {
        // This exception is raised only after the provider confirmed publication.
        // V114 returns the receipt to its atomic projection, never the legacy
        // out-of-fence release writer or the unknown-outcome retry path.
        return [{ id: err.postDbId, postId: err.releaseId, releaseURL: err.releaseURL,
          status: 'published', publicationAccountingPending: true, warning: 'Published successfully, but a follow-up change failed. Inspect the post in the provider.' }] as unknown as T;
      }
      // Do not serialize a late provider error after its connection was
      // removed. The replacement failure contains no provider payload.
      await this.activeIntegration(integration, undefined, false);
      if (err instanceof Disconnect) {
        try {
          await this._integrationService.disconnectChannel(
            integration.organizationId,
            integration,
            err.message
          );
        } catch (e) {
          /**empty**/
        }

        throw new BadBody(
          integration.providerIdentifier,
          JSON.stringify({}),
          Buffer.from('{}'),
          err.message
        );
      }

      // The post is live but a follow-up mutation failed: keep its platform
      // id / URL on the post, then fail it as BadBody like any other error.
      if (err instanceof PublishedWithError) {
        try {
          await this._postService.updateResolvedRelease(
            err.postDbId,
            integration.organizationId,
            err.releaseId,
            err.releaseURL,
            integration.id
          );
        } catch (e) {
          /**empty**/
        }

        throw new BadBody(
          integration.providerIdentifier,
          JSON.stringify({}),
          Buffer.from('{}'),
          err.message
        );
      }

      throw err;
    }
  }

  private async assertMcpFinalPayload(integration: Integration, payload: Array<any>) {
    const provider = this._integrationManager.getSocialIntegration(integration.providerIdentifier);
    const additional = JSON.parse(integration.additionalSettings || '[]');
    const settings = payload[0]?.settings || {};
    const limit = provider.maxLength(additional, settings) || 1000000;
    // counted like validatePosts and the composer: the visible text, not the
    // markup an html editor provider (X, Telegram) or a markdown editor one
    // (Discord, dev.to) receives. The composer counts a link as its address,
    // and not the line break a markdown message ends its last paragraph with.
    const visibleText = (message: string) => provider.editor === 'markdown'
      ? removeMarkdown({ text: (message || '').replace(/\[([^\]]*)\]\(([^)\s]+)\)/g, '$2') }).trimEnd()
      : stripHtmlValidation('normal', message || '', true);
    const visible = (message: string) => countLength(integration.providerIdentifier, visibleText(message));
    if (!payload.length || payload.some(p => visible(p.message) > limit || (!visible(p.message) && !p.media?.length))) throw new Error('Final transformed content is empty or over the provider limit.');
    const valid = await provider.checkValidity(payload.map(p => p.media.map((m: any) => ({ ...m, path: m.url || m.path }))), settings, additional, payload.map(p => p.message));
    if (valid !== true) throw new Error('Final transformed media or provider settings are invalid.');
    const [validation] = await this._postService.validatePosts(integration.organizationId, [{ integration: { id: integration.id }, settings, value: payload.map(p => ({ content: p.message, image: p.media.map((m: any) => ({ ...m, path: m.url || m.path })) })) }], 'now');
    if (!validation.valid || validation.errors !== true || validation.disabled) throw new Error('Final provider settings are invalid.');
  }

  private async postSocialInternal(
    integration: Integration,
    posts: Post[],
    allowPending: boolean,
    verifyFinal: boolean | { attemptId: string } = false
  ) {
    let progressPosts: Post[] = [];
    integration = await this.activeIntegration(integration, posts, true, (active) => {
      // Older workflow payloads omit updatedAt. Bind observations to the
      // loaded row only when its schedule/content/settings/media still agree
      // with the post the worker is about to prepare.
      progressPosts = active.filter((current, index) => {
        const source = posts[index];
        return (
          new Date(source.publishDate).getTime() === new Date(current.publishDate).getTime() &&
          (source.updatedAt
            ? new Date(source.updatedAt).getTime() === new Date(current.updatedAt).getTime()
            : source.content === current.content &&
              source.settings === current.settings &&
              source.image === current.image)
        );
      });
    });
    // kept only for in-flight postWorkflowV108 runs, which set a
    // heartbeatTimeout on this activity - removing the sender would kill
    // them. Under V109+ (no heartbeatTimeout) this is a no-op and can be
    // dropped once all V108 executions have drained
    return withHeartbeat(() =>
      this.handleDisconnect(integration, () =>
        this.postSocialBody(integration, posts, allowPending, verifyFinal, progressPosts), !!verifyFinal
      )
    );
  }

  private async postSocialBody(
    integration: Integration,
    posts: Post[],
    allowPending: boolean,
    verifyFinal: boolean | { attemptId: string },
    progressPosts: Post[]
  ) {
    // Stage markers: whatever ran last is what a timed-out activity reports.
    // Providers that go through this.fetch overwrite these with the exact URL;
    // the ones on their own HTTP client (x, youtube, bluesky) are still
    // narrowed down to the step they hung on.
    setHeartbeatDetails('subscription lookup');
    if (process.env.STRIPE_SECRET_KEY) {
      const subscription = await this._subscriptionService.getSubscription(
        integration.organizationId
      );

      if (!subscription) {
        throw new Error('No active subscription found for this organization.');
      }
    }

    const getIntegration = this._integrationManager.getSocialIntegration(
      integration.providerIdentifier
    );

    // the plan's monthly cap on the network, whatever path queued the post:
    // a BadBody is terminal in every workflow version, the post goes to ERROR
    // with the message and nothing is sent or retried
    setHeartbeatDetails('plan limit');
    const limit = await this._postService.providerPublishProblem(
      integration.organizationId,
      integration.providerIdentifier,
      posts
    );
    if (limit) {
      throw new BadBody(
        integration.providerIdentifier,
        JSON.stringify({}),
        Buffer.from('{}'),
        limit
      );
    }

    // the network's posting rules for one account (postingLimits), checked
    // against what the account already published: terminal like the plan cap
    if (getIntegration.postingLimits) {
      setHeartbeatDetails('posting limits');
      const pace = await this._postService.postingLimitProblem(
        integration,
        posts
      );
      if (pace) {
        throw new BadBody(
          integration.providerIdentifier,
          JSON.stringify({}),
          Buffer.from('{}'),
          pace
        );
      }
    }

    setHeartbeatDetails('update tags');
    const newPosts = await this._postService.updateTags(
      integration.organizationId,
      posts
    );

    setHeartbeatDetails('resolve media');
    const mappedPosts = await Promise.all(
      (newPosts || []).map(async (p) => ({
        id: p.id,
        message: stripHtmlValidation(
          getIntegration.editor,
          p.content,
          true,
          false,
          !/<\/?[a-z][\s\S]*>/i.test(p.content),
          getIntegration.mentionFormat,
          !!getIntegration.inlineImages?.(JSON.parse(p.settings || '{}'))
        ),
        settings: JSON.parse(p.settings || '{}'),
        media: await this._postService.updateMedia(
          p.id,
          p.organizationId,
          JSON.parse(p.image || '[]'),
          getIntegration?.convertToJPEG || false,
          !verifyFinal
        ),
      }))
    );

    if (verifyFinal) {
          await this.assertMcpFinalPayload(integration, mappedPosts);
          if (typeof verifyFinal === 'object') {
            mappedPosts.forEach(p => Object.assign(p, { clientReference: { attemptId: verifyFinal.attemptId } }));
            await this._postService.bindMcpProviderPayload(integration.organizationId, verifyFinal.attemptId, mappedPosts);
          }
        }
    setHeartbeatDetails(`${integration.providerIdentifier}: publish`);
    integration = await this.activeIntegration(integration, posts);
    const send = () =>
      allowPending && getIntegration.postPending
        ? getIntegration.postPending(
            integration.internalId,
            integration.token,
            mappedPosts,
            integration
          )
        : getIntegration.post(
            integration.internalId,
            integration.token,
            mappedPosts,
            integration
          );
    const postNow = await (getIntegration.observesPublicationProgress
      ? withPublicationSchedule(progressPosts, send)
      : send());
    await this.recordPublished(integration, posts);
    await this.activeIntegration(integration, posts, false);

    // The post is already published at this point: the streak is best-effort,
    // failing the activity here would retry it and publish again.
    setHeartbeatDetails(`${integration.providerIdentifier}: published, streak`);
    try {
      await this._temporalService.client
        .getRawClient()
        .workflow.start('streakWorkflowV2', {
          args: [{ organizationId: integration.organizationId }],
          workflowId: `streak_${integration.organizationId}`,
          taskQueue: 'main',
          // Keep a running streak, it checks for newer posts before it ends
          workflowIdConflictPolicy: 'USE_EXISTING',
          typedSearchAttributes: new TypedSearchAttributes([
            {
              key: organizationId,
              value: integration.organizationId,
            },
          ]),
        });
    } catch (err) {
      /**empty**/
    }

    return postNow;
  }

  @ActivityMethod()
  async checkPostStatus(integration: Integration, pendingData: any) {
    integration = await this.activeIntegration(integration);
    const getIntegration = this._integrationManager.getSocialIntegration(
      integration.providerIdentifier
    );

    return this.handleDisconnect(integration, async () => {
      const result = await getIntegration.checkPostStatus(integration.token, pendingData, integration);
      await this.activeIntegration(integration, undefined, false);
      return result;
    });
  }

  @ActivityMethod()
  async finalizePost(integration: Integration, pendingData: any) {
    integration = await this.activeIntegration(integration);
    const getIntegration = this._integrationManager.getSocialIntegration(
      integration.providerIdentifier
    );

    return withHeartbeat(() =>
      this.handleDisconnect(integration, async () => {
        const result = await getIntegration.finalizePost(integration.token, pendingData, integration);
        await this.activeIntegration(integration, undefined, false);
        return result;
      })
    );
  }

  @ActivityMethod()
  async inAppNotification(
    orgId: string,
    subject: string,
    message: string,
    sendEmail = false,
    digest = false,
    type: NotificationType = 'success'
  ) {
    await this._notificationService.inAppNotification(
      orgId,
      subject,
      message,
      sendEmail,
      digest,
      type
    );
  }

  @ActivityMethod()
  async globalPlugs(integration: Integration) {
    return this._postService.checkPlugs(
      integration.organizationId,
      integration.providerIdentifier,
      integration.id
    );
  }

  @ActivityMethod()
  async changeState(id: string, state: State, err?: any, body?: any) {
    await this._postService.changeState(id, state, err, body);
  }

  // Used by postWorkflowV113 and up: writes the state only while the post is
  // still in one of the expected states and not deleted, so a late run, a
  // duplicate run or a retried failure never overwrites a post that was
  // published, moved to draft or already failed. Returns whether it wrote.
  // `release` keeps the platform id / URL of an item that went out.
  @ActivityMethod()
  async changeStateIf(
    id: string,
    expectedStates: State[],
    state: State,
    err?: any,
    body?: any,
    release?: { releaseId: string; releaseURL?: string }
  ) {
    return !!(await this._postService.changeStateIf(
      id,
      expectedStates,
      state,
      err,
      body,
      release
    ));
  }

  // getPost / getPostsList return nothing both for a deleted post and for an
  // organization without an active subscription: postWorkflowV113 asks this
  // to tell the two apart.
  @ActivityMethod()
  async hasActiveSubscription(orgId: string) {
    if (!process.env.STRIPE_SECRET_KEY) {
      return true;
    }

    return !!(await this._subscriptionService.getSubscription(orgId));
  }

  @ActivityMethod()
  async internalPlugs(integration: Integration, settings: any) {
    return this._postService.checkInternalPlug(
      integration,
      integration.organizationId,
      integration.id,
      settings
    );
  }

  @ActivityMethod()
  async sendWebhooks(postId: string, orgId: string, integrationId: string) {
    // Webhooks are best-effort and run after the post already published, so a
    // failure here must not fail the workflow.
    try {
      const webhooks = (
        await this._webhookService.getWebhooksToSend(orgId)
      ).filter(
        (f) => {
          return (
            f.integrations.length === 0 ||
            f.integrations.some((i) => i.integration.id === integrationId)
          );
        }
      );

      if (webhooks.length === 0) {
        return;
      }

      const post = await this._postService.getPostByForWebhookId(
        postId,
        integrationId
      );
      await Promise.all(
        webhooks.map(async (webhook) => {
          try {
            // webhook.url is validated at save time, but DNS can change
            // between then and now - pin resolution like every other
            // user-influenced outbound request.
            // redirects are followed manually so every hop is re-validated
            const response = await ssrfSafeFetch(webhook.url, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
              },
              body: JSON.stringify(post),
            });
            await response.body?.cancel().catch(() => undefined);
          } catch (e) {
            /**empty**/
          }
        })
      );
    } catch (err) {
      /**empty**/
    }
  }
  @ActivityMethod()
  async processPlug(data: {
    plugId: string;
    postId: string;
    delay: number;
    totalRuns: number;
    currentRun: number;
  }) {
    return this._integrationService.processPlugs(data);
  }

  @ActivityMethod()
  async processInternalPlug(data: {
    post: string;
    originalIntegration: string;
    integration: string;
    plugName: string;
    orgId: string;
    delay: number;
    information: any;
  }) {
    await this._integrationService.processInternalPlug(data);
  }

  @ActivityMethod()
  async refreshToken(
    integration: Integration
  ): Promise<false | AuthTokenDetails> {
    const current = await this._integrationService.getIntegrationById(
      integration.organizationId, integration.id
    );
    if (!current || current.deletedAt) return false;
    integration = current;
    const getIntegration = this._integrationManager.getSocialIntegration(
      integration.providerIdentifier
    );

    try {
      const refresh = await this._refreshIntegrationService.refresh(
        integration
      );
      if (!refresh) {
        return false;
      }

      if (getIntegration.refreshWait) {
        await timer(10000);
      }

      const after = await this._integrationService.getIntegrationById(
        integration.organizationId, integration.id
      );
      if (!after || after.deletedAt) return false;
      return refresh;
    } catch (err) {
      await this._refreshIntegrationService.setBetweenSteps(
        integration,
        // the cause is read out in the reconnect notification. reConnect is
        // the one thing in here that fails with a message worth reading (a
        // page the account cannot manage, a channel that no longer exists),
        // and it throws a plain Error, so the message is judged rather than
        // required to arrive as one of our failures
        platformReason(err) || ''
      );
      return false;
    }
  }

  @ActivityMethod()
  async refreshTokenWithCause(
    integration: Integration,
    cause: string
  ): Promise<false | AuthTokenDetails> {
    const current = await this._integrationService.getIntegrationById(
      integration.organizationId, integration.id
    );
    if (!current || current.deletedAt) return false;
    integration = current;
    const getIntegration = this._integrationManager.getSocialIntegration(
      integration.providerIdentifier
    );

    try {
      const refresh = await this._refreshIntegrationService.refresh(
        integration,
        cause
      );
      if (!refresh) {
        return false;
      }

      if (getIntegration.refreshWait) {
        await timer(10000);
      }

      const after = await this._integrationService.getIntegrationById(
        integration.organizationId, integration.id
      );
      if (!after || after.deletedAt) return false;
      return refresh;
    } catch (err) {
      await this._refreshIntegrationService.setBetweenSteps(
        integration,
        // cause is the message a provider's RefreshToken carried back through
        // the workflow; both it and anything we caught ourselves are curated
        // before the customer reads them
        providerCause(cause) || platformReason(err) || ''
      );
      return false;
    }
  }
}
