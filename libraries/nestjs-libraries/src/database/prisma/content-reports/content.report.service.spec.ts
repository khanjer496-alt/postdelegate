jest.mock('@gitroom/nestjs-libraries/database/prisma/posts/posts.service', () => ({
  PostsService: class {},
}));
jest.mock('@gitroom/nestjs-libraries/database/prisma/posts/posts.repository', () => ({
  PUBLIC_PREVIEW: '__public_preview__',
}));
jest.mock('./content.report.repository', () => ({
  ContentReportRepository: class {},
}));

import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ContentReportService } from './content.report.service';

const makeService = () => {
  const reports = {
    create: jest.fn().mockResolvedValue({ id: 'report-1' }),
    findPost: jest.fn(),
    findMedia: jest.fn(),
    findMember: jest.fn(),
    findPreviewComment: jest.fn(),
    listOtherMembers: jest.fn(),
    list: jest.fn(),
    updateStatus: jest.fn(),
  };
  const posts = { getPostsRecursively: jest.fn().mockResolvedValue([]) };
  return {
    reports,
    posts,
    service: new ContentReportService(reports as any, posts as any),
  };
};

describe('content reporting', () => {
  it.each([
    ['POST', 'findPost'],
    ['MEDIA', 'findMedia'],
    ['USER', 'findMember'],
  ] as const)('scopes %s lookup to the authenticated workspace', async (targetType, method) => {
    const { service, reports } = makeService();
    const body = { targetType, targetId: 'target-1', reason: 'ABUSE' } as const;

    await expect(
      service.reportWorkspace('org-1', 'reporter-1', body)
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(reports[method]).toHaveBeenCalledWith('org-1', 'target-1');
    expect(reports.create).not.toHaveBeenCalled();

    reports[method].mockResolvedValueOnce({ id: 'target-1' });
    await expect(service.reportWorkspace('org-1', 'reporter-1', body))
      .resolves.toEqual({ id: 'report-1' });
    expect(reports.create).toHaveBeenCalledWith(expect.objectContaining({
      organization: { connect: { id: 'org-1', deletedAt: null } },
      reporter: { connect: { id: 'reporter-1', deletedAt: null } },
      ...(targetType === 'USER'
        ? { targetUser: { connect: { id: 'target-1', deletedAt: null } } }
        : { targetId: 'target-1' }),
    }));
    if (targetType === 'USER') {
      expect(reports.create.mock.calls[0][0]).not.toHaveProperty('targetId');
    }
  });

  it('uses reporter-provided detail and source for AI with no content snapshot', async () => {
    const { service, reports } = makeService();
    const body = {
      targetType: 'AI_OUTPUT',
      source: 'STUDIO',
      reason: 'UNSAFE',
      details: '  The caption asks for a password.  ',
      prompt: 'private prompt',
      output: 'private output',
      url: 'https://example.com/private/',
    } as const;
    await service.reportWorkspace('org-1', 'reporter-1', body);
    expect(reports.create).toHaveBeenCalledWith({
      organization: { connect: { id: 'org-1', deletedAt: null } },
      reporter: { connect: { id: 'reporter-1', deletedAt: null } },
      targetType: 'AI_OUTPUT',
      source: 'STUDIO',
      reason: 'UNSAFE',
      details: 'The caption asks for a password.',
    });
  });

  it('rejects AI reports that lack source or carry an identifier', async () => {
    const { service, reports } = makeService();
    const body = { targetType: 'AI_OUTPUT', reason: 'UNSAFE' } as const;
    await expect(
      service.reportWorkspace('org-1', 'reporter-1', body)
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.reportWorkspace('org-1', 'reporter-1', {
        ...body,
        source: 'AGENT',
        targetId: 'private-thread-id',
      })
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(reports.create).not.toHaveBeenCalled();
  });

  it.each([undefined, '', '   '])(
    'requires a nonempty description for an AI report (%p)',
    async (details) => {
      const { service, reports } = makeService();
      await expect(
        service.reportWorkspace('org-1', 'reporter-1', {
          targetType: 'AI_OUTPUT',
          source: 'AGENT',
          reason: 'UNSAFE',
          details,
        })
      ).rejects.toThrow('Describe what was wrong with the AI output');
      expect(reports.create).not.toHaveBeenCalled();
    }
  );

  it('honors the preview link and defaults a post report to its root', async () => {
    const { service, posts, reports } = makeService();
    const body = { targetType: 'PREVIEW_POST', reason: 'SPAM' } as const;
    await expect(service.reportPreview('post-1', body)).rejects.toBeInstanceOf(NotFoundException);
    expect(reports.create).not.toHaveBeenCalled();

    posts.getPostsRecursively.mockResolvedValue([
      { id: 'post-1', organizationId: 'org-1' },
      { id: 'post-2', organizationId: 'org-1' },
    ]);
    await expect(
      service.reportPreview('post-1', { ...body, targetId: 'post-foreign' })
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.reportPreview('post-1', body)).resolves.toEqual({ id: 'report-1' });
    expect(posts.getPostsRecursively).toHaveBeenCalledWith('post-1', false, '__public_preview__');
    expect(reports.create).toHaveBeenCalledWith({
      organization: { connect: { id: 'org-1', deletedAt: null } },
      previewId: 'post-1',
      targetType: 'PREVIEW_POST',
      targetId: 'post-1',
      reason: 'SPAM',
      details: null,
    });
  });

  it.each(['PREVIEW_COMMENT', 'PREVIEW_USER'] as const)(
    '%s derives its subject only from a visible comment in the preview',
    async (targetType) => {
      const { service, posts, reports } = makeService();
      posts.getPostsRecursively.mockResolvedValue([
        { id: 'post-1', organizationId: 'org-1' },
        { id: 'post-2', organizationId: 'org-1' },
        { id: 'post-foreign', organizationId: 'org-2' },
      ]);
      await expect(
        service.reportPreview('post-1', { targetType, reason: 'ABUSE' })
      ).rejects.toBeInstanceOf(BadRequestException);
      const body = { targetType, targetId: 'comment-1', reason: 'ABUSE' } as const;
      await expect(service.reportPreview('post-1', body)).rejects.toBeInstanceOf(NotFoundException);
      expect(reports.findPreviewComment).toHaveBeenCalledWith('org-1', ['post-1', 'post-2'], 'comment-1');
      expect(reports.create).not.toHaveBeenCalled();

      reports.findPreviewComment.mockResolvedValue({ id: 'comment-1', displayName: 'Guest' });
      await service.reportPreview('post-1', body);
      expect(reports.create).toHaveBeenCalledWith({
        organization: { connect: { id: 'org-1', deletedAt: null } },
        previewId: 'post-1',
        targetType,
        targetId: 'comment-1',
        reason: 'ABUSE',
        details: null,
      });
    }
  );

  it('only returns member names and IDs', async () => {
    const { service, reports } = makeService();
    reports.listOtherMembers.mockResolvedValue([
      { user: { id: 'user-2', name: 'First', lastName: 'Last', email: 'private' } },
    ]);
    await expect(service.listOtherMembers('org-1', 'user-1')).resolves.toEqual({
      members: [{ id: 'user-2', name: 'First Last' }],
    });
    expect(reports.listOtherMembers).toHaveBeenCalledWith('org-1', 'user-1');
  });
});
