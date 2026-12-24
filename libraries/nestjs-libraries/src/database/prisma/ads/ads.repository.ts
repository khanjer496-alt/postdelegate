import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';

const linkSelect = {
  id: true,
  updatedAt: true,
  integrationId: true,
  adsIntegrationId: true,
  adAccountId: true,
  name: true,
  currency: true,
  owner: true,
  beneficiary: true,
  payor: true,
} as const;

const boostSelect = {
  updatedAt: true,
  adSetId: true,
  id: true,
  integrationId: true,
  adsIntegrationId: true,
  postId: true,
  releaseId: true,
  adAccountId: true,
  currency: true,
  objective: true,
  specialAdCategories: true,
  countries: true,
  dailyBudget: true,
  days: true,
  maxTotal: true,
  startTime: true,
  endTime: true,
  campaignId: true,
  adId: true,
  status: true,
  error: true,
  stopRequestedAt: true,
  pausedAt: true,
  createdAt: true,
} as const;

const postSelect = {
  updatedAt: true,
  id: true,
  content: true,
  image: true,
  releaseId: true,
  releaseURL: true,
  settings: true,
  publishDate: true,
} as const;

const published = (orgId: string, integrationId: string) => ({
  organizationId: orgId,
  integrationId,
  state: 'PUBLISHED' as const,
  deletedAt: null,
  parentPostId: null,
  releaseId: { not: null },
});

// a boost that may still run: not failed, and its end has not come
const open = (now: Date) => ({
  status: { in: ['creating', 'ready', 'created', 'uncertain'] },
  endTime: { gt: now },
});

// a boost that may be spending: a campaign exists and its end has not come
const mayRun = (now: Date) => ({
  campaignId: { not: null },
  ...open(now),
});

// on or through these channels (all of the organization's without ids)
const onChannels = (integrationIds?: string[]) =>
  integrationIds
    ? {
        OR: [
          { integrationId: { in: integrationIds } },
          { adsIntegrationId: { in: integrationIds } },
        ],
      }
    : {};

// the slot a boost holds while it may run: a post runs one boost at a time
export const boostSlot = (integrationId: string, postId: string) =>
  `${integrationId}:${postId}`;

// Ad accounts and boosts of the Ads view (PD_FF_ADS). Every query is scoped
// to one organization.
@Injectable()
export class AdsRepository {
  constructor(
    private _link: PrismaRepository<'adAccountLink'>,
    private _boost: PrismaRepository<'adBoost'>,
    private _post: PrismaRepository<'post'>,
    private _integration: PrismaRepository<'integration'>
  ) {}

  links(orgId: string) {
    return this._link.model.adAccountLink.findMany({
      where: { organizationId: orgId },
      select: linkSelect,
    });
  }

  link(orgId: string, integrationId: string) {
    return this._link.model.adAccountLink.findFirst({
      where: { organizationId: orgId, integrationId },
      select: linkSelect,
    });
  }

  // the caller checked that both channels belong to the organization
  saveLink(
    orgId: string,
    integrationId: string,
    data: {
      adsIntegrationId: string;
      adAccountId: string;
      name: string;
      currency: string;
      owner: string;
      beneficiary: string | null;
      payor: string | null;
      linkedById: string;
    }
  ) {
    return this._link.model.adAccountLink.upsert({
      where: { integrationId },
      create: { organizationId: orgId, integrationId, ...data },
      update: data,
      select: linkSelect,
    });
  }

  // the channel's published posts, newest first: only these can be boosted
  publishedPosts(orgId: string, integrationId: string, take: number) {
    return this._post.model.post.findMany({
      where: published(orgId, integrationId),
      select: postSelect,
      orderBy: { publishDate: 'desc' },
      take,
    });
  }

  publishedPost(orgId: string, integrationId: string, postId: string) {
    return this._post.model.post.findFirst({
      where: { id: postId, ...published(orgId, integrationId) },
      select: postSelect,
    });
  }

  // Limit history only. Every boost that can still spend or needs a
  // decision must keep its pause/discard controls, even after 50 retries.
  async boosts(orgId: string, integrationId: string, take: number) {
    const where = { organizationId: orgId, integrationId };
    const [recent, actionable] = await Promise.all([
      this._boost.model.adBoost.findMany({
        where,
        select: boostSelect,
        orderBy: { createdAt: 'desc' },
        take,
      }),
      this._boost.model.adBoost.findMany({
        where: {
          ...where,
          OR: [
            { status: 'created', endTime: { gt: new Date(Date.now()) } },
            { status: { in: ['creating', 'ready', 'uncertain'] } },
          ],
        },
        select: boostSelect,
        orderBy: { createdAt: 'desc' },
      }),
    ]);
    const rows = new Map(recent.map((row) => [row.id, row]));
    for (const row of actionable) rows.set(row.id, row);
    return [...rows.values()];
  }

  getBoost(orgId: string, id: string) {
    return this._boost.model.adBoost.findFirst({
      where: { id, organizationId: orgId },
      select: boostSelect,
    });
  }

  boostByKey(orgId: string, idempotencyKey: string) {
    return this._boost.model.adBoost.findFirst({
      where: { idempotencyKey, organizationId: orgId },
      select: boostSelect,
    });
  }

  // the boosts that may be spending, shown on or run through these channels
  // (all of the organization's without ids)
  liveBoosts(orgId: string, now: Date, integrationIds?: string[]) {
    return this._boost.model.adBoost.findMany({
      where: {
        organizationId: orgId,
        ...mayRun(now),
        ...onChannels(integrationIds),
      },
      select: boostSelect,
    });
  }

  // a removal is coming: marks every open boost on or through these
  // channels, also the ones still being created, so their request never
  // turns them on. The removal's own time is the marker, set whatever an
  // earlier removal set (the channel may have been reconnected and the
  // boost resumed on the platform since): it then pauses what it marked.
  requestStop(orgId: string, now: Date, integrationIds?: string[]) {
    return this._boost.model.adBoost.updateMany({
      where: {
        organizationId: orgId,
        ...open(now),
        ...onChannels(integrationIds),
      },
      data: { stopRequestedAt: now },
    });
  }

  // the live boosts one removal marked (its marker), whatever PostDelegate
  // last did to them: a boost resumed on the platform itself is paused too
  boostsToPause(
    orgId: string,
    now: Date,
    marker: Date,
    integrationIds?: string[]
  ) {
    return this._boost.model.adBoost.findMany({
      where: {
        organizationId: orgId,
        stopRequestedAt: marker,
        ...mayRun(now),
        ...onChannels(integrationIds),
      },
      select: boostSelect,
    });
  }

  // live boosts of the organization a removal marked but could not pause
  // (a failed pause leaves pausedAt empty): retried by the next one
  unpausedStops(orgId: string, now: Date) {
    return this._boost.model.adBoost.findMany({
      where: {
        organizationId: orgId,
        pausedAt: null,
        stopRequestedAt: { not: null },
        ...mayRun(now),
      },
      select: boostSelect,
    });
  }

  // the removal that set this marker did not happen (refused, or it
  // failed): its boosts may run again. One whose channel or ads connection
  // an earlier removal deleted stays stopped (this removal re-marked it).
  async releaseStop(orgId: string, marker: Date) {
    const deleted = await this._integration.model.integration.findMany({
      where: { organizationId: orgId, deletedAt: { not: null } },
      select: { id: true },
    });
    return this._boost.model.adBoost.updateMany({
      where: {
        organizationId: orgId,
        stopRequestedAt: marker,
        integration: { deletedAt: null },
        adsIntegrationId: { notIn: deleted.map(({ id }) => id) },
      },
      data: { stopRequestedAt: null },
    });
  }

  // whether a removal asked the boost to stop (a missing row counts too)
  async stopRequested(id: string) {
    const row = await this._boost.model.adBoost.findUnique({
      where: { id },
      select: { stopRequestedAt: true },
    });
    return !row || !!row.stopRequestedAt;
  }

  // shown in the Ads view: PostDelegate paused it (a date), turned it back
  // on, or could not pause it (null). The platform may say otherwise, so a
  // removal pauses whatever it says; only a failed pause is retried by it
  setPaused(id: string, pausedAt: Date | null) {
    return this._boost.model.adBoost.update({
      where: { id },
      data: { pausedAt },
      select: { id: true },
    });
  }

  // Never overwrite a concurrent pause or a removal's stop marker with
  // a stale acknowledgement from the ad platform.
  recordResume(orgId: string, id: string, updatedAt: Date) {
    return this._boost.model.adBoost.updateMany({
      where: {
        organizationId: orgId,
        id,
        updatedAt,
        status: 'created',
        stopRequestedAt: null,
        endTime: { gt: new Date(Date.now()) },
      },
      data: { pausedAt: null },
    });
  }

  // the campaign exists: its id is saved before anything else is created
  saveCampaign(id: string, campaignId: string) {
    return this._boost.model.adBoost.update({
      where: { id },
      data: { campaignId },
      select: { id: true },
    });
  }

  // frees the post's slot once its boost has ended
  releaseSlot(integrationId: string, postId: string, now: Date) {
    return this._boost.model.adBoost.updateMany({
      where: {
        openSlot: boostSlot(integrationId, postId),
        endTime: { lte: now },
      },
      data: { openSlot: null },
    });
  }

  // 'duplicate' when the confirmation was already sent (a double click),
  // 'busy' when the post already has a boost that may run. The unique slot
  // keeps one boost per post across tabs and team members.
  async claimBoost(
    orgId: string,
    data: Omit<
      Prisma.AdBoostUncheckedCreateInput,
      'organizationId' | 'status' | 'id' | 'openSlot' | 'createdAt' | 'updatedAt'
    >
  ) {
    try {
      return await this._boost.model.adBoost.create({
        data: {
          ...data,
          organizationId: orgId,
          status: 'creating',
          openSlot: boostSlot(data.integrationId, data.postId),
        },
        select: boostSelect,
      });
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        // the same confirmation also holds the same post slot, and either
        // unique index may refuse it first: the key decides
        return (await this.boostByKey(orgId, String(data.idempotencyKey)))
          ? ('duplicate' as const)
          : ('busy' as const);
      }
      throw err;
    }
  }

  finishBoost(
    id: string,
    data:
      | {
          status: 'ready';
          campaignId: string;
          adSetId: string;
          creativeId: string;
          adId: string;
        }
      | { status: 'created' }
      | { status: 'uncertain'; campaignId?: string; error: string }
      | { status: 'failed'; error: string }
  ) {
    return this._boost.model.adBoost.update({
      // ready only from creating, created only from ready: a boost discarded
      // or stopped meanwhile is never marked as running (P2025 instead)
      where:
        data.status === 'ready'
          ? { id, status: 'creating' }
          : data.status === 'created'
          ? { id, status: 'ready' }
          : { id },
      // a boost that never started frees its post right away
      data: {
        ...data,
        ...(data.status === 'failed' ? { openSlot: null } : {}),
      },
      select: boostSelect,
    });
  }
}
