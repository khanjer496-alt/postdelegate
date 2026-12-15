// the service pulls in heavy modules that are not under test
jest.mock('@gitroom/nestjs-libraries/integrations/integration.manager', () => ({
  IntegrationManager: class {},
}));
jest.mock(
  '@gitroom/nestjs-libraries/integrations/refresh.integration.service',
  () => ({ RefreshIntegrationService: class {} })
);
jest.mock(
  '@gitroom/nestjs-libraries/integrations/integration.authorization.lifecycle.service',
  () => ({ IntegrationAuthorizationLifecycleService: class {} })
);
jest.mock(
  '@gitroom/nestjs-libraries/database/prisma/integrations/integration.repository',
  () => ({ IntegrationRepository: class {}, isOwnedIntegrationPicture: () => false })
);
jest.mock(
  '@gitroom/nestjs-libraries/database/prisma/autopost/autopost.repository',
  () => ({ AutopostRepository: class {} })
);
jest.mock(
  '@gitroom/nestjs-libraries/database/prisma/notifications/notification.service',
  () => ({ NotificationService: class {} })
);
jest.mock('@gitroom/nestjs-libraries/upload/upload.factory', () => ({
  UploadFactory: { createStorage: () => ({}) },
}));
jest.mock('nestjs-temporal-core', () => ({ TemporalService: class {} }));
jest.mock('@gitroom/nestjs-libraries/redis/redis.service', () => ({
  ioRedis: { get: jest.fn(), set: jest.fn() },
}));


import { IntegrationService } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.service';

// MeasurementService never throws; these flows only need it to answer
const measurement = {
  channelConnected: jest.fn(async () => undefined),
};

const makeService = (
  existing: { providerIdentifier: string; deletedAt?: Date } | null
) => {
  const repository = {
    getIntegrationByInternalIdWithDeleted: jest
      .fn()
      .mockResolvedValue(
        existing && { id: 'int-old', name: 'Brand', deletedAt: null, ...existing }
      ),
    retireDeletedIntegration: jest.fn().mockResolvedValue({ count: 1 }),
  };
  const service = new IntegrationService(
    repository as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    measurement as any
  );
  return Object.assign(service, { repository });
};

describe('IntegrationService.checkCappedProviderSwitch', () => {
  it('stops an account moving onto a capped network over its own key channel', async () => {
    await expect(
      makeService({ providerIdentifier: 'x-own-key' }).checkCappedProviderSwitch(
        'org-1',
        '42',
        'x'
      )
    ).rejects.toMatchObject({
      status: 400,
      message:
        'This account is already connected as the channel "Brand". Delete that channel first, then connect the account again.',
    });
  });

  it('stops a capped channel moving to another provider', async () => {
    await expect(
      makeService({ providerIdentifier: 'x' }).checkCappedProviderSwitch(
        'org-1',
        '42',
        'x-own-key'
      )
    ).rejects.toMatchObject({ status: 400 });
  });

  it('retires a deleted channel instead of reviving it under the other provider', async () => {
    for (const [before, after] of [
      ['x', 'x-own-key'],
      ['x-own-key', 'x'],
    ]) {
      const service = makeService({
        providerIdentifier: before,
        deletedAt: new Date(),
      });
      await service.checkCappedProviderSwitch('org-1', '42', after);
      expect(service.repository.retireDeletedIntegration).toHaveBeenCalledWith(
        'org-1',
        'int-old'
      );
    }
  });

  it('leaves a deleted channel of the same provider to be revived', async () => {
    const service = makeService({ providerIdentifier: 'x', deletedAt: new Date() });
    await service.checkCappedProviderSwitch('org-1', '42', 'x');
    expect(service.repository.retireDeletedIntegration).not.toHaveBeenCalled();
  });

  it('lets a reconnect on the same provider and uncapped providers through', async () => {
    await makeService({ providerIdentifier: 'x' }).checkCappedProviderSwitch(
      'org-1',
      '42',
      'x'
    );
    await makeService({
      providerIdentifier: 'instagram',
    }).checkCappedProviderSwitch('org-1', '42', 'instagram-standalone');
    await makeService(null).checkCappedProviderSwitch('org-1', '42', 'x');
  });
});

describe('IntegrationService.enableChannel', () => {
  const key = process.env.STRIPE_PUBLISHABLE_KEY;
  afterEach(() => {
    if (key === undefined) {
      delete process.env.STRIPE_PUBLISHABLE_KEY;
    } else {
      process.env.STRIPE_PUBLISHABLE_KEY = key;
    }
  });

  const makeEnableService = (
    enabled: number,
    disabledReason: string | null = null
  ) => {
    const repository = {
      getIntegrationsList: jest
        .fn()
        .mockResolvedValue([
          ...Array.from({ length: enabled }, (_, i) => ({ id: `i${i}`, disabled: false })),
          // the channel being enabled, and a half-connected row that is not
          // a channel yet and never counts
          { id: 'i9', disabled: true, disabledReason },
          { id: 'temp', disabled: false, inBetweenSteps: true },
        ]),
      enableChannel: jest.fn().mockResolvedValue({}),
      disableChannel: jest.fn().mockResolvedValue({ id: 'i0' }),
      enablePlanLockedIntegrations: jest.fn().mockResolvedValue({ count: 0 }),
    };
    const comments = { restartPollers: jest.fn().mockResolvedValue(undefined) };
    const service = new IntegrationService(
      repository as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      comments as any,
      measurement as any
    );
    return { service, repository, comments };
  };

  it('answers 400 with a readable message at the plan limit', async () => {
    process.env.STRIPE_PUBLISHABLE_KEY = 'pk_test_x';
    const { service, repository } = makeEnableService(3);

    await expect(service.enableChannel('org', 3, 'i9')).rejects.toMatchObject({
      status: 400,
      message: expect.stringContaining('maximum number of channels'),
    });
    expect(repository.enableChannel).not.toHaveBeenCalled();
  });

  it('enables under the limit', async () => {
    process.env.STRIPE_PUBLISHABLE_KEY = 'pk_test_x';
    const { service, repository } = makeEnableService(2);
    await service.enableChannel('org', 3, 'i9');
    expect(repository.enableChannel).toHaveBeenCalledWith('org', 'i9');
  });

  it('refuses a channel that is not in the workspace or still picking its page', async () => {
    process.env.STRIPE_PUBLISHABLE_KEY = 'pk_test_x';
    const { service, repository } = makeEnableService(0);
    await expect(service.enableChannel('org', 3, 'gone')).rejects.toMatchObject({
      status: 404,
    });
    await expect(service.enableChannel('org', 3, 'temp')).rejects.toMatchObject({
      status: 400,
    });
    expect(repository.enableChannel).not.toHaveBeenCalled();
  });

  it('checks the limit whatever turned the channel off', async () => {
    process.env.STRIPE_PUBLISHABLE_KEY = 'pk_test_x';
    for (const reason of ['USER', 'PLAN_LIMIT', null]) {
      const full = makeEnableService(3, reason);
      await expect(full.service.enableChannel('org', 3, 'i9')).rejects.toMatchObject({
        status: 400,
      });
      expect(full.repository.enableChannel).not.toHaveBeenCalled();

      const room = makeEnableService(2, reason);
      await room.service.enableChannel('org', 3, 'i9');
      expect(room.repository.enableChannel).toHaveBeenCalledWith('org', 'i9');
    }
  });

  it('turns a channel off through the repository, which records the customer did it', async () => {
    const { service, repository } = makeEnableService(1);
    expect(await service.disableChannel('org', 'i0')).toEqual({ id: 'i0' });
    expect(repository.disableChannel).toHaveBeenCalledWith('org', 'i0');
  });

  it('leaves a channel that is already on alone, even at the limit', async () => {
    process.env.STRIPE_PUBLISHABLE_KEY = 'pk_test_x';
    const { service, repository, comments } = makeEnableService(3);
    await service.enableChannel('org', 3, 'i0');
    expect(repository.enableChannel).not.toHaveBeenCalled();
    expect(comments.restartPollers).not.toHaveBeenCalled();
  });

  it('starts the comment rules of a channel that is turned back on', async () => {
    const { service, comments } = makeEnableService(1);
    await service.enableChannel('org', 3, 'i9');
    expect(comments.restartPollers).toHaveBeenCalledWith('org', 'i9');
  });

  it('never waits for Temporal to turn a channel back on', async () => {
    const { service, repository, comments } = makeEnableService(1);
    comments.restartPollers.mockReturnValue(new Promise(() => undefined));
    await expect(service.enableChannel('org', 3, 'i9')).resolves.toEqual({});

    repository.enablePlanLockedIntegrations.mockResolvedValue({ count: 2 });
    await expect(service.enablePlanLockedIntegrations('org', 2)).resolves.toEqual({
      count: 2,
    });
    expect(comments.restartPollers).toHaveBeenCalledWith('org');
  });

  it('starts the comment rules of the workspace when an upgrade turns channels back on', async () => {
    const { service, repository, comments } = makeEnableService(1);
    await service.enablePlanLockedIntegrations('org', 2);
    expect(comments.restartPollers).not.toHaveBeenCalled();

    repository.enablePlanLockedIntegrations.mockResolvedValue({ count: 2 });
    expect(await service.enablePlanLockedIntegrations('org', 2)).toEqual({ count: 2 });
    expect(comments.restartPollers).toHaveBeenCalledWith('org');
  });
});

describe('IntegrationService.saveProviderPage channel limit', () => {
  const key = process.env.STRIPE_PUBLISHABLE_KEY;
  afterEach(() => {
    if (key === undefined) {
      delete process.env.STRIPE_PUBLISHABLE_KEY;
    } else {
      process.env.STRIPE_PUBLISHABLE_KEY = key;
    }
  });

  const makePageService = (channels: object[]) => {
    const repository = {
      getIntegrationById: jest.fn().mockResolvedValue({
        id: 'temp',
        inBetweenSteps: true,
        providerIdentifier: 'facebook',
        token: 't',
      }),
      getIntegrationsList: jest.fn().mockResolvedValue([
        { id: 'temp', internalId: 'user-1', inBetweenSteps: true },
        ...channels,
      ]),
      checkForDeletedOnceAndUpdate: jest.fn(),
      updateIntegration: jest.fn().mockResolvedValue({}),
    };
    const manager = {
      getSocialIntegration: () => ({
        fetchPageInformation: jest.fn().mockResolvedValue({
          id: 'page-1',
          name: 'Page',
          picture: '',
          access_token: 'pt',
          username: 'page',
        }),
      }),
    };
    const service = new IntegrationService(
      repository as any,
      {} as any,
      manager as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      measurement as any
    );
    return { service, repository };
  };

  it('refuses one more channel at the plan limit', async () => {
    process.env.STRIPE_PUBLISHABLE_KEY = 'pk_test_x';
    const { service, repository } = makePageService([
      { id: 'a', internalId: 'x' },
      { id: 'b', internalId: 'page-1', disabled: true },
    ]);
    // the picked page is a channel that was turned off: picking it turns it on
    await expect(
      service.saveProviderPage('org', 'temp', { page: 'page-1' }, 1)
    ).rejects.toMatchObject({ status: 400 });
    expect(repository.updateIntegration).not.toHaveBeenCalled();
  });

  it('lets a page that is already a connected channel through at the limit', async () => {
    process.env.STRIPE_PUBLISHABLE_KEY = 'pk_test_x';
    const { service, repository } = makePageService([
      { id: 'a', internalId: 'page-1' },
    ]);
    await service.saveProviderPage('org', 'temp', { page: 'page-1' }, 1);
    expect(repository.updateIntegration).toHaveBeenCalled();
  });

  it('adds a page under the limit, and never checks with billing off', async () => {
    process.env.STRIPE_PUBLISHABLE_KEY = 'pk_test_x';
    const under = makePageService([{ id: 'a', internalId: 'x' }]);
    await under.service.saveProviderPage('org', 'temp', { page: 'page-1' }, 2);
    expect(under.repository.updateIntegration).toHaveBeenCalled();

    delete process.env.STRIPE_PUBLISHABLE_KEY;
    const off = makePageService([{ id: 'a', internalId: 'x' }]);
    await off.service.saveProviderPage('org', 'temp', { page: 'page-1' }, 0);
    expect(off.repository.updateIntegration).toHaveBeenCalled();
  });
});

describe('IntegrationService.changeActiveCron', () => {
  it('marks every running feed inactive as it stops it, so the list matches', async () => {
    const autoposts = {
      getAutoposts: jest.fn().mockResolvedValue([
        { id: 'a1', active: true },
        { id: 'a2', active: false },
      ]),
      changeActive: jest.fn().mockResolvedValue({}),
    };
    const temporal = { terminateWorkflow: jest.fn().mockResolvedValue({}) };
    const service = new IntegrationService(
      {} as any,
      autoposts as any,
      {} as any,
      {} as any,
      {} as any,
      temporal as any,
      {} as any,
      {} as any,
      measurement as any
    );

    expect(await service.changeActiveCron('org')).toBe(true);
    expect(autoposts.changeActive).toHaveBeenCalledTimes(1);
    expect(autoposts.changeActive).toHaveBeenCalledWith('org', 'a1', false);
    expect(temporal.terminateWorkflow).toHaveBeenCalledWith('autopost-a1');
  });

  it('never throws from a billing webhook', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const service = new IntegrationService(
      {} as any,
      { getAutoposts: jest.fn().mockRejectedValue(new Error('db')) } as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      measurement as any
    );
    expect(await service.changeActiveCron('org')).toBe(false);
  });
});

describe('IntegrationService.createOrUpdateIntegration comment rules', () => {
  const connect = async (
    oneTimeToken: boolean,
    restarted: Promise<void> = Promise.resolve()
  ) => {
    const repository = {
      createOrUpdateIntegration: jest
        .fn()
        .mockResolvedValue({ id: 'int-1', organizationId: 'org' }),
    };
    const manager = { getSocialIntegration: jest.fn().mockReturnValue({}) };
    const comments = { restartPollers: jest.fn().mockReturnValue(restarted) };
    const service = new IntegrationService(
      repository as any,
      {} as any,
      manager as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      comments as any,
      measurement as any
    );
    const saved = await service.createOrUpdateIntegration(
      undefined,
      oneTimeToken,
      'org',
      'Brand',
      undefined,
      'social',
      'ig-1',
      'instagram-standalone',
      'token',
      '',
      3600,
      'brand',
      false,
      'int-1'
    );
    return { saved, comments };
  };

  it.each(['confirmed', 'unconfirmed', 'reconnected'])('activates a committed inbox only after confirmation (%s)', async (state) => {
    const provider = { ensureGrantSubscription: jest.fn(), messagesByWebhook: true };
    const lifecycle = { ensureLiveGrantSubscription: jest.fn().mockResolvedValue(state !== 'unconfirmed') };
    const pending = { id: 'new', rootInternalId: 'business', messagingGeneration: 'generation', refreshNeeded: true, token: 'token' };
    const repository = {
      createOrUpdateIntegration: jest.fn().mockResolvedValue(pending),
      confirmMessagingSetup: jest.fn().mockResolvedValue({ count: state === 'reconnected' ? 0 : 1 }),
    };
    const service = new IntegrationService(
      repository as any, {} as any, { getSocialIntegration: () => provider } as any,
      {} as any, {} as any, {} as any, lifecycle as any,
      { restartPollers: jest.fn().mockResolvedValue(undefined) } as any, measurement as any
    );
    const result = service.createOrUpdateIntegration(
      undefined, false, 'org', 'Shop', undefined, 'social', 'number', 'inbox', 'token'
    );
    if (state === 'confirmed') {
      await expect(result).resolves.toMatchObject({ refreshNeeded: false });
    } else {
      await expect(result).rejects.toMatchObject({ status: 409 });
      expect(pending.refreshNeeded).toBe(true);
    }
    if (state === 'unconfirmed') {
      expect(repository.confirmMessagingSetup).not.toHaveBeenCalled();
    } else {
      expect(repository.confirmMessagingSetup).toHaveBeenCalledWith('org', 'new', 'generation', 'token');
      expect(lifecycle.ensureLiveGrantSubscription.mock.invocationCallOrder[0]).toBeLessThan(
        repository.confirmMessagingSetup.mock.invocationCallOrder[0]
      );
    }
    expect(lifecycle.ensureLiveGrantSubscription).toHaveBeenCalledWith(provider, 'business', [], 'generation');
    expect(repository.createOrUpdateIntegration.mock.invocationCallOrder[0]).toBeLessThan(
      lifecycle.ensureLiveGrantSubscription.mock.invocationCallOrder[0]
    );
  });

  it('starts the comment rules of a reconnected channel', async () => {
    const { saved, comments } = await connect(false);
    expect(saved).toEqual({ id: 'int-1', organizationId: 'org' });
    expect(comments.restartPollers).toHaveBeenCalledWith('org', 'int-1');
  });

  it('starts every channel of the workspace when the token is shared', async () => {
    const { comments } = await connect(true);
    expect(comments.restartPollers).toHaveBeenCalledWith('org', undefined);
  });

  it('never waits for Temporal to finish a connect', async () => {
    const { saved } = await connect(false, new Promise(() => undefined));
    expect(saved).toEqual({ id: 'int-1', organizationId: 'org' });
  });
});

describe('IntegrationService.checkExclusiveChannel', () => {
  const exclusive = (elsewhere: unknown) => {
    const repository = {
      getChannelElsewhere: jest.fn().mockResolvedValue(elsewhere),
      deleteChannel: jest.fn().mockResolvedValue(undefined),
    };
    const service = new IntegrationService(
      repository as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      measurement as any
    );
    return { service, repository };
  };

  it('refuses an account that is live in another workspace', async () => {
    const { service, repository } = exclusive({ id: 'int-other' });
    // NotEnoughScopes is what the connect shows the person
    await expect(service.checkExclusiveChannel('org-A', 'whatsapp', '901')).rejects.toMatchObject({
      message: expect.stringContaining('already connected in another workspace'),
    });
    expect(repository.getChannelElsewhere).toHaveBeenCalledWith('org-A', 'whatsapp', '901');
  });

  it('lets it connect when no other workspace has it live', async () => {
    const { service } = exclusive(null);
    await expect(service.checkExclusiveChannel('org-A', 'whatsapp', '901')).resolves.toBeUndefined();
  });

  // two workspaces connecting the same number at once both pass the check
  it('removes the channel it just created when another workspace connected the account meanwhile', async () => {
    const { service, repository } = exclusive({ id: 'int-other' });
    await expect(
      service.keepExclusiveChannel('org-A', 'whatsapp', '901', 'int-new', false)
    ).rejects.toMatchObject({
      message: expect.stringContaining('already connected in another workspace'),
    });
    expect(repository.deleteChannel).toHaveBeenCalledWith('org-A', 'int-new', true);
  });

  it('never removes a channel the workspace already had, or one alone', async () => {
    const { service, repository } = exclusive({ id: 'int-other' });
    await expect(
      service.keepExclusiveChannel('org-A', 'whatsapp', '901', 'int-kept', true)
    ).resolves.toBeUndefined();
    const alone = exclusive(null);
    await expect(
      alone.service.keepExclusiveChannel('org-A', 'whatsapp', '901', 'int-new', false)
    ).resolves.toBeUndefined();
    expect(repository.deleteChannel).not.toHaveBeenCalled();
    expect(alone.repository.deleteChannel).not.toHaveBeenCalled();
  });
});
