import { ForbiddenException } from '@nestjs/common';

jest.mock('@gitroom/nestjs-libraries/database/prisma/posts/posts.draft.spread.service', () => ({
  PostsDraftSpreadService: class {},
}));
jest.mock('@gitroom/nestjs-libraries/database/prisma/approvals/approval.policy.service', () => ({
  userActor: (user: { id: string }) => ({ type: 'user', userId: user.id }),
}));
jest.mock('@gitroom/backend/services/auth/permissions/permissions.service', () => ({
  PermissionsService: class {},
}));

import { PostsDraftSpreadController } from './posts.draft.spread.controller';

describe('Calendar draft spread confirmation workspace', () => {
  const workspace = { id: 'workspace', createdAt: new Date(0) } as any;
  const user = { id: 'member' } as any;
  const body = { postIds: ['draft'], workspaceKey: 'b'.repeat(64) };
  const makeController = () => {
    const preview = jest.fn().mockResolvedValue([]);
    const spread = jest.fn().mockResolvedValue([{ id: 'draft', status: 'in_review' }]);
    const remainingPostsThisMonth = jest.fn().mockResolvedValue(3);
    const controller = new PostsDraftSpreadController(
      { preview, spread, workspaceKey: () => body.workspaceKey } as any,
      { remainingPostsThisMonth } as any
    );
    return { controller, preview, spread, remainingPostsThisMonth };
  };

  it('rejects a link from another workspace before reading drafts or checking quota', async () => {
    const { controller, preview, spread, remainingPostsThisMonth } = makeController();
    const mismatched = { ...body, workspaceKey: 'c'.repeat(64) };
    await expect(controller.preview(workspace, mismatched)).resolves.toEqual({
      workspaceMismatch: true, drafts: [],
    });
    await expect(controller.spread(workspace, user, mismatched)).rejects.toBeInstanceOf(
      ForbiddenException
    );
    expect(preview).not.toHaveBeenCalled();
    expect(remainingPostsThisMonth).not.toHaveBeenCalled();
    expect(spread).not.toHaveBeenCalled();
  });

  it('uses the actual dashboard user and plan when the person confirms the spread', async () => {
    const { controller, preview, spread, remainingPostsThisMonth } = makeController();
    await controller.preview(workspace, body);
    expect(preview).toHaveBeenCalledWith('workspace', ['draft']);
    expect(spread).not.toHaveBeenCalled();
    expect(remainingPostsThisMonth).not.toHaveBeenCalled();

    await expect(controller.spread(workspace, user, body)).resolves.toEqual({
      posts: [{ id: 'draft', status: 'in_review' }],
    });
    expect(spread).toHaveBeenCalledWith(
      'workspace', body, { type: 'user', userId: 'member' }, 3
    );
  });
});
