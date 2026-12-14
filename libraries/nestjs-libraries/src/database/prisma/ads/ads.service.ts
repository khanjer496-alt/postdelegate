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
  AdsAccessError,
  BoostInsights,
} from '@gitroom/nestjs-libraries/integrations/social/social.integrations.interface';
import { BoostPostDto } from '@gitroom/nestjs-libraries/dtos/ads/boost.post.dto';
import { formatMinor } from '@gitroom/helpers/utils/ad.budget';

export const adsEnabled = () =>
  ['on', 'optin'].includes((process.env.PD_FF_ADS || '').trim().toLowerCase());

export const BOOST_POSTS_LIMIT = 20;
export const BOOSTS_LIMIT = 50;
// a boost still "creating" after this long failed half way (a crash); the
// post can be boosted again, the Ads view shows the row as failed
const CREATING_MS = 10 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

type Boost = NonNullable<Awaited<ReturnType<AdsRepository['getBoost']>>>;

// Boosting published posts with the customer's own ad account (PD_FF_ADS).
// The platform calls go through the channel's provider (adAccounts,
// boostPost, adsInsights, setAdStatus), so any provider that implements them
// gets the Ads view. The platform bills the customer's ad account directly,
// PostDelegate never handles the money.
@Injectable()
export class AdsService {
  constructor(
    private _adsRepository: AdsRepository,
    @Inject(forwardRef(() => IntegrationService))
    private _integrationService: IntegrationService,
    private _integrationManager: IntegrationManager
  ) {}

  private provider(integration: Integration) {
    if (integration.type !== 'social') return undefined;
    const provider = this._integrationManager.getSocialIntegration(
      integration.providerIdentifier
    );
    return provider?.adsAvailable === true &&
      provider.adAccounts &&
      provider.boostPost &&
      provider.adsInsights &&
      provider.setAdStatus
      ? provider
      : undefined;
  }

  private async channel(orgId: string, integrationId: string) {
    const integration = await this._integrationService.getIntegrationById(
      orgId,
      integrationId
    );
    const provider =
      integration && isChannelReady(integration)
        ? this.provider(integration)
        : undefined;
    if (!integration || !provider) {
      throw new NotFoundException('Channel not found');
    }
    return { integration, provider };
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

  async channels(orgId: string) {
    const [list, links] = await Promise.all([
      this._integrationService.getIntegrationsList(orgId),
      this._adsRepository.links(orgId),
    ]);
    return list
      .filter((integration) => isChannelReady(integration) && this.provider(integration))
      .map((integration) => ({
        id: integration.id,
        name: integration.name,
        picture: integration.picture,
        identifier: integration.providerIdentifier,
        adAccount:
          links.find((link) => link.integrationId === integration.id) || null,
      }));
  }

  async accounts(orgId: string, integrationId: string) {
    const { integration, provider } = await this.channel(orgId, integrationId);
    return this.platform(() => provider.adAccounts!(integration));
  }

  async selectAccount(orgId: string, integrationId: string, adAccountId: string) {
    const accounts = await this.accounts(orgId, integrationId);
    const account = accounts.find((item) => item.id === adAccountId);
    if (!account) {
      throw new NotFoundException('Ad account not found');
    }
    if (!account.active) {
      throw new BadRequestException(
        "This ad account can't run ads right now. Check it in Meta Ads Manager."
      );
    }
    return this._adsRepository.saveLink(orgId, integrationId, {
      adAccountId: account.id,
      name: account.name,
      currency: account.currency,
    });
  }

  async posts(orgId: string, integrationId: string) {
    await this.channel(orgId, integrationId);
    return this._adsRepository.publishedPosts(orgId, integrationId, BOOST_POSTS_LIMIT);
  }

  // Creates the boost once the customer confirmed the summary. Everything is
  // checked before the row is claimed, the claim (unique idempotency key) is
  // written before any platform call, and the platform objects are created
  // paused and only turned on once all of them exist.
  async boost(
    orgId: string,
    userId: string,
    integrationId: string,
    body: BoostPostDto
  ) {
    const existing = await this._adsRepository.boostByKey(orgId, body.idempotencyKey);
    if (existing) {
      if (existing.integrationId !== integrationId || existing.postId !== body.postId) {
        throw new ConflictException('This boost was already sent for another post');
      }
      // a failed attempt is not repeated with the same confirmation
      if (existing.status === 'failed') {
        throw new BadRequestException(existing.error || 'The boost could not be created');
      }
      return existing;
    }

    if (body.specialAdCategories.includes('politics')) {
      throw new BadRequestException(
        'Ads about social issues, elections or politics need Meta ad authorization and a disclaimer. Create them in Meta Ads Manager.'
      );
    }
    if (body.totalBudget !== body.dailyBudget * body.days) {
      throw new BadRequestException('The total changed, review the boost again');
    }

    const { integration, provider } = await this.channel(orgId, integrationId);
    const link = await this._adsRepository.link(orgId, integrationId);
    if (!link) {
      throw new BadRequestException('Pick the ad account to boost with first');
    }
    if (link.currency !== body.currency) {
      throw new BadRequestException('The currency changed, review the boost again');
    }
    const post = await this._adsRepository.publishedPost(orgId, integrationId, body.postId);
    if (!post?.releaseId) {
      throw new NotFoundException('Only a published post can be boosted');
    }

    // read the account again: it may have been disabled, or its currency or
    // minimum changed since it was picked
    const accounts = await this.platform(() => provider.adAccounts!(integration));
    const account = accounts.find((item) => item.id === link.adAccountId);
    if (!account) {
      throw new BadRequestException(
        'The ad account is no longer available. Pick another one.'
      );
    }
    if (!account.active) {
      throw new BadRequestException(
        "This ad account can't run ads right now. Check it in Meta Ads Manager."
      );
    }
    if (account.currency !== body.currency) {
      throw new BadRequestException('The currency changed, review the boost again');
    }
    if (body.dailyBudget < account.minDailyBudget) {
      throw new BadRequestException(
        `The daily budget is below Meta's minimum of ${formatMinor(
          account.minDailyBudget,
          account.currency
        )} for this ad account`
      );
    }

    const open = await this._adsRepository.openBoost(
      integrationId,
      post.id,
      new Date(Date.now() - CREATING_MS),
      new Date(Date.now())
    );
    if (open) {
      throw new ConflictException(
        open.status === 'creating'
          ? 'This post is already being boosted'
          : 'This post already has a boost running. Wait for it to end to boost it again.'
      );
    }

    const startTime = new Date(Date.now());
    const endTime = new Date(startTime.getTime() + body.days * DAY_MS);
    const claim = await this._adsRepository.claimBoost(orgId, {
      integrationId,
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
    if (!claim) {
      // the same confirmation arrived twice at the same moment
      return this._adsRepository.boostByKey(orgId, body.idempotencyKey);
    }

    try {
      const created = await provider.boostPost!(integration, {
        reference: claim.id,
        adAccountId: account.id,
        postId: post.releaseId,
        objective: body.objective,
        totalBudget: body.totalBudget,
        startTime,
        endTime,
        countries: body.countries,
        specialAdCategories: body.specialAdCategories,
      });
      return await this._adsRepository.finishBoost(claim.id, {
        status: 'created',
        ...created,
      });
    } catch (err) {
      const error = this.platformError(err);
      await this._adsRepository.finishBoost(claim.id, {
        status: 'failed',
        error: String(error.message).slice(0, 500),
      });
      throw error;
    }
  }

  // the channel's boosts with what the platform says about them now; the
  // list still shows when the platform can't be read
  async boosts(orgId: string, integrationId: string) {
    const { integration, provider } = await this.channel(orgId, integrationId);
    const rows = await this._adsRepository.boosts(orgId, integrationId, BOOSTS_LIMIT);
    const live = rows.filter((row) => row.status === 'created' && row.campaignId && row.adId);
    let insights: Record<string, BoostInsights> = {};
    let insightsError: string | null = null;
    if (live.length) {
      try {
        insights = await provider.adsInsights!(
          integration,
          live.map((row) => ({
            adAccountId: row.adAccountId,
            campaignId: row.campaignId!,
            adId: row.adId!,
          }))
        );
      } catch (err) {
        insightsError = this.platformError(err).message;
      }
    }
    return {
      insightsError,
      boosts: rows.map((row) => boostView(row, insights[row.campaignId || ''])),
    };
  }

  async setStatus(orgId: string, id: string, active: boolean) {
    const boost = await this._adsRepository.getBoost(orgId, id);
    if (!boost || boost.status !== 'created' || !boost.campaignId || !boost.adId) {
      throw new NotFoundException('Boost not found');
    }
    if (active && boost.endTime.getTime() <= Date.now()) {
      throw new BadRequestException('This boost has ended');
    }
    const { integration, provider } = await this.channel(orgId, boost.integrationId);
    await this.platform(() =>
      provider.setAdStatus!(
        integration,
        { adAccountId: boost.adAccountId, campaignId: boost.campaignId!, adId: boost.adId! },
        active
      )
    );
    return { active };
  }
}

// what the Ads view shows of a boost: its live status, or how creating it went
export const boostView = (
  row: Boost,
  insights?: BoostInsights,
  now = Date.now()
) => {
  const ended = row.endTime.getTime() <= now;
  const status =
    row.status === 'failed'
      ? 'failed'
      : row.status === 'creating'
      ? row.createdAt.getTime() < now - CREATING_MS
        ? 'failed'
        : 'creating'
      : !insights
      ? 'unknown'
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
    error: row.error,
    reviewFeedback: insights?.reviewFeedback || null,
    spend: insights?.spend ?? null,
    impressions: insights?.impressions ?? null,
    reach: insights?.reach ?? null,
    clicks: insights?.clicks ?? null,
  };
};
