import { BadRequestException } from '@nestjs/common';

// the tool is built with a stub posts service, its modules only need to load
jest.mock('@gitroom/nestjs-libraries/integrations/integration.manager', () => ({
  IntegrationManager: class {},
  socialIntegrationList: [],
}));
jest.mock(
  '@gitroom/nestjs-libraries/database/prisma/integrations/integration.service',
  () => ({ IntegrationService: class {} })
);
jest.mock('@gitroom/nestjs-libraries/database/prisma/posts/posts.service', () => ({
  PostsService: class {},
}));
jest.mock(
  '@gitroom/nestjs-libraries/database/prisma/approvals/approval.policy.service',
  () => ({ ApprovalPolicyService: class {}, ApprovalActor: {} })
);
jest.mock('@gitroom/nestjs-libraries/upload/upload.factory', () => ({
  UploadFactory: { createStorage: () => ({}) },
}));

import { PostPreflightTool } from './post.preflight.tool';

describe('postPreflightTool', () => {
  const channel = (settings: Array<{ key: string; value: any }>) => ({
    integrationId: 'tiktok-1',
    isPremium: false,
    date: '2026-12-07T15:00:00',
    shortLink: false,
    type: 'draft' as const,
    postsAndComments: [{ content: '<p>Hi</p>', attachments: ['https://media.example/a.mp4'] }],
    settings,
  });

  const run = async (posts: any, input: any) => {
    const tool = new PostPreflightTool(posts).run();
    return tool.execute(input, {
      requestContext: new Map([['organization', JSON.stringify({ id: 'org-1' })]]),
    } as any) as any;
  };

  it('checks the settings the save would use outside the composer', async () => {
    const posts = {
      applyOutsideComposerRules: jest.fn().mockResolvedValue([
        { integration: { id: 'tiktok-1' }, settings: { duet: false, content_posting_method: 'UPLOAD' } },
      ]),
      preflightPosts: jest.fn().mockResolvedValue([{ channel: 'tiktok-1', status: 'UNKNOWN', checks: [] }]),
    };
    const result = await run(posts, { socialPost: [channel([{ key: 'duet', value: false }])] });

    expect(posts.applyOutsideComposerRules).toHaveBeenCalledWith('org-1', [
      { integration: { id: 'tiktok-1' }, settings: { duet: false } },
    ]);
    expect(posts.preflightPosts.mock.calls[0][1][0].settings).toEqual({
      duet: false,
      content_posting_method: 'UPLOAD',
    });
    expect(result.output).toEqual([{ channel: 'tiktok-1', status: 'UNKNOWN', checks: [], index: 0 }]);
  });

  it('reports settings the save refuses as invalid, and checks the other posts', async () => {
    const posts = {
      applyOutsideComposerRules: jest
        .fn()
        .mockRejectedValueOnce(new BadRequestException('TikTok: TikTok Direct Post is only available in the PostDelegate composer'))
        .mockImplementation(async (_org: string, list: any[]) => list),
      preflightPosts: jest.fn().mockResolvedValue([{ channel: 'tiktok-1', status: 'UNKNOWN', checks: [] }]),
    };
    const result = await run(posts, {
      socialPost: [
        channel([{ key: 'content_posting_method', value: 'DIRECT_POST' }]),
        channel([{ key: 'content_posting_method', value: 'UPLOAD' }]),
      ],
    });

    expect(result.output[0]).toMatchObject({
      index: 0,
      channel: 'tiktok-1',
      status: 'INVALID',
      checks: [
        {
          field: 'settings',
          status: 'INVALID',
          message: 'TikTok: TikTok Direct Post is only available in the PostDelegate composer',
        },
      ],
    });
    expect(result.output[1]).toMatchObject({ index: 1, status: 'UNKNOWN' });
    expect(posts.preflightPosts).toHaveBeenCalledTimes(1);
  });

  it('ignores a passed __type, the channel decides the network', async () => {
    const posts = {
      applyOutsideComposerRules: jest.fn().mockImplementation(async (_org: string, list: any[]) => list),
      preflightPosts: jest.fn().mockResolvedValue([{ channel: 'tiktok-1', status: 'UNKNOWN', checks: [] }]),
    };
    await run(posts, {
      socialPost: [
        channel([
          { key: '__type', value: 'x' },
          { key: 'content_posting_method', value: 'DIRECT_POST' },
        ]),
      ],
    });

    expect(posts.applyOutsideComposerRules).toHaveBeenCalledWith('org-1', [
      { integration: { id: 'tiktok-1' }, settings: { content_posting_method: 'DIRECT_POST' } },
    ]);
  });

  it('lets other errors through', async () => {
    const posts = {
      applyOutsideComposerRules: jest.fn().mockRejectedValue(new Error('database down')),
      preflightPosts: jest.fn(),
    };
    await expect(run(posts, { socialPost: [channel([])] })).rejects.toThrow('database down');
  });
});
