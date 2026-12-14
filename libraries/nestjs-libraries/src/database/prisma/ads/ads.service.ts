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
import { Integration } from '@prisma/client';
import { AdsRepository } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.repository';
import { IntegrationService } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.service';
import { IntegrationManager } from '@gitroom/nestjs-libraries/integrations/integration.manager';
import { isChannelReady } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.state';
import {
  AdAccount,
  AdObjective,
  AdsAccessError,
  BoostInsights,
  BoostPartialError,
} from '@gitroom/nestjs-libraries/integrations/social/social.integrations.interface';
import { BoostPostDto } from '@gitroom/nestjs-libraries/dtos/ads/boost.post.dto';
import { formatMinor } from '@gitroom/helpers/utils/ad.budget';

export const adsEnabled = () =>
  ['on', 'optin'].includes((process.env.PD_FF_ADS || '').trim().toLowerCase());

export const BOOST_POSTS_LIMIT = 20;
export const BOOSTS_LIMIT = 50;
// a boost still "creating" after this long stopped half way (a crash): a
// campaign may exist, the Ads view asks to check it on the ad platform. The
// platform calls of one boost time out well before.
const CREATING_MS = 10 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const ACCOUNT_INACTIVE =
  "This ad account can't run ads right now. Check it on your ad platform.";

type Boost = NonNullable<Awaited<ReturnType<AdsRepository['getBoost']>>>;

// Boosting published posts with the customer's own ad account (PD_FF_ADS).
// A channel whose provider has an adsNetwork can be boosted through an "ads
// connection": a channel whose provider manages ad accounts (adAccounts,
// boostPost, adsInsights, setAdStatus) and boosts that network. The platform
// bills the customer's ad account directly, PostDelegate never handles the
// money.
@Injectable()
export class AdsService {
  constructor(
    private _adsRepository: AdsRepository,
    @Inject(forwardRef(() => IntegrationService))
    private _integrationService: IntegrationService,
    private _integrationManager: IntegrationManager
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
  private async adsConnections(orgId: string, channel: Integration, network: string) {
    const list = await this._integrationService.getIntegrationsList(orgId);
    return list
      .filter(
        (integration) =>
          isChannelReady(integration) &&
          this.adsProvider(integration)?.boostsNetworks?.[network]
      )
      .sort((a, b) => Number(b.id === channel.id) - Number(a.id === channel.id));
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

  // the channels whose posts can be boosted, with the objectives they allow
  // and the ad account picked for them
  async channels(orgId: string) {
    const [list, links] = await Promise.all([
      this._integrationService.getIntegrationsList(orgId),
      this._adsRepository.links(orgId),
    ]);
    const connections = list.filter(
      (integration) =>
        isChannelReady(integration) && this.adsProvider(integration)
    );
    return list.flatMap((integration) => {
      const network = this.network(integration);
      if (!network || !isChannelReady(integration)) return [];
      const objectives = [
        ...new Set(
          connections.flatMap(
            (connection) =>
              this.adsProvider(connection)?.boostsNetworks?.[network] || []
          )
        ),
      ];
      if (!objectives.length) return [];
      return [
        {
          id: integration.id,
          name: integration.name,
          picture: integration.picture,
          identifier: integration.providerIdentifier,
          objectives,
          adAccount:
            links.find((link) => link.integrationId === integration.id) ||
            null,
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
            adsIntegrationId: connection.id,
            connection: connection.name,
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

  async selectAccount(
    orgId: string,
    integrationId: string,
    adsIntegrationId: string,
    adAccountId: string
  ) {
    const accounts = await this.accounts(orgId, integrationId);
    const account = accounts.find(
      (item) =>
        item.id === adAccountId && item.adsIntegrationId === adsIntegrationId
    );
    if (!account) {
      throw new NotFoundException('Ad account not found');
    }
    if (!account.active) {
      throw new BadRequestException(ACCOUNT_INACTIVE);
    }
    return this._adsRepository.saveLink(orgId, integrationId, {
      adsIntegrationId,
      adAccountId: account.id,
      name: account.name,
      currency: account.currency,
    });
  }

  async posts(orgId: string, integrationId: string) {
    await this.channel(orgId, integrationId);
    return this._adsRepository.publishedPosts(
      orgId,
      integrationId,
      BOOST_POSTS_LIMIT
    );
  }

  // Creates the boost once the customer confirmed the summary. Everything is
  // checked before the row is claimed, the claim (unique idempotency key, one
  // open slot per post) is written before any platform call, and the
  // platform objects are created paused and only turned on once all exist.
  async boost(
    orgId: string,
    userId: string,
    integrationId: string,
    body: BoostPostDto
  ) {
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
    if (!provider.boostsNetworks?.[network]?.includes(body.objective as AdObjective)) {
      throw new BadRequestException(
        'This objective is not available for this post'
      );
    }
    const post = await this._adsRepository.publishedPost(
      orgId,
      integrationId,
      body.postId
    );
    if (!post?.releaseId) {
      throw new NotFoundException('Only a published post can be boosted');
    }

    // read the account again: it may have been disabled, or its currency or
    // minimum changed since it was picked
    const accounts = await this.platform(() => provider.adAccounts!(ads));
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
    if (body.dailyBudget < account.minDailyBudget) {
      throw new BadRequestException(
        `The daily budget is below the minimum of ${formatMinor(
          account.minDailyBudget,
          account.currency
        )} for this ad account`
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
      });
    } catch (err) {
      const error = this.platformError(err);
      await this._adsRepository.finishBoost(
        claim.id,
        err instanceof BoostPartialError
          ? {
              status: 'uncertain',
              campaignId: err.campaignId,
              error: String(error.message).slice(0, 500),
            }
          : { status: 'failed', error: String(error.message).slice(0, 500) }
      );
      throw error;
    }

    // the boost runs from here: a failure to record it must not read as
    // "not created". The row keeps the post's slot until the boost ends.
    try {
      return boostView(
        await this._adsRepository.finishBoost(claim.id, {
          status: 'created',
          ...created,
        })
      );
    } catch (err) {
      console.error('ads: boost created but not recorded', claim.id, created);
      throw new HttpException(
        'The boost was created, but PostDelegate could not save it. Manage it on your ad platform.',
        HttpStatus.INTERNAL_SERVER_ERROR
      );
    }
  }

  // the answer to a confirmation that was already sent
  private repeated(row: Boost, integrationId: string, body: BoostPostDto) {
    if (row.integrationId !== integrationId || row.postId !== body.postId) {
      throw new ConflictException(
        'This boost was already sent for another post'
      );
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
      (row) => row.status === 'created' && row.campaignId && row.adId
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
        Object.assign(
          insights,
          await provider.adsInsights!(
            ads,
            live
              .filter((row) => row.adsIntegrationId === adsIntegrationId)
              .map((row) => ({
                adAccountId: row.adAccountId,
                campaignId: row.campaignId!,
                adId: row.adId!,
              }))
          )
        );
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

  async setStatus(orgId: string, id: string, active: boolean) {
    const boost = await this._adsRepository.getBoost(orgId, id);
    if (
      !boost ||
      boost.status !== 'created' ||
      !boost.campaignId ||
      !boost.adId
    ) {
      throw new NotFoundException('Boost not found');
    }
    if (active && boost.endTime.getTime() <= Date.now()) {
      throw new BadRequestException('This boost has ended');
    }
    const { integration, provider } = await this.adsConnection(
      orgId,
      boost.adsIntegrationId,
      false
    );
    await this.platform(() =>
      provider.setAdStatus!(
        integration,
        {
          adAccountId: boost.adAccountId,
          campaignId: boost.campaignId!,
          adId: boost.adId!,
        },
        active
      )
    );
    return { active };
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
  const status =
    row.status === 'failed'
      ? 'failed'
      : row.status === 'uncertain'
      ? 'uncertain'
      : row.status === 'creating'
      ? row.createdAt.getTime() < now - CREATING_MS
        ? 'uncertain'
        : 'creating'
      : !insights
      ? ended
        ? 'completed'
        : 'unknown'
      : ended && ['active', 'paused'].includes(insights.status)
      ? 'completed'
      : insights.status;
  return {
    id: row.id,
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
    // pause stays possible whatever the platform said, while the boost may run
    canPause: row.status === 'created' && !ended,
    error: row.error,
    reviewFeedback: insights?.reviewFeedback || null,
    spend: insights?.spend ?? null,
    impressions: insights?.impressions ?? null,
    reach: insights?.reach ?? null,
    clicks: insights?.clicks ?? null,
  };
};
