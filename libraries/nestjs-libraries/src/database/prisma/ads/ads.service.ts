import {
  BadRequestException,
  ConflictException,
  forwardRef,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash } from 'crypto';
import { Integration } from '@prisma/client';
import { AdsRepository } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.repository';
import { IntegrationService } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.service';
import { IntegrationManager } from '@gitroom/nestjs-libraries/integrations/integration.manager';
import { isChannelReady } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.state';
import {
  AD_OBJECTIVES,
  AdAccount,
  AdObjective,
  AdsAccessError,
  BoostInsights,
  BoostPartialError,
} from '@gitroom/nestjs-libraries/integrations/social/social.integrations.interface';
import {
  AdAccountSelectDto,
  AdStatusDto,
  BoostPostDto,
} from '@gitroom/nestjs-libraries/dtos/ads/boost.post.dto';
import { formatMinor } from '@gitroom/helpers/utils/ad.budget';
import { OwnerAlertsService } from '@gitroom/nestjs-libraries/database/prisma/owner-alerts/owner.alerts.service';

const flag = () => (process.env.PD_FF_ADS || '').trim().toLowerCase();

// The ad tables exist and boosts may run: PD_FF_ADS is on, or optin for
// some organizations
export const adsInUse = () => ['on', 'optin'].includes(flag());

// Ads for this organization. optin opens the money endpoints only to the
// organizations listed in PD_FF_ADS_ORGS, never to every organization that
// sets the opt-in cookie.
export const adsEnabled = (orgId: string) =>
  flag() === 'on' ||
  (flag() === 'optin' &&
    (process.env.PD_FF_ADS_ORGS || '')
      .split(/[\s,]+/)
      .filter(Boolean)
      .includes(orgId));

// the highest daily budget allowed, as a multiple of the ad account's
// minimum (ADS_MAX_DAILY_MULTIPLE, 1000 by default)
const maxDailyMultiple = () => {
  const value = Number(process.env.ADS_MAX_DAILY_MULTIPLE);
  return Number.isFinite(value) && value >= 1 ? value : 1000;
};

export const BOOST_POSTS_LIMIT = 20;
export const BOOSTS_LIMIT = 50;
// all platform calls of one boost, account check included: well under a
// proxy's request timeout
const BOOST_DEADLINE_MS = 90 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
// a boost request may still be running: its deadline, with a margin. A
// boost still "creating" or "ready" after it stopped half way (a crash): a
// campaign may exist, the Ads view offers to pause or discard it
const IN_FLIGHT_MS = BOOST_DEADLINE_MS + 30 * 1000;
// a boost is turned on at the latest this long before a pause is allowed
const ACTIVATION_MARGIN_MS = 15 * 1000;
// pausing before a removal, all of it: well under the proxy's timeout
const PAUSE_DEADLINE_MS = 30 * 1000;
const ACCOUNT_INACTIVE =
  "This ad account can't run ads right now. Check it on your ad platform.";
const CHECK_PLATFORM =
  'Check the campaign on your ad platform and stop it there if it runs.';
const NOT_SAVED =
  'The boost could not be saved, nothing was started. Try again.';

type Boost = NonNullable<Awaited<ReturnType<AdsRepository['getBoost']>>>;
type Link = NonNullable<Awaited<ReturnType<AdsRepository['link']>>>;
type Published = NonNullable<Awaited<ReturnType<AdsRepository['publishedPost']>>>;

// Opaque versions bind a review to the records shown without exposing
// credentials. A reconnect can replace the identity behind the same row.
const channelRevision = (channel: Integration) => [
  channel.id, channel.providerIdentifier, channel.internalId,
  channel.rootInternalId, channel.updatedAt,
];
const revision = (fields: unknown[]) =>
  createHash('sha256').update(JSON.stringify(fields)).digest('hex');

export const adLinkVersion = (link: Link, channel: Integration, ads: Integration) =>
  revision([
    link.id, link.updatedAt, link.adsIntegrationId, link.adAccountId,
    link.name, link.currency, link.owner, link.beneficiary, link.payor,
    channelRevision(channel), channelRevision(ads),
  ]);

const STALE_REVIEW = 'The post or billing details changed. Review the boost again.';

// Boosting published posts with the customer's own ad account (PD_FF_ADS).
// A channel whose provider has an adsNetwork can be boosted through an "ads
// connection": a channel whose provider manages ad accounts (adAccounts,
// boostPost, stopBoost, adsInsights, setAdStatus) and boosts that network.
// The platform bills the customer's ad account directly, PostDelegate never
// handles the money.
@Injectable()
export class AdsService {
  constructor(
    private _adsRepository: AdsRepository,
    @Inject(forwardRef(() => IntegrationService))
    private _integrationService: IntegrationService,
    private _integrationManager: IntegrationManager,
    private _ownerAlerts: OwnerAlertsService
  ) {}

  private socialProvider(integration: Integration) {
    return integration.type === 'social'
      ? this._integrationManager.getSocialIntegration(
          integration.providerIdentifier
        )
      : undefined;
  }

  // the ad network a channel's posts are promoted on
  private network(integration: Integration) {
    return this.socialProvider(integration)?.adsNetwork;
  }

  // the provider when the channel is an ads connection
  private adsProvider(integration: Integration) {
    const provider = this.socialProvider(integration);
    return provider?.adsAvailable === true &&
      provider.adAccounts &&
      provider.checkBoostOwner &&
      provider.boostPost &&
      provider.stopBoost &&
      provider.adsInsights &&
      provider.setAdStatus &&
      provider.boostsNetworks
      ? provider
      : undefined;
  }

  // a channel whose posts can be boosted, ready to publish
  private async channel(orgId: string, integrationId: string) {
    const integration = await this._integrationService.getIntegrationById(
      orgId,
      integrationId
    );
    const network =
      integration && isChannelReady(integration)
        ? this.network(integration)
        : undefined;
    if (!integration || !network) {
      throw new NotFoundException('Channel not found');
    }
    return { integration, network };
  }

  // the ads connection a boost runs through. Running boosts stay visible and
  // can be paused while the channel waits for a reconnect or is disabled:
  // only the ad access (the connection's user token) matters.
  private async adsConnection(
    orgId: string,
    integrationId: string,
    ready = true
  ) {
    const integration = await this._integrationService.getIntegrationById(
      orgId,
      integrationId
    );
    const provider =
      integration &&
      (ready ? isChannelReady(integration) : !!integration.refreshToken)
        ? this.adsProvider(integration)
        : undefined;
    if (!integration || !provider) {
      throw new BadRequestException(
        'The channel the ads run through is no longer connected. Reconnect it to manage this boost.'
      );
    }
    return { integration, provider };
  }

  // the ads connections that can boost a network, the channel itself first
  private async adsConnections(
    orgId: string,
    channel: Integration,
    network: string
  ) {
    const list = await this._integrationService.getIntegrationsList(orgId);
    return list
      .filter(
        (integration) =>
          isChannelReady(integration) &&
          this.adsProvider(integration)?.boostsNetworks?.[network]
      )
      .sort(
        (a, b) => Number(b.id === channel.id) - Number(a.id === channel.id)
      );
  }

  // a platform error as the customer should read it: missing ad access asks
  // for a reconnect, anything else is the platform's own message
  private platformError(err: unknown) {
    if (err instanceof HttpException) return err;
    if (err instanceof AdsAccessError) {
      return new HttpException(err.message, HttpStatus.CONFLICT);
    }
    return new BadRequestException(
      (err as Error)?.message || 'The ad platform did not answer, try again'
    );
  }

  private async platform<T>(call: () => Promise<T>) {
    try {
      return await call();
    } catch (err) {
      throw this.platformError(err);
    }
  }

  // the objectives a published post can be boosted with: what the ads
  // connection allows for its network and what the post itself allows
  private objectives(
    channel: Integration,
    allowed: AdObjective[],
    post: { releaseId: string | null; content: string; settings: string | null }
  ) {
    const provider = this.socialProvider(channel);
    if (!post.releaseId || !provider?.boostObjectives) return allowed;
    let settings: any = {};
    try {
      settings = JSON.parse(post.settings || '{}') || {};
    } catch (err) {
      settings = {};
    }
    const own = provider.boostObjectives({
      releaseId: post.releaseId,
      content: post.content,
      settings,
    });
    return allowed.filter((objective) => own.includes(objective));
  }

  // the channels whose posts can be boosted, with the objectives they allow
  // and the ad account picked for them. A channel that waits for a
  // reconnect, or has no ads connection any more, stays listed read-only
  // while one of its boosts may run, so it can still be paused.
  async channels(orgId: string) {
    const [list, links, live] = await Promise.all([
      this._integrationService.getIntegrationsList(orgId),
      this._adsRepository.links(orgId),
      this._adsRepository.liveBoosts(orgId, new Date(Date.now())),
    ]);
    const connections = list.filter(
      (integration) =>
        isChannelReady(integration) && this.adsProvider(integration)
    );
    return list.flatMap((integration) => {
      const network = this.network(integration);
      if (!network) return [];
      const objectives = isChannelReady(integration)
        ? [
            ...new Set(
              connections.flatMap(
                (connection) =>
                  this.adsProvider(connection)?.boostsNetworks?.[network] ||
                  []
              )
            ),
          ]
        : [];
      const running = live.some(
        (boost) => boost.integrationId === integration.id
      );
      if (!objectives.length && !running) return [];
      const link = links.find((item) => item.integrationId === integration.id);
      const through = connections.find((item) => item.id === link?.adsIntegrationId);
      return [
        {
          id: integration.id,
          name: integration.name,
          picture: integration.picture,
          identifier: integration.providerIdentifier,
          objectives,
          readOnly: !objectives.length,
          adAccount: link
            ? {
                linkVersion: through ? adLinkVersion(link, integration, through) : null,
                adsIntegrationId: link.adsIntegrationId,
                adAccountId: link.adAccountId,
                name: link.name,
                currency: link.currency,
                owner: link.owner,
                beneficiary: link.beneficiary,
                payor: link.payor,
              }
            : null,
        },
      ];
    });
  }

  // the ad accounts the channel's posts can be boosted with, through each
  // ads connection that can promote them. When none can, the error says
  // what to link on the platform.
  async accounts(orgId: string, integrationId: string) {
    const { integration, network } = await this.channel(orgId, integrationId);
    const connections = await this.adsConnections(orgId, integration, network);
    if (!connections.length) {
      throw new NotFoundException('No channel can boost these posts');
    }
    const accounts: (AdAccount & {
      adsIntegrationId: string;
      connection: string;
      accountVersion: string;
      maxDailyBudget: number | null;
    })[] = [];
    let firstError: unknown;
    for (const connection of connections) {
      const provider = this.adsProvider(connection)!;
      try {
        await provider.checkBoostOwner!(connection, {
          network,
          ownerId: integration.internalId,
        });
        const list = await provider.adAccounts!(connection);
        accounts.push(
          ...list.map((account) => ({
            ...account,
            accountVersion: revision([
              channelRevision(integration), channelRevision(connection),
              account.id, account.name, account.currency, account.owner,
              account.beneficiary, account.payor,
            ]),
            adsIntegrationId: connection.id,
            connection: connection.name,
            maxDailyBudget: account.minDailyBudget
              ? account.minDailyBudget * maxDailyMultiple()
              : null,
          }))
        );
      } catch (err) {
        firstError = firstError || err;
      }
    }
    if (!accounts.length && firstError) {
      throw this.platformError(firstError);
    }
    return accounts;
  }

  // Links an ad account to a channel. The admin confirms (ownerConsent) that
  // the Facebook user who connected the ads connection agreed to their ad
  // account being used; the platform only lists accounts that user may
  // advertise with.
  async selectAccount(
    orgId: string,
    userId: string,
    integrationId: string,
    body: AdAccountSelectDto
  ) {
    if (body.ownerConsent !== true) {
      throw new BadRequestException('Confirm permission to use this ad account');
    }
    const accounts = await this.accounts(orgId, integrationId);
    const account = accounts.find(
      (item) =>
        item.id === body.adAccountId &&
        item.adsIntegrationId === body.adsIntegrationId
    );
    if (!account) {
      throw new NotFoundException('Ad account not found');
    }
    if (!account.active) {
      throw new BadRequestException(ACCOUNT_INACTIVE);
    }
    if (body.accountVersion !== account.accountVersion) {
      throw new ConflictException('The ad account changed. Select it again.');
    }
    const fallback = account.connection || account.owner;
    return this._adsRepository.saveLink(orgId, integrationId, {
      adsIntegrationId: body.adsIntegrationId,
      adAccountId: account.id,
      name: account.name,
      currency: account.currency,
      owner: account.owner,
      beneficiary: body.beneficiary?.trim() || account.beneficiary || fallback,
      // the payor is whoever the ad account bills
      payor: body.payor?.trim() || account.payor || account.owner,
      linkedById: userId,
    });
  }

  // the channel's published posts that can be boosted, with their objectives
  async posts(orgId: string, integrationId: string) {
    const { integration, network } = await this.channel(orgId, integrationId);
    const link = await this._adsRepository.link(orgId, integrationId);
    const allowed = link
      ? (await this.adsConnection(orgId, link.adsIntegrationId).catch(
          () => undefined
        ))?.provider.boostsNetworks?.[network] || []
      : [...AD_OBJECTIVES];
    const posts = await this._adsRepository.publishedPosts(
      orgId,
      integrationId,
      BOOST_POSTS_LIMIT
    );
    return posts.flatMap(({ settings, ...post }) => {
      const objectives = this.objectives(integration, allowed, {
        ...post,
        settings,
      });
      return objectives.length ? [{ ...post, objectives }] : [];
    });
  }

  private assertReviewed(
    body: BoostPostDto,
    link: Link | null,
    post: Published | null,
    channel: Integration,
    ads: Integration
  ) {
    if (
      !link || !post || post.releaseId !== body.releaseId ||
      post.updatedAt.toISOString() !== body.postVersion ||
      link.adsIntegrationId !== body.adsIntegrationId ||
      link.adAccountId !== body.adAccountId ||
      adLinkVersion(link, channel, ads) !== body.linkVersion
    ) {
      throw new ConflictException(STALE_REVIEW);
    }
  }

  // Creates the boost once the customer confirmed the summary. Everything is
  // checked before the row is claimed, the claim (unique idempotency key, one
  // open slot per post) is written before any platform call, the campaign id
  // is saved as soon as it exists, everything is created paused, and the
  // campaign is only turned on once all ids are saved.
  async boost(
    orgId: string,
    userId: string,
    integrationId: string,
    body: BoostPostDto
  ) {
    if (body.confirmed !== true) {
      throw new BadRequestException('Confirm the boost and its total first');
    }
    const claimedAt = Date.now();
    const deadline = claimedAt + BOOST_DEADLINE_MS;
    const existing = await this._adsRepository.boostByKey(
      orgId,
      body.idempotencyKey
    );
    if (existing) {
      return this.repeated(existing, integrationId, body);
    }
    if (body.totalBudget !== body.dailyBudget * body.days) {
      throw new BadRequestException('The total changed, review the boost again');
    }

    const { integration, network } = await this.channel(orgId, integrationId);
    const link = await this._adsRepository.link(orgId, integrationId);
    if (!link) {
      throw new BadRequestException('Pick the ad account to boost with first');
    }
    if (link.currency !== body.currency) {
      throw new BadRequestException(
        'The currency changed, review the boost again'
      );
    }
    const { integration: ads, provider } = await this.adsConnection(
      orgId,
      link.adsIntegrationId
    );
    const post = await this._adsRepository.publishedPost(
      orgId,
      integrationId,
      body.postId
    );
    if (!post?.releaseId) {
      throw new NotFoundException('Only a published post can be boosted');
    }
    const objectives = this.objectives(
      integration,
      provider.boostsNetworks?.[network] || [],
      post
    );
    if (!objectives.includes(body.objective as AdObjective)) {
      throw new BadRequestException(
        'This objective is not available for this post'
      );
    }

    this.assertReviewed(body, link, post, integration, ads);
    // read the account again: it may have been disabled, or its currency or
    // minimum changed since it was picked
    const accounts = await this.platform(() =>
      provider.adAccounts!(ads, deadline)
    );
    const account = accounts.find((item) => item.id === link.adAccountId);
    if (!account) {
      throw new BadRequestException(
        'The ad account is no longer available. Pick another one.'
      );
    }
    if (!account.active) {
      throw new BadRequestException(ACCOUNT_INACTIVE);
    }
    if (account.currency !== body.currency) {
      throw new BadRequestException(
        'The currency changed, review the boost again'
      );
    }
    if (account.name !== link.name || account.owner !== link.owner) {
      throw new ConflictException('The billed account changed. Select it again.');
    }
    // the ceiling is a multiple of it: without one there is no ceiling
    if (!Number.isSafeInteger(account.minDailyBudget) || account.minDailyBudget <= 0) {
      throw new BadRequestException(
        "The ad platform did not say this ad account's minimum daily budget, so PostDelegate can't check the budget. Try again later."
      );
    }
    if (body.dailyBudget < account.minDailyBudget) {
      throw new BadRequestException(
        `The daily budget is below the minimum of ${formatMinor(
          account.minDailyBudget,
          account.currency
        )} for this ad account`
      );
    }
    if (body.dailyBudget > account.minDailyBudget * maxDailyMultiple()) {
      throw new BadRequestException(
        `The daily budget is above the highest PostDelegate allows for this ad account (${formatMinor(
          account.minDailyBudget * maxDailyMultiple(),
          account.currency
        )}). Use your ad platform for larger campaigns.`
      );
    }

    const startTime = new Date(Date.now());
    const endTime = new Date(startTime.getTime() + body.days * DAY_MS);
    await this._adsRepository.releaseSlot(integrationId, post.id, startTime);
    const claim = await this._adsRepository.claimBoost(orgId, {
      integrationId,
      adsIntegrationId: ads.id,
      postId: post.id,
      releaseId: post.releaseId,
      idempotencyKey: body.idempotencyKey,
      adAccountId: account.id,
      currency: account.currency,
      objective: body.objective,
      specialAdCategories: body.specialAdCategories,
      countries: body.countries,
      dailyBudget: body.dailyBudget,
      days: body.days,
      maxTotal: body.totalBudget,
      startTime,
      endTime,
      createdById: userId,
    });
    if (claim === 'busy') {
      throw new ConflictException(
        'This post already has a boost that may be running. Wait for it to end to boost it again.'
      );
    }
    if (claim === 'duplicate') {
      // the same confirmation arrived twice at the same moment
      const row = await this._adsRepository.boostByKey(
        orgId,
        body.idempotencyKey
      );
      if (!row) {
        throw new ConflictException('Review the boost again');
      }
      return this.repeated(row, integrationId, body);
    }

    // 1. everything, paused
    let created;
    try {
      created = await provider.boostPost!(ads, {
        reference: claim.id,
        adAccountId: account.id,
        network,
        ownerId: integration.internalId,
        postId: post.releaseId,
        objective: body.objective as AdObjective,
        totalBudget: body.totalBudget,
        startTime,
        endTime,
        countries: body.countries,
        specialAdCategories: body.specialAdCategories,
        beneficiary: link.beneficiary || undefined,
        payor: link.payor || undefined,
        deadline,
        onCampaign: async (campaignId) => {
          try {
            await this._adsRepository.saveCampaign(claim.id, campaignId);
          } catch (err) {
            // the provider stops the campaign; never show the database error
            console.error('ads: campaign id not saved', claim.id, campaignId);
            throw new Error(NOT_SAVED);
          }
        },
      });
    } catch (err) {
      const error = this.platformError(err);
      await this.finishFailed(
        claim.id,
        err instanceof BoostPartialError ? err.campaignId : undefined,
        error.message
      );
      throw error;
    }
    const ref = {
      adAccountId: account.id,
      campaignId: created.campaignId,
      adId: created.adId,
    };

    // 2. the ids are saved before it can spend
    let ready: Boost;
    try {
      ready = await this._adsRepository.finishBoost(claim.id, {
        status: 'ready',
        ...created,
      });
    } catch (err) {
      const stopped = await provider.stopBoost!(ads, ref).catch(() => null);
      if (!stopped) {
        console.error('ads: boost could not be saved or stopped', claim.id, created);
      }
      // best effort: frees the post for a retry when nothing runs
      await this.finishFailed(
        claim.id,
        stopped ? undefined : created.campaignId,
        stopped ? NOT_SAVED : `The boost could not be saved. ${CHECK_PLATFORM}`
      );
      throw new HttpException(
        stopped ? NOT_SAVED : `The boost could not be saved. ${CHECK_PLATFORM}`,
        HttpStatus.INTERNAL_SERVER_ERROR
      );
    }

    // 3. turned on: never once a pause may come (IN_FLIGHT_MS after the
    // claim), nor when the channel or the ads connection was removed or
    // turned off meanwhile. Checked again after the turn-on call: a removal
    // that came during it stops the boost here.
    const activateBy = claimedAt + IN_FLIGHT_MS - ACTIVATION_MARGIN_MS;
    const checkReview = async () => {
      const [{ still, through }, currentLink, currentPost] = await Promise.all([
        this.assertMayStart(orgId, claim.id, integrationId, ads.id),
        this._adsRepository.link(orgId, integrationId),
        this._adsRepository.publishedPost(orgId, integrationId, body.postId),
      ]);
      this.assertReviewed(body, currentLink, currentPost, still, through);
    };
    try {
      await checkReview();
      if (Date.now() >= activateBy) {
        throw new BadRequestException(
          'The ad platform took too long, nothing was started. Try again.'
        );
      }
      await provider.setAdStatus!(ads, ref, true, activateBy);
      await checkReview();
    } catch (err) {
      // the call may have reached the platform: stop it whatever happened
      const stopped = await provider.stopBoost!(ads, ref).catch(() => null);
      const error = this.platformError(err);
      await this.finishFailed(
        claim.id,
        stopped ? undefined : created.campaignId,
        stopped ? error.message : `${error.message}. ${CHECK_PLATFORM}`
      );
      if (!stopped) {
        await this.notPaused(orgId, ready, true);
        throw new ConflictException(`${error.message}. ${CHECK_PLATFORM}`);
      }
      throw error;
    }

    // the boost runs from here, its ids are saved: a failure to mark it
    // created leaves it "ready", which the Ads view shows and can pause
    try {
      return boostView(
        await this._adsRepository.finishBoost(claim.id, { status: 'created' })
      );
    } catch (err) {
      console.error('ads: boost started but not marked created', claim.id);
      return boostView(ready);
    }
  }

  // a boost request may turn its boost on: nothing asked to stop it, and its
  // channel and ads connection still exist and are on
  private async assertMayStart(
    orgId: string,
    id: string,
    integrationId: string,
    adsIntegrationId: string
  ) {
    const [stop, still, through] = await Promise.all([
      this._adsRepository.stopRequested(id),
      this._integrationService.getIntegrationById(orgId, integrationId),
      this._integrationService.getIntegrationById(orgId, adsIntegrationId),
    ]);
    if (
      stop ||
      !still ||
      !isChannelReady(still) ||
      !through ||
      !isChannelReady(through)
    ) {
      throw new BadRequestException(
        'The channel was removed or turned off while the boost was being activated.'
      );
    }
    return { still, through };
  }

  // records a boost that did not start: failed when nothing runs, uncertain
  // (with the campaign id, so it can be paused) when a campaign may
  private async finishFailed(
    id: string,
    campaignId: string | undefined,
    message: string
  ) {
    const error = String(message).slice(0, 500);
    try {
      await this._adsRepository.finishBoost(
        id,
        campaignId
          ? { status: 'uncertain', campaignId, error }
          : { status: 'failed', error }
      );
    } catch (err) {
      console.error('ads: boost outcome not saved', id, campaignId);
    }
  }

  // the answer to a confirmation that was already sent
  private repeated(row: Boost, integrationId: string, body: BoostPostDto) {
    if (row.integrationId !== integrationId || row.postId !== body.postId) {
      throw new ConflictException('This boost was already sent for another post');
    }
    if (
      row.adAccountId !== body.adAccountId || row.adsIntegrationId !== body.adsIntegrationId ||
      row.releaseId !== body.releaseId || row.currency !== body.currency ||
      row.dailyBudget !== body.dailyBudget || row.days !== body.days ||
      row.maxTotal !== body.totalBudget || row.objective !== body.objective ||
      JSON.stringify(row.countries) !== JSON.stringify(body.countries) ||
      JSON.stringify(row.specialAdCategories) !== JSON.stringify(body.specialAdCategories)
    ) {
      throw new ConflictException(STALE_REVIEW);
    }
    // a failed attempt is not repeated with the same confirmation
    if (row.status === 'failed') {
      throw new BadRequestException(
        row.error || 'The boost could not be created'
      );
    }
    return boostView(row);
  }

  // the channel's boosts with what the platform says about them now; the
  // list still shows when the platform can't be read
  async boosts(orgId: string, integrationId: string) {
    const integration = await this._integrationService.getIntegrationById(
      orgId,
      integrationId
    );
    if (!integration || !this.network(integration)) {
      throw new NotFoundException('Channel not found');
    }
    const rows = await this._adsRepository.boosts(
      orgId,
      integrationId,
      BOOSTS_LIMIT
    );
    const live = rows.filter(
      (row) =>
        ['ready', 'created'].includes(row.status) && row.campaignId && row.adId
    );
    const insights: Record<string, BoostInsights> = {};
    let insightsError: string | null = null;
    for (const adsIntegrationId of [
      ...new Set(live.map((row) => row.adsIntegrationId)),
    ]) {
      try {
        const { integration: ads, provider } = await this.adsConnection(
          orgId,
          adsIntegrationId,
          false
        );
        const refs = live.filter((row) => row.adsIntegrationId === adsIntegrationId)
          .map((row) => ({
            adAccountId: row.adAccountId,
            campaignId: row.campaignId!,
            adId: row.adId!,
          }));
        // The history limit no longer bounds the number of actionable rows.
        for (let offset = 0; offset < refs.length; offset += BOOSTS_LIMIT) {
          Object.assign(insights, await provider.adsInsights!(
            ads, refs.slice(offset, offset + BOOSTS_LIMIT)
          ));
        }
      } catch (err) {
        insightsError = insightsError || this.platformError(err).message;
      }
    }
    return {
      insightsError,
      boosts: rows.map((row) =>
        boostView(row, insights[row.campaignId || ''])
      ),
    };
  }

  // Pause works on any boost with a campaign, whatever the platform said
  // about it; resume only on a boost that started and has not ended
  async setStatus(orgId: string, id: string, body: AdStatusDto) {
    const { active } = body;
    if (typeof active !== 'boolean') throw new BadRequestException('Choose pause or resume');
    const boost = await this._adsRepository.getBoost(orgId, id);
    if (!boost || !boost.campaignId || boost.status === 'failed') {
      throw new NotFoundException('Boost not found');
    }
    if (
      ['creating', 'ready'].includes(boost.status) &&
      boost.createdAt.getTime() >= Date.now() - IN_FLIGHT_MS
    ) {
      throw new ConflictException(
        'This boost is still being created. Try again in a minute.'
      );
    }
    if (active && (boost.status !== 'created' || !boost.adId || boost.stopRequestedAt)) {
      throw new BadRequestException('This boost can not be resumed');
    }
    if (active && boost.endTime.getTime() <= Date.now()) {
      throw new BadRequestException('This boost has ended');
    }
    const ref = {
      adAccountId: boost.adAccountId,
      campaignId: boost.campaignId,
      adId: boost.adId || '',
    };
    // Always address the original campaign through its original connection,
    // even when the channel now links to a different ad account.
    const { integration, provider } = await this.adsConnection(
      orgId, boost.adsIntegrationId, active
    );
    if (!active) {
      await this.platform(() => provider.setAdStatus!(integration, ref, false));
      await this._adsRepository.setPaused(boost.id, new Date(Date.now()))
        .catch(() => console.error('ads: pause not recorded', boost.id));
      return { active };
    }
    if (
      body.confirmed !== true || body.adAccountId !== boost.adAccountId ||
      body.adsIntegrationId !== boost.adsIntegrationId || body.maxTotal !== boost.maxTotal ||
      body.currency !== boost.currency || body.version !== boost.updatedAt.toISOString() ||
      !boost.adSetId || !provider.checkBoostBudget
    ) {
      throw new ConflictException('Review the original ad account and spending limit before resuming.');
    }
    const accounts = await this.platform(() => provider.adAccounts!(integration));
    const account = accounts.find((item) => item.id === boost.adAccountId);
    if (!account?.active || account.currency !== boost.currency) {
      throw new ConflictException('The original ad account is no longer available.');
    }
    await this.platform(() => provider.checkBoostBudget!(integration, {
      ...ref, adSetId: boost.adSetId!, maxTotal: boost.maxTotal, endTime: boost.endTime,
    }));
    const checkResume = async () => {
      const { through } = await this.assertMayStart(orgId, id, boost.integrationId, boost.adsIntegrationId);
      // Account and budget checks may take long enough for another admin to
      // pause the campaign. Check the reviewed revision immediately before
      // ACTIVE, as well as after it and in the conditional acknowledgement.
      const current = await this._adsRepository.getBoost(orgId, id);
      if (
        !current || current.status !== 'created' || current.stopRequestedAt ||
        current.updatedAt.toISOString() !== body.version ||
        current.endTime.getTime() <= Date.now() ||
        through.token !== integration.token || through.refreshToken !== integration.refreshToken
      ) {
        throw new ConflictException('The ad connection or campaign changed. Review it again.');
      }
    };
    await checkResume();
    try {
      await this.platform(() => provider.setAdStatus!(integration, ref, true));
      await checkResume();
      const recorded = await this._adsRepository.recordResume(orgId, id, boost.updatedAt);
      if (!recorded.count) {
        throw new ConflictException('The boost changed while resuming. Review it again.');
      }
    } catch (err) {
      // A timeout can still mean ACTIVE. A removal may already have erased
      // the row, so compensate with the same credentials used to resume it.
      const paused = await provider.setAdStatus!(integration, ref, false)
        .then(() => true, () => false);
      await this._adsRepository.setPaused(id, paused ? new Date(Date.now()) : null)
        .catch(() => console.error('ads: resume outcome not recorded', id));
      if (!paused) {
        await this.notPaused(orgId, boost, true);
        throw new ConflictException(CHECK_PLATFORM);
      }
      throw err instanceof HttpException
        ? err
        : new ConflictException('The boost was paused. Refresh before resuming.');
    }
    return { active };
  }

  // stops a boost left unfinished (a request that died after its ids were
  // saved, or an uncertain one) and frees its post: the campaign is deleted
  // or paused on the platform first, the row is only marked failed then
  async discard(orgId: string, id: string) {
    const boost = await this._adsRepository.getBoost(orgId, id);
    if (!boost || !boostView(boost).canDiscard) {
      throw new NotFoundException('Boost not found');
    }
    if (boost.campaignId) {
      // without the ad access, only the customer can stop it, on the platform
      const { integration, provider } = await this.adsConnection(
        orgId,
        boost.adsIntegrationId,
        false
      ).catch(() => {
        throw new BadRequestException(
          `PostDelegate can no longer reach this boost's ad account. In the ad platform's ads manager, pause or delete campaign "PostDelegate boost ${boost.id}" (id ${boost.campaignId}), or reconnect the channel and discard it here.`
        );
      });
      await this.platform(() =>
        provider.stopBoost!(integration, {
          adAccountId: boost.adAccountId,
          campaignId: boost.campaignId!,
          adId: boost.adId || '',
        })
      );
    }
    return boostView(
      await this._adsRepository.finishBoost(boost.id, {
        status: 'failed',
        error: 'Discarded',
      })
    );
  }

  // the boosts that may be spending on or through these channels: shown
  // before a channel is disconnected or deleted
  async liveBoosts(orgId: string, integrationId: string) {
    const rows = await this._adsRepository.liveBoosts(
      orgId,
      new Date(Date.now()),
      [integrationId]
    );
    return rows.map((row) => boostView(row));
  }

  private async pauseRow(orgId: string, row: Boost, deadline: number) {
    const { integration, provider } = await this.adsConnection(
      orgId,
      row.adsIntegrationId,
      false
    );
    await provider.setAdStatus!(
      integration,
      {
        adAccountId: row.adAccountId,
        campaignId: row.campaignId!,
        adId: row.adId || '',
      },
      false,
      deadline
    );
  }

  // Before a channel, an organization or an account is removed, while the
  // ads connection's token still exists: marks every open boost on or
  // through those channels (all of the organization's without ids) with
  // this removal's time, and pauses the ones that may spend, whatever was
  // done to them before. Live boosts an earlier removal could not pause are
  // retried. Best effort, never throws. A boost that could not be paused is
  // logged and sent to the owner alerts with its campaign: for an erased
  // organization that is the only record left. The marker is handed back,
  // to release it when the removal does not happen.
  async pauseLiveBoosts(orgId: string, integrationIds?: string[]) {
    const failed: string[] = [];
    let paused = 0;
    if (!adsInUse()) return { paused, failed, marker: null };
    const marker = new Date(Date.now());
    try {
      // the ones an earlier removal could not pause: retried here, in or out
      // of this removal's channels, and alerted by that removal already
      const earlier = await this._adsRepository
        .unpausedStops(orgId, marker)
        .catch((): Boost[] => []);
      const alerted = new Set(earlier.map((row) => row.id));
      // first: a boost request still running never turns these on
      await this._adsRepository.requestStop(orgId, marker, integrationIds);
      const own = await this._adsRepository.boostsToPause(
        orgId,
        marker,
        marker,
        integrationIds
      );
      const owned = new Set(own.map((row) => row.id));
      const rows = [
        ...own,
        ...earlier.filter((row) => !owned.has(row.id)),
      ].map((row) => ({ row, retry: alerted.has(row.id) }));
      // ten at a time, within one deadline every call keeps to: a removal
      // request waits for this
      const deadline = Date.now() + PAUSE_DEADLINE_MS;
      for (let i = 0; i < rows.length; i += 10) {
        const batch = rows.slice(i, i + 10);
        const results =
          Date.now() < deadline
            ? await Promise.allSettled(
                batch.map(({ row }) => this.pauseRow(orgId, row, deadline))
              )
            : batch.map(() => ({ status: 'rejected' as const }));
        for (const [index, result] of results.entries()) {
          const { row, retry } = batch[index];
          // a failed pause leaves pausedAt empty: the next removal retries it
          await this._adsRepository
            .setPaused(
              row.id,
              result.status === 'fulfilled' ? new Date(Date.now()) : null
            )
            .catch(() => console.error('ads: pause not recorded', row.id));
          if (result.status === 'fulfilled') {
            paused++;
            continue;
          }
          failed.push(row.campaignId!);
          await this.notPaused(orgId, row, !retry);
        }
      }
    } catch (err) {
      console.error('ads: live boosts could not be read before removal', orgId);
    }
    return { paused, failed, marker };
  }

  // a removal that did not happen (refused, or it failed): the boosts it
  // marked may run again. Never throws.
  async releaseStop(orgId: string, marker: Date | null) {
    if (!marker) return;
    await this._adsRepository
      .releaseStop(orgId, marker)
      .catch(() => console.error('ads: stop marker not released', orgId));
  }

  // logged every time, emailed the first time only
  private async notPaused(orgId: string, row: Boost, alert: boolean) {
    const details = {
      organizationId: orgId,
      boostId: row.id,
      adAccountId: row.adAccountId,
      campaignId: row.campaignId!,
      maxTotal: row.maxTotal,
      currency: row.currency,
      endTime: row.endTime,
    };
    console.error(
      'ads: live boost not paused before removal',
      JSON.stringify(details)
    );
    if (alert) {
      await this._ownerAlerts.boostNotPaused(details);
    }
  }
}

// what the Ads view shows of a boost: its live status, or how creating it
// went. "uncertain" means a campaign may exist that PostDelegate could not
// stop or record: the customer checks it on the ad platform.
export const boostView = (
  row: Boost,
  insights?: BoostInsights,
  now = Date.now()
) => {
  const ended = row.endTime.getTime() <= now;
  const stale = row.createdAt.getTime() < now - IN_FLIGHT_MS;
  // still being created: its request turns it on in a moment, a pause now
  // would be undone
  const inFlight = ['creating', 'ready'].includes(row.status) && !stale;
  const status =
    row.status === 'failed'
      ? 'failed'
      : row.status === 'uncertain' || (row.status === 'creating' && stale)
      ? 'uncertain'
      : row.status === 'creating'
      ? 'creating'
      : !insights
      ? ended
        ? 'completed'
        : 'unknown'
      : ended && ['active', 'paused'].includes(insights.status)
      ? 'completed'
      : insights.status;
  return {
    id: row.id,
    adAccountId: row.adAccountId,
    adsIntegrationId: row.adsIntegrationId,
    version: row.updatedAt,
    postId: row.postId,
    objective: row.objective,
    currency: row.currency,
    dailyBudget: row.dailyBudget,
    days: row.days,
    maxTotal: row.maxTotal,
    countries: row.countries,
    specialAdCategories: row.specialAdCategories,
    startTime: row.startTime,
    endTime: row.endTime,
    createdAt: row.createdAt,
    status,
    // pause stays possible whatever the platform said, while a campaign
    // exists that may run; resume only once it started
    canPause: !!row.campaignId && row.status !== 'failed' && !ended && !inFlight,
    canResume:
      row.status === 'created' && !!row.adId && !!row.adSetId && !ended && !row.stopRequestedAt,
    // left unfinished: stopped on the platform and its post freed
    canDiscard:
      !inFlight && ['creating', 'ready', 'uncertain'].includes(row.status),
    error: row.error,
    reviewFeedback: insights?.reviewFeedback || null,
    spend: insights?.spend ?? null,
    impressions: insights?.impressions ?? null,
    reach: insights?.reach ?? null,
    clicks: insights?.clicks ?? null,
  };
};
