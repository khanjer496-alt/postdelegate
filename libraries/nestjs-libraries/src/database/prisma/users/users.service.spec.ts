// the real services pull in every social provider, the spec injects fakes
jest.mock('@gitroom/nestjs-libraries/database/prisma/users/users.repository', () => ({ UsersRepository: class {} }));
jest.mock('@gitroom/nestjs-libraries/database/prisma/organizations/organization.repository', () => ({ OrganizationRepository: class {} }));
jest.mock('@gitroom/nestjs-libraries/database/prisma/integrations/integration.repository', () => ({ IntegrationRepository: class {} }));
jest.mock('@gitroom/nestjs-libraries/database/prisma/notifications/notification.service', () => ({ NotificationService: class {} }));
jest.mock('@gitroom/nestjs-libraries/integrations/integration.authorization.lifecycle.service', () => ({ IntegrationAuthorizationLifecycleService: class {} }));

import { UsersService } from '@gitroom/nestjs-libraries/database/prisma/users/users.service';
import { IosErasureQueue, iosReviewIdentity, iosReviewId } from '../erasure/ios-request';

type Member = { id: string; role: 'SUPERADMIN' | 'ADMIN' | 'USER'; disabled?: boolean };

// one workspace the user belongs to, with its whole team
const setup = (members: Member[], name = 'Acme###ent') => {
  const me = members.find((m) => m.id === 'me')!;
  const team = {
    users: members.map((m) => ({ role: m.role, disabled: !!m.disabled, user: { id: m.id } })),
  };
  const organizations = {
    getOrgsByUserId: jest.fn(async () => [
      { id: 'org-A', name, users: [{ role: me.role }], subscription: null },
    ]),
    getTeam: jest.fn(async () => team),
    getActiveTeam: jest.fn(async () => ({
      users: team.users.filter((u) => !u.disabled),
    })),
    deleteTeamMember: jest.fn(async () => ({})),
    deleteOrganization: jest.fn(async () => ({})),
  };
  const users = { deleteAccount: jest.fn(async () => ({})) };
  const integrations = { deleteIntegrationsForAccount: jest.fn(async () => ({})) };
  const lifecycle = { requestOrganizationDeletion: jest.fn(async () => []) };
  const service = new UsersService(
    users as any,
    organizations as any,
    integrations as any,
    {} as any,
    lifecycle as any
  );
  return { service, organizations, users };
};

describe('UsersService.requestIosErasure', () => {
  afterEach(() => jest.restoreAllMocks());

  const fixture = () => {
    const user = {
      id: 'user', email: 'user@example.test', createdAt: new Date(0), providerName: 'APPLE',
      providerId: 'subject', isSuperAdmin: false, activated: true, pictureId: null,
    } as any;
    const scope = {
      ownedIds: ['org'], billingScope: 'plan',
      info: { hasSubscription: true, hasAdditionalMembers: false, sharedWorkspaces: [] },
    };
    const review = {
      id: iosReviewId(user.id), requestedAt: new Date(0).toISOString(), identity: iosReviewIdentity(user),
      userId: user.id, workspaceId: 'org', ownedIds: ['org'], email: user.email, pictureId: null,
      hasSubscription: true, billingScope: 'plan',
    };
    const users = {
      getUserById: jest.fn().mockResolvedValue(user),
      getIosScope: jest.fn().mockResolvedValue(scope),
      deleteAccount: jest.fn(),
    };
    const lifecycle = {
      canRequestOrganizationDeletion: jest.fn().mockResolvedValue(false),
      requestOrganizationDeletion: jest.fn().mockResolvedValue([]),
    };
    const service = new UsersService(users as any, null, null, null, lifecycle as any);
    const approve = { cancel: jest.fn(), revokeApple: jest.fn().mockResolvedValue('complete') };
    const q = IosErasureQueue.prototype;
    const stageReview = jest.spyOn(q, 'stageReview').mockResolvedValue(review);
    const removeReview = jest.spyOn(q, 'removeReview').mockResolvedValue(undefined);
    jest.spyOn(q, 'readReview').mockResolvedValue(review);
    jest.spyOn(q, 'pendingReview').mockResolvedValue(undefined);
    const stage = jest.spyOn(q, 'stage').mockResolvedValue(review);
    const noSideEffects = () => {
      for (const mock of [stage, removeReview, approve.cancel, approve.revokeApple,
        lifecycle.requestOrganizationDeletion, users.deleteAccount]) expect(mock).not.toHaveBeenCalled();
    };
    return { service, user, users, scope, review, lifecycle, approve, stageReview, removeReview, stage, noSideEffects };
  };

  it('requires separate manual consent, accepts an intake and forbids closure while blocked', async () => {
    const s = fixture();
    expect(await s.service.getIosDeleteAccountInfo('user','org')).toMatchObject({ manualReviewRequired: true });
    await expect(s.service.requestIosErasure(s.user, 'org', s.approve.cancel, true)).resolves.toBe('pending-review');
    expect(s.stageReview).toHaveBeenCalledWith(expect.objectContaining({
      userId: 'user', workspaceId: 'org', ownedIds: ['org'], billingScope: 'plan',
    }));
    const result = await s.service.reviewIosErasure(s.review.id, s.approve);
    expect(result.status).toBe('blocked-provider');
    expect(JSON.stringify(result)).not.toContain(s.user.email);
    s.noSideEffects();
  });

  it('fails closed on a queue error, changed consent mode or shared ownership', async () => {
    const s = fixture();
    s.stageReview.mockRejectedValueOnce(new Error('unavailable'));
    await expect(s.service.requestIosErasure(s.user, 'org', s.approve.cancel, true)).rejects.toThrow('unavailable');
    s.lifecycle.canRequestOrganizationDeletion.mockResolvedValue(true);
    expect(await s.service.getIosDeleteAccountInfo('user','org')).toMatchObject({ manualReviewRequired: false });
    await expect(s.service.requestIosErasure(s.user, 'org', s.approve.cancel, true))
      .rejects.toMatchObject({ status: 409, response: { code: 'ERASURE_PROVIDER_NOT_READY' } });
    s.scope.info.hasAdditionalMembers = true;
    await expect(s.service.requestIosErasure(s.user, 'org', s.approve.cancel, true)).rejects.toMatchObject({ status: 400 });
    expect(s.stageReview).toHaveBeenCalledTimes(1);
    s.noSideEffects();
  });

  it('refuses changed accounts, billing, teams or workspaces even after provider recovery', async () => {
    const s = fixture();
    s.lifecycle.canRequestOrganizationDeletion.mockResolvedValue(true);
    const run = () => s.service.reviewIosErasure(s.review.id, s.approve);
    s.users.getUserById.mockResolvedValueOnce({ ...s.user, providerId: 'someone-else' });
    expect((await run()).status).toBe('account-changed-or-closed');
    s.users.getIosScope.mockResolvedValueOnce({ ...s.scope, billingScope: 'new-plan' });
    expect((await run()).status).toBe('scope-changed');
    s.users.getIosScope.mockResolvedValueOnce({ ...s.scope, ownedIds: ['other'] });
    expect((await run()).status).toBe('scope-changed');
    s.scope.info.hasAdditionalMembers = true;
    expect((await run()).status).toBe('scope-changed');
    s.noSideEffects();
  });

  it('defaults to inspection, then promotes with original consent and revokes Apple only after closure', async () => {
    const s = fixture();
    s.lifecycle.canRequestOrganizationDeletion.mockResolvedValue(true);
    expect((await s.service.reviewIosErasure(s.review.id)).status).toBe('ready');
    s.noSideEffects();
    expect(await s.service.reviewIosErasure(s.review.id, s.approve)).toMatchObject({
      status: 'closed-awaiting-erasure', appleRevocation: 'complete', requestedAt: s.review.requestedAt,
    });
    expect(s.stage).toHaveBeenCalledWith(expect.objectContaining({ userId: 'user', ownedIds: ['org'] }), s.review);
    expect(s.approve.cancel).toHaveBeenCalledWith('org');
    expect(s.lifecycle.requestOrganizationDeletion).toHaveBeenCalledWith('org');
    expect(s.users.deleteAccount.mock.invocationCallOrder[0]).toBeLessThan(s.approve.revokeApple.mock.invocationCallOrder[0]);
    expect(s.removeReview).toHaveBeenCalledWith(s.review.id);
  });

  it('still closes ordinary accounts directly without creating manual review work', async () => {
    const s = fixture();
    s.lifecycle.canRequestOrganizationDeletion.mockResolvedValue(true);
    expect(await s.service.requestIosErasure(s.user, 'org', s.approve.cancel)).toBe('requested');
    expect(s.stageReview).not.toHaveBeenCalled();
    expect(s.users.deleteAccount).toHaveBeenCalledTimes(1);
    expect(s.removeReview).not.toHaveBeenCalled();
  });

  it('checks every provider before staging or cancelling even the first plan', async () => {
    const users = {
      getIosScope: jest.fn().mockResolvedValue({ ownedIds: ['a', 'b'], info: { hasAdditionalMembers: false } }),
      deleteAccount: jest.fn(),
    };
    const lifecycle = {
      canRequestOrganizationDeletion: jest.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(false),
      requestOrganizationDeletion: jest.fn(),
    };
    const service = new UsersService(users as any, null, null, null, lifecycle as any);
    const stage = jest.spyOn(IosErasureQueue.prototype, 'stage').mockRejectedValue(new Error('unexpected'));
    const cancel = jest.fn();
    await expect(service.requestIosErasure({ id: 'u' } as any, 'a', cancel)).rejects.toMatchObject({
      status: 409, response: { code: 'ERASURE_PROVIDER_NOT_READY' },
    });
    expect(stage).not.toHaveBeenCalled();
    expect(cancel).not.toHaveBeenCalled();
    expect(lifecycle.requestOrganizationDeletion).not.toHaveBeenCalled();
    expect(users.deleteAccount).not.toHaveBeenCalled();
  });
});

describe('UsersService.deleteAccount', () => {
  it('refuses while the user is the only Super Admin of a workspace others use, naming it', async () => {
    const { service, users, organizations } = setup([
      { id: 'me', role: 'SUPERADMIN' },
      { id: 'teammate', role: 'USER' },
    ]);

    await expect(service.deleteAccount('me')).rejects.toThrow(
      'You own Acme and other people use it. Make another member the owner in Settings → Team, or remove the other members, then delete your account.'
    );
    expect(users.deleteAccount).not.toHaveBeenCalled();
    expect(organizations.deleteOrganization).not.toHaveBeenCalled();
    expect((await service.getDeleteAccountInfo('me')).sharedWorkspaces).toEqual(['Acme']);
  });

  it('deletes a workspace the user is alone in, as before', async () => {
    const { service, users, organizations } = setup([{ id: 'me', role: 'SUPERADMIN' }]);

    await service.deleteAccount('me');
    expect(organizations.deleteOrganization).toHaveBeenCalledWith('org-A');
    expect(users.deleteAccount).toHaveBeenCalledWith('me');
  });

  it('only counts active members (a disabled one does not block)', async () => {
    const { service, users } = setup([
      { id: 'me', role: 'SUPERADMIN' },
      { id: 'old', role: 'USER', disabled: true },
    ]);

    await service.deleteAccount('me');
    expect(users.deleteAccount).toHaveBeenCalledWith('me');
  });

  it('just leaves a workspace that has another Super Admin', async () => {
    const { service, users, organizations } = setup([
      { id: 'me', role: 'SUPERADMIN' },
      { id: 'co-owner', role: 'SUPERADMIN' },
      { id: 'teammate', role: 'USER' },
    ]);

    await service.deleteAccount('me');
    expect(organizations.deleteOrganization).not.toHaveBeenCalled();
    expect(organizations.deleteTeamMember).toHaveBeenCalledWith('org-A', 'me');
    expect(users.deleteAccount).toHaveBeenCalledWith('me');
  });
});

describe('UsersService.updateLastOnline', () => {
  const make = (write: jest.Mock) =>
    new UsersService(
      { updateLastOnline: write } as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any
    );

  it('writes a last activity older than 15 minutes, only if still older', () => {
    const write = jest.fn(async () => ({ count: 1 }));
    make(write).updateLastOnline({
      id: 'u1',
      lastOnline: new Date(Date.now() - 16 * 60 * 1000),
    });
    expect(write).toHaveBeenCalledTimes(1);
    const [id, before] = write.mock.calls[0] as unknown as [string, Date];
    expect(id).toBe('u1');
    expect(Date.now() - before.getTime()).toBeGreaterThanOrEqual(15 * 60 * 1000 - 50);
  });

  it('writes the first visit after signing up, then waits 15 minutes', () => {
    const write = jest.fn(async () => ({ count: 1 }));
    const createdAt = new Date(Date.now() - 5 * 60 * 1000);
    make(write).updateLastOnline({ id: 'u1', createdAt, lastOnline: createdAt });
    expect(write).toHaveBeenCalledTimes(1);
    const [, , signUpUntil] = write.mock.calls[0] as unknown as [string, Date, Date];
    expect(signUpUntil.getTime()).toBe(createdAt.getTime() + 1000);

    make(write).updateLastOnline({
      id: 'u1',
      createdAt,
      lastOnline: new Date(createdAt.getTime() + 30 * 1000),
    });
    expect(write).toHaveBeenCalledTimes(1);
  });

  it('skips a recent one', () => {
    const write = jest.fn(async () => ({ count: 1 }));
    make(write).updateLastOnline({
      id: 'u1',
      lastOnline: new Date(Date.now() - 60 * 1000),
    });
    expect(write).not.toHaveBeenCalled();
  });

  it('never fails or waits on a failed write', async () => {
    const write = jest.fn(() => Promise.reject(new Error('db down')));
    expect(
      make(write).updateLastOnline({ id: 'u1', lastOnline: new Date(0) })
    ).toBeUndefined();
    // the rejection is handled: no unhandled rejection reaches the process
    await new Promise((resolve) => setImmediate(resolve));
    expect(write).toHaveBeenCalledTimes(1);
  });
});
