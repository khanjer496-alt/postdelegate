// ships ESM only, which jest does not transform; not under test
jest.mock('@gitroom/nestjs-libraries/integrations/social/nostr.provider', () => ({
  NostrProvider: class {
    identifier = 'nostr';
    name = 'Nostr';
  },
}));

import { BadRequestException } from '@nestjs/common';
import { WaitlistService } from '@gitroom/nestjs-libraries/database/prisma/waitlist/waitlist.service';
import { IntegrationManager } from '@gitroom/nestjs-libraries/integrations/integration.manager';

const make = () => {
  const repo = {
    join: jest.fn(async () => undefined),
    countWaiting: jest.fn(async () => [
      { network: 'instagram', _count: { _all: 12 } },
      { network: 'threads', _count: { _all: 3 } },
    ]),
  };
  return {
    service: new WaitlistService(repo as any, new IntegrationManager()),
    repo,
  };
};

const body = (extra: object = {}) =>
  ({
    email: 'Someone@Example.com ',
    network: 'instagram',
    consent: true,
    source: 'platforms',
    ...extra,
  } as any);

describe('WaitlistService', () => {
  const env = { ...process.env };

  beforeEach(() => {
    process.env.HIDDEN_PROVIDERS = 'instagram, threads,skool,not-a-provider';
    delete process.env.WAITLIST_NETWORKS;
  });

  afterEach(() => {
    process.env = { ...env };
  });

  it('adds a hidden network, with the email trimmed and lowercased', async () => {
    const { service, repo } = make();
    expect(await service.join(body())).toEqual({ ok: true });
    expect(repo.join).toHaveBeenCalledWith(
      'someone@example.com',
      'instagram',
      'platforms'
    );
  });

  it('answers a second join exactly like the first, so nobody can tell who is on the list', async () => {
    const { service, repo } = make();
    const first = await service.join(body());
    const second = await service.join(body({ email: 'someone@example.com' }));
    expect(second).toEqual(first);
    expect(repo.join).toHaveBeenNthCalledWith(
      2,
      'someone@example.com',
      'instagram',
      'platforms'
    );
  });

  it('only takes providers that exist and are hidden right now', async () => {
    const { service, repo } = make();
    // live, not hidden
    await expect(service.join(body({ network: 'facebook' }))).rejects.toThrow(
      BadRequestException
    );
    // hidden but no such provider
    await expect(
      service.join(body({ network: 'not-a-provider' }))
    ).rejects.toThrow(BadRequestException);
    await expect(service.join(body({ network: 'Threads' }))).resolves.toEqual({
      ok: true,
    });
    expect(repo.join).toHaveBeenCalledTimes(1);
    expect(repo.join).toHaveBeenCalledWith(
      'someone@example.com',
      'threads',
      'platforms'
    );
  });

  it('narrows the hidden providers to WAITLIST_NETWORKS when it is set', async () => {
    process.env.WAITLIST_NETWORKS = 'instagram,threads,facebook';
    const { service } = make();
    // hidden for good, not on its way
    await expect(service.join(body({ network: 'skool' }))).rejects.toThrow(
      BadRequestException
    );
    // on the list but live already
    await expect(service.join(body({ network: 'facebook' }))).rejects.toThrow(
      BadRequestException
    );
    await expect(service.join(body())).resolves.toEqual({ ok: true });
    expect(new IntegrationManager().getWaitlistNetworks()).toEqual([
      'instagram',
      'threads',
    ]);
  });

  it('closes the waitlist of a network once it goes live', async () => {
    const { service } = make();
    process.env.HIDDEN_PROVIDERS = 'threads';
    await expect(service.join(body())).rejects.toThrow(BadRequestException);
  });

  it('refuses a bad email or a missing consent, without saving', async () => {
    const { service, repo } = make();
    for (const email of ['', 'nope', 'a@b', `${'a'.repeat(250)}@example.com`]) {
      await expect(service.join(body({ email }))).rejects.toThrow(
        BadRequestException
      );
    }
    await expect(service.join(body({ consent: false }))).rejects.toThrow(
      BadRequestException
    );
    await expect(service.join(body({ consent: 'true' }))).rejects.toThrow(
      BadRequestException
    );
    expect(repo.join).not.toHaveBeenCalled();
  });

  it('counts the people still waiting per network', async () => {
    const { service } = make();
    expect(await service.countWaiting()).toEqual({ instagram: 12, threads: 3 });
  });
});
