jest.mock('@gitroom/nestjs-libraries/database/prisma/oauth/oauth.service', () => ({
  OAuthService: class {},
}));

import { ConflictException } from '@nestjs/common';
import type { Organization, User } from '@prisma/client';
import type { OAuthService } from '@gitroom/nestjs-libraries/database/prisma/oauth/oauth.service';
import { ApprovedAppsController } from './approved-apps.controller';

describe('ApprovedAppsController workspace scope', () => {
  const user = { id: 'user-1' } as User;
  const organization = { id: 'workspace-1' } as Organization;
  const getApprovedApps = jest.fn(async () => []);
  const controller = new ApprovedAppsController({
    getApprovedApps,
  } as unknown as OAuthService);

  const query = { expectedWorkspaceId: organization.id, expectedUserId: user.id };

  beforeEach(() => {
    getApprovedApps.mockClear();
  });

  it('uses the authenticated user and workspace for a matching request', async () => {
    await expect(
      controller.listWorkspace(user, organization, query)
    ).resolves.toEqual([]);
    expect(getApprovedApps).toHaveBeenCalledWith('user-1', 'workspace-1');
  });

  it.each([
    { ...query, expectedWorkspaceId: 'workspace-2' },
    { ...query, expectedUserId: 'user-2' },
  ])('rejects a stale request before reading any approvals (%j)', async (stale) => {
    await expect(
      controller.listWorkspace(user, organization, stale)
    ).rejects.toThrow(ConflictException);
    expect(getApprovedApps).not.toHaveBeenCalled();
  });
});
