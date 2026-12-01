import { Injectable } from '@nestjs/common';
import type { ContentReportStatus, Prisma } from '@prisma/client';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';

const activeWorkspace = { organization: { deletedAt: null } } as const;

@Injectable()
export class ContentReportRepository {
  constructor(
    private _db: PrismaRepository<
      'contentReport' | 'post' | 'media' | 'userOrganization' | 'comments'
    >
  ) {}

  findPost(organizationId: string, id: string) {
    return this._db.model.post.findFirst({
      where: { id, organizationId, deletedAt: null },
      select: { id: true },
    });
  }

  findMedia(organizationId: string, id: string) {
    return this._db.model.media.findFirst({
      where: { id, organizationId, deletedAt: null },
      select: { id: true },
    });
  }

  findMember(organizationId: string, userId: string) {
    return this._db.model.userOrganization.findFirst({
      where: {
        organizationId,
        userId,
        disabled: false,
        user: { deletedAt: null },
      },
      select: { userId: true },
    });
  }

  listOtherMembers(organizationId: string, reporterId: string) {
    return this._db.model.userOrganization.findMany({
      where: {
        organizationId,
        userId: { not: reporterId },
        disabled: false,
        user: { deletedAt: null },
        ...activeWorkspace,
      },
      orderBy: [{ user: { name: 'asc' } }, { userId: 'asc' }],
      select: { user: { select: { id: true, name: true, lastName: true } } },
    });
  }

  findPreviewComment(organizationId: string, postIds: string[], id: string) {
    return this._db.model.comments.findFirst({
      where: { id, organizationId, postId: { in: postIds }, deletedAt: null },
      select: { id: true },
    });
  }

  create(data: Prisma.ContentReportCreateInput) {
    return this._db.model.contentReport.create({
      data,
      select: { id: true },
    });
  }

  async list(page: number, limit: number) {
    const [records, total] = await Promise.all([
      this._db.model.contentReport.findMany({
        where: activeWorkspace,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: limit,
        skip: page * limit,
        select: {
          id: true,
          organizationId: true,
          targetType: true,
          targetId: true,
          targetUserId: true,
          previewId: true,
          source: true,
          reason: true,
          details: true,
          status: true,
          createdAt: true,
          updatedAt: true,
        },
      }),
      this._db.model.contentReport.count({ where: activeWorkspace }),
    ]);

    return {
      reports: records.map(({ targetUserId, targetId, ...record }) => ({
        ...record,
        targetId: targetUserId ?? targetId,
      })),
      total,
    };
  }

  updateStatus(id: string, status: ContentReportStatus) {
    return this._db.model.contentReport.updateMany({
      where: { id, ...activeWorkspace },
      data: { status },
    });
  }
}
