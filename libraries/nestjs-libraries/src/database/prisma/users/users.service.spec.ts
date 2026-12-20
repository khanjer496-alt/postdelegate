// the real services pull in every social provider, the spec injects fakes
jest.mock('@gitroom/nestjs-libraries/database/prisma/users/users.repository', () => ({ UsersRepository: class {} }));
jest.mock('@gitroom/nestjs-libraries/database/prisma/organizations/organization.repository', () => ({ OrganizationRepository: class {} }));
jest.mock('@gitroom/nestjs-libraries/database/prisma/integrations/integration.repository', () => ({ IntegrationRepository: class {} }));
jest.mock('@gitroom/nestjs-libraries/database/prisma/notifications/notification.service', () => ({ NotificationService: class {} }));
jest.mock('@gitroom/nestjs-libraries/integrations/integration.authorization.lifecycle.service', () => ({ IntegrationAuthorizationLifecycleService: class {} }));

import { UsersService } from '@gitroom/nestjs-libraries/database/prisma/users/users.service';
import { IosErasureQueue } from '../erasure/ios-request';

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
