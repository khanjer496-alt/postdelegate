import { BadRequestException } from '@nestjs/common';
import { UsersRepository } from '@gitroom/nestjs-libraries/database/prisma/users/users.repository';
import { iosTombstone } from '../erasure/ios-request';

describe('iPhone account closure', () => {
  const me = { userId: 'me', role: 'SUPERADMIN', user: { deletedAt: null }, disabled: false };
  const teammate = { ...me, userId: 'other', role: 'USER', disabled: true };
  const request = {
    id: '8af440bc-7698-476b-86bc-d413c8c31dd1', email: 'me@example.com', userId: 'me',
    workspaceId: 'org', pictureId: null, ownedIds: ['org'], requestedAt: new Date().toISOString(),
  };
  const make = (users = [me]) => {
    const user = { findUnique: jest.fn().mockResolvedValue({ email: request.email }), update: jest.fn() };
    const tx = {
      user, $queryRaw: jest.fn(), organization: { update: jest.fn() },
      userOrganization: {
        findMany: jest.fn().mockResolvedValue([{
          ...me, organizationId: 'org', organization: { name: 'Team###internal', users },
        }]),
        deleteMany: jest.fn(),
      },
      oAuthAuthorization: { deleteMany: jest.fn() },
      contentReport: { updateMany: jest.fn() },
    };
    const repo = new UsersRepository({ model: { user } } as any, {} as any,
      { model: { $transaction: (run: any) => run(tx) } } as any);
    return { tx, repo };
  };

  it('includes disabled teammates, refuses a changed team before any local writes', async () => {
    const { tx, repo } = make([me, teammate]);
    const retireChannels = jest.fn();
    expect((await repo.getIosScope('me', 'org')).info.sharedWorkspaces).toEqual(['Team']);
    await expect(repo.deleteAccount('me', { request, retireChannels })).rejects.toMatchObject({ status: 409 });
    expect(retireChannels).not.toHaveBeenCalled();
    expect(tx.user.update).not.toHaveBeenCalled();
    expect(tx.organization.update).not.toHaveBeenCalled();
  });

  it('leaves active co-owners in place and never scopes a different workspace', async () => {
    const { repo } = make([me, { ...me, userId: 'other' }]);
    expect(await repo.getIosScope('me', 'org')).toMatchObject({ ownedIds: [], info: { sharedWorkspaces: [] } });
    await expect(repo.getIosScope('me', 'other')).rejects.toMatchObject({ status: 409 });
  });

  it('binds the disabled user and exclusive workspace to a single committed request', async () => {
    const { tx, repo } = make();
    const retireChannels = jest.fn();
    await repo.deleteAccount('me', { request, retireChannels });
    expect(retireChannels).toHaveBeenCalledWith(tx, 'org');
    expect(tx.user.update).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: 'me', deletedAt: null, isSuperAdmin: false }),
      data: expect.objectContaining({ email: iosTombstone(request), activated: false, password: null }),
    }));
    expect(tx.userOrganization.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'me', organizationId: { notIn: ['org'] }, organization: { deletedAt: null } },
    });
  });
});

describe('UsersRepository.changePersonal', () => {
  const makeRepo = () => {
    const user = {
      update: jest.fn().mockResolvedValue({}),
      findUnique: jest.fn().mockResolvedValue({ pictureId: 'current-media' }),
    };
    const media = { findFirst: jest.fn() };
    const repo = new UsersRepository(
      { model: { user } } as any,
      { model: { media } } as any,
      {} as any
    );
    return { repo, user, media };
  };
  const dto = (picture?: { id: string }) =>
    ({ fullname: 'John Doe', bio: '', picture } as any);

  it('rejects a picture that is not a media of one of the user organizations', async () => {
    const { repo, user, media } = makeRepo();
    media.findFirst.mockResolvedValue(null);

    await expect(
      repo.changePersonal('user-1', dto({ id: 'foreign-media' }))
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(media.findFirst.mock.calls[0][0].where).toMatchObject({
      id: 'foreign-media',
      deletedAt: null,
      organization: { users: { some: { userId: 'user-1', disabled: false } } },
    });
    expect(user.update).not.toHaveBeenCalled();
  });

  it('connects a picture owned through one of the user organizations', async () => {
    const { repo, user, media } = makeRepo();
    media.findFirst.mockResolvedValue({ id: 'media-1' });

    await repo.changePersonal('user-1', dto({ id: 'media-1' }));

    expect(user.update.mock.calls[0][0].data.picture).toEqual({
      connect: { id: 'media-1' },
    });
  });

  it('keeps the current picture without re-validating it', async () => {
    const { repo, user, media } = makeRepo();

    await repo.changePersonal('user-1', dto({ id: 'current-media' }));

    expect(media.findFirst).not.toHaveBeenCalled();
    expect(user.update.mock.calls[0][0].data.picture).toEqual({
      connect: { id: 'current-media' },
    });
  });

  it('disconnects without a media lookup when no picture is sent', async () => {
    const { repo, user, media } = makeRepo();

    await repo.changePersonal('user-1', dto());

    expect(media.findFirst).not.toHaveBeenCalled();
    expect(user.update.mock.calls[0][0].data.picture).toEqual({
      disconnect: true,
    });
  });
});
