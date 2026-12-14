import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';

const boostSelect = {
  id: true,
  integrationId: true,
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
      select: { integrationId: true, adAccountId: true, name: true, currency: true },
    });
  }

  link(orgId: string, integrationId: string) {
    return this._link.model.adAccountLink.findFirst({
      where: { organizationId: orgId, integrationId },
      select: { integrationId: true, adAccountId: true, name: true, currency: true },
    });
  }

  // the caller checked that the channel belongs to the organization
  saveLink(
    orgId: string,
    integrationId: string,
    data: { adAccountId: string; name: string; currency: string }
  ) {
    return this._link.model.adAccountLink.upsert({
      where: { integrationId },
      create: { organizationId: orgId, integrationId, ...data },
      update: data,
      select: { integrationId: true, adAccountId: true, name: true, currency: true },
    });
  }

  // the channel's published posts, newest first: only these can be boosted
  publishedPosts(orgId: string, integrationId: string, take: number) {
    return this._post.model.post.findMany({
      where: {
        organizationId: orgId,
        integrationId,
        state: 'PUBLISHED',
        deletedAt: null,
        parentPostId: null,
        releaseId: { not: null },
      },
      select: {
        id: true,
        content: true,
        image: true,
        releaseURL: true,
        publishDate: true,
      },
      orderBy: { publishDate: 'desc' },
      take,
    });
  }

  publishedPost(orgId: string, integrationId: string, postId: string) {
    return this._post.model.post.findFirst({
      where: {
        id: postId,
        organizationId: orgId,
        integrationId,
        state: 'PUBLISHED',
        deletedAt: null,
        parentPostId: null,
        releaseId: { not: null },
      },
      select: { id: true, releaseId: true },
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

  // a boost of the post that is still being created, or created and not
  // ended yet: a post runs one boost at a time
  openBoost(integrationId: string, postId: string, creatingSince: Date, now: Date) {
    return this._boost.model.adBoost.findFirst({
      where: {
        integrationId,
        postId,
        OR: [
          { status: 'creating', createdAt: { gte: creatingSince } },
          { status: 'created', endTime: { gt: now } },
        ],
      },
      select: { id: true, status: true, endTime: true },
    });
  }

  // null when a boost with this key already exists (a double click)
  async claimBoost(
    orgId: string,
    data: Omit<
      Prisma.AdBoostUncheckedCreateInput,
      'organizationId' | 'status' | 'id' | 'createdAt' | 'updatedAt'
    >
  ) {
    try {
      return await this._boost.model.adBoost.create({
        data: { ...data, organizationId: orgId, status: 'creating' },
        select: boostSelect,
      });
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        return null;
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
      | { status: 'failed'; error: string }
  ) {
    return this._boost.model.adBoost.update({
      where: { id },
      data,
      select: boostSelect,
    });
  }
}
