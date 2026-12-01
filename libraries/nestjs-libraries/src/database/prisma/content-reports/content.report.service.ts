import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  CreateContentReportDto,
  CreatePreviewReportDto,
  UpdateContentReportStatusDto,
} from '@gitroom/nestjs-libraries/dtos/content-reports/content.report.dto';
import { PUBLIC_PREVIEW } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.repository';
import { PostsService } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.service';
import { ContentReportRepository } from './content.report.repository';

const PAGE_SIZE = 20;

@Injectable()
export class ContentReportService {
  constructor(
    private _reports: ContentReportRepository,
    private _posts: PostsService
  ) {}

  async reportWorkspace(
    organizationId: string,
    reporterId: string,
    body: CreateContentReportDto
  ) {
    const { targetType, targetId, source, reason } = body;
    const details = body.details?.trim() || null;
    const organization = { connect: { id: organizationId, deletedAt: null } };
    const reporter = { connect: { id: reporterId, deletedAt: null } };
    if (targetType === 'AI_OUTPUT') {
      if (!source || targetId) {
        throw new BadRequestException('Choose the AI source for this report');
      }
      if (!details) {
        throw new BadRequestException('Describe what was wrong with the AI output');
      }
      return this.create({
        organization,
        reporter,
        targetType,
        source,
        reason,
        details,
      });
    }

    if (!targetId || source) {
      throw new BadRequestException('Choose the content to report');
    }

    const target = await this.findWorkspaceTarget(
      organizationId,
      targetType,
      targetId
    );
    if (!target) {
      throw new NotFoundException('Content not found');
    }

    return this.create({
      organization,
      reporter,
      targetType,
      ...(targetType === 'USER'
        ? { targetUser: { connect: { id: targetId, deletedAt: null } } }
        : { targetId }),
      reason,
      details,
    });
  }

  private findWorkspaceTarget(
    organizationId: string,
    type: Exclude<CreateContentReportDto['targetType'], 'AI_OUTPUT'>,
    id: string
  ) {
    switch (type) {
      case 'POST':
        return this._reports.findPost(organizationId, id);
      case 'MEDIA':
        return this._reports.findMedia(organizationId, id);
      case 'USER':
        return this._reports.findMember(organizationId, id);
    }
  }

  async reportPreview(previewId: string, body: CreatePreviewReportDto) {
    const posts = await this._posts.getPostsRecursively(
      previewId,
      false,
      PUBLIC_PREVIEW
    );
    const first = posts[0];
    if (!first) {
      throw new NotFoundException('Content not found');
    }
    const { organizationId } = first;
    const postIds = posts
      .filter((post) => post.organizationId === organizationId)
      .map((post) => post.id);
    const { targetType, reason } = body;
    const targetId =
      body.targetId ?? (targetType === 'PREVIEW_POST' ? first.id : undefined);

    if (!targetId) {
      throw new BadRequestException('Choose the comment to report');
    }

    const visible =
      targetType === 'PREVIEW_POST'
        ? postIds.includes(targetId)
        : await this._reports.findPreviewComment(
            organizationId,
            postIds,
            targetId
          );
    if (!visible) {
      throw new NotFoundException('Content not found');
    }

    return this.create({
      organization: { connect: { id: organizationId, deletedAt: null } },
      previewId,
      targetType,
      targetId,
      reason,
      details: body.details?.trim() || null,
    });
  }

  private async create(data: Prisma.ContentReportCreateInput) {
    try {
      return await this._reports.create(data);
    } catch (error) {
      // An organization or member could have disappeared since validation.
      if ((error as { code?: string })?.code === 'P2025') {
        throw new NotFoundException('Content not found');
      }
      throw error;
    }
  }

  async listOtherMembers(organizationId: string, reporterId: string) {
    const members = await this._reports.listOtherMembers(
      organizationId,
      reporterId
    );
    return {
      members: members.map(({ user }) => ({
        id: user.id,
        name: [user.name, user.lastName].filter(Boolean).join(' ').trim(),
      })),
    };
  }

  list(page = 0) {
    return this._reports.list(page, PAGE_SIZE);
  }

  async updateStatus(id: string, status: UpdateContentReportStatusDto['status']) {
    const { count } = await this._reports.updateStatus(id, status);
    if (!count) {
      throw new NotFoundException('Report not found');
    }
    return { id, status };
  }
}
