import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';

const linkSelect = {
  integrationId: true,
  adsIntegrationId: true,
  adAccountId: true,
  name: true,
  currency: true,
} as const;

const boostSelect = {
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
  createdAt: true,
} as const;

const postSelect = {
  id: true,
  content: true,
  image: true,
  releaseId: true,
  releaseURL: true,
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
    private _post: PrismaRepository<'post'>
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

  boosts(orgId: string, integrationId: string, take: number) {
    return this._boost.model.adBoost.findMany({
      where: { organizationId: orgId, integrationId },
      select: boostSelect,
      orderBy: { createdAt: 'desc' },
      take,
    });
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
        return String(err.meta?.target).includes('openSlot')
          ? ('busy' as const)
          : ('duplicate' as const);
      }
      throw err;
    }
  }

  finishBoost(
    id: string,
    data:
      | {
          status: 'created';
          campaignId: string;
          adSetId: string;
          creativeId: string;
          adId: string;
        }
      | { status: 'uncertain'; campaignId?: string; error: string }
      | { status: 'failed'; error: string }
  ) {
    return this._boost.model.adBoost.update({
      where: { id },
      // a boost that never started frees its post right away
      data: {
        ...data,
        ...(data.status === 'failed' ? { openSlot: null } : {}),
      },
      select: boostSelect,
    });
  }
}
