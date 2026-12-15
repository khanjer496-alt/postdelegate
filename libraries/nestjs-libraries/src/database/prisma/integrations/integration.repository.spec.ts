import { NotFoundException } from '@nestjs/common';
import { IntegrationRepository } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.repository';

jest.mock('@gitroom/nestjs-libraries/upload/upload.factory', () => ({
  UploadFactory: { createStorage: jest.fn() },
}));

const makeRepo = () => {
  const integration = {
    findFirst: jest.fn(),
    update: jest.fn().mockResolvedValue({ id: 'int-1' }),
    updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    count: jest.fn().mockResolvedValue(0),
  };
  const customer = { findFirst: jest.fn() };
  const plugs = { upsert: jest.fn().mockResolvedValue({ activated: true }) };
  const directMessage = { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) };
  const repo = new IntegrationRepository(
    { model: { integration } } as any,
    {} as any,
    { model: { plugs } } as any,
    {} as any,
    { model: { customer } } as any,
    {} as any,
    { model: { $transaction: (run: any) => run({
      integration, directMessage, post: { updateMany: jest.fn() },
    }) } } as any,
    {} as any,
    { model: { directMessage } } as any
  );
  return { repo, integration, customer, plugs, directMessage };
};

describe('IntegrationRepository.updateIntegrationGroup', () => {
  it('rejects a customer that does not belong to the organization', async () => {
    const { repo, customer, integration } = makeRepo();
    customer.findFirst.mockResolvedValue(null);

    await expect(
      repo.updateIntegrationGroup('org-A', 'int-1', 'foreign-customer')
    ).rejects.toBeInstanceOf(NotFoundException);

    expect(customer.findFirst.mock.calls[0][0].where).toMatchObject({
      id: 'foreign-customer',
      orgId: 'org-A',
      deletedAt: null,
    });
    expect(integration.update).not.toHaveBeenCalled();
  });

  it('connects an owned customer', async () => {
    const { repo, customer, integration } = makeRepo();
    customer.findFirst.mockResolvedValue({ id: 'cust-1' });

    await repo.updateIntegrationGroup('org-A', 'int-1', 'cust-1');

    expect(integration.update.mock.calls[0][0].data).toEqual({
      customer: { connect: { id: 'cust-1' } },
    });
  });

  it('disconnects without a customer lookup when the group is empty', async () => {
    const { repo, customer, integration } = makeRepo();

    await repo.updateIntegrationGroup('org-A', 'int-1', '');

    expect(customer.findFirst).not.toHaveBeenCalled();
    expect(integration.update.mock.calls[0][0].data).toEqual({
      customer: { disconnect: true },
    });
  });
});

describe('IntegrationRepository.createOrUpdatePlug', () => {
  const dto = { func: 'like', fields: [] } as any;

  it('rejects an integration of another organization', async () => {
    const { repo, integration, plugs } = makeRepo();
    integration.findFirst.mockResolvedValue(null);

    await expect(
      repo.createOrUpdatePlug('org-A', 'foreign-int', dto)
    ).rejects.toBeInstanceOf(NotFoundException);

    expect(integration.findFirst.mock.calls[0][0].where).toMatchObject({
      id: 'foreign-int',
      organizationId: 'org-A',
    });
    expect(plugs.upsert).not.toHaveBeenCalled();
  });

  it('upserts the plug for an owned integration', async () => {
    const { repo, integration, plugs } = makeRepo();
    integration.findFirst.mockResolvedValue({ id: 'int-1' });

    await expect(
      repo.createOrUpdatePlug('org-A', 'int-1', dto)
    ).resolves.toEqual({ activated: true });
    expect(plugs.upsert).toHaveBeenCalledTimes(1);
  });
});

describe('IntegrationRepository.disableIntegrations', () => {
  it('turns off the newest channels first on a downgrade', async () => {
    const integration = {
      findMany: jest.fn().mockResolvedValue([{ id: 'newest' }]),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    };
    const repo = new IntegrationRepository(
      { model: { integration } } as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any
    );

    await repo.disableIntegrations('org-A', 1);

    expect(integration.findMany.mock.calls[0][0]).toMatchObject({
      // a half-connected row is not a channel the plan counts
      where: {
        organizationId: 'org-A',
        disabled: false,
        deletedAt: null,
        inBetweenSteps: false,
      },
      orderBy: { createdAt: 'desc' },
      take: 1,
    });
    // locked by the plan, so an upgrade can tell it from one the customer
    // turned off; the write matches the read again, so a channel turned off
    // in between keeps the customer's reason
    expect(integration.updateMany).toHaveBeenCalledWith({
      where: {
        organizationId: 'org-A',
        disabled: false,
        deletedAt: null,
        inBetweenSteps: false,
        id: { in: ['newest'] },
      },
      data: { disabled: true, disabledReason: 'PLAN_LIMIT' },
    });
  });
});

describe('IntegrationRepository.enablePlanLockedIntegrations', () => {
  const make = (locked: { id: string }[]) => {
    const integration = {
      findMany: jest.fn().mockResolvedValue(locked),
      updateMany: jest.fn().mockResolvedValue({ count: locked.length }),
    };
    const repo = new IntegrationRepository(
      { model: { integration } } as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any
    );
    return { repo, integration };
  };

  const lockedByPlan = {
    organizationId: 'org-A',
    deletedAt: null,
    disabled: true,
    disabledReason: 'PLAN_LIMIT',
    inBetweenSteps: false,
  };

  it('turns back on only the channels the plan locked, oldest first, up to the room', async () => {
    const { repo, integration } = make([{ id: 'oldest' }, { id: 'older' }]);

    expect(await repo.enablePlanLockedIntegrations('org-A', 2)).toEqual({
      count: 2,
    });

    expect(integration.findMany.mock.calls[0][0]).toEqual({
      where: lockedByPlan,
      orderBy: { createdAt: 'asc' },
      take: 2,
      select: { id: true },
    });
    // the write matches the lock again, so a channel the customer turned on
    // or off in between keeps what they did
    expect(integration.updateMany).toHaveBeenCalledWith({
      where: { ...lockedByPlan, id: { in: ['oldest', 'older'] } },
      data: { disabled: false, disabledReason: null },
    });
  });

  it('touches nothing without room or without a locked channel', async () => {
    const none = make([{ id: 'a' }]);
    expect(await none.repo.enablePlanLockedIntegrations('org-A', 0)).toEqual({
      count: 0,
    });
    expect(none.integration.findMany).not.toHaveBeenCalled();
    expect(none.integration.updateMany).not.toHaveBeenCalled();

    const empty = make([]);
    expect(await empty.repo.enablePlanLockedIntegrations('org-A', 3)).toEqual({
      count: 0,
    });
    expect(empty.integration.updateMany).not.toHaveBeenCalled();
  });
});

describe('IntegrationRepository.deleteChannel', () => {
  it('keeps the stored tokens of a plain delete', async () => {
    const { repo, integration } = makeRepo();
    expect(await repo.deleteChannel('org-A', 'int-1')).toEqual({ id: 'int-1' });

    const args = integration.updateMany.mock.calls[0][0];
    expect(args.where).toEqual({
      id: 'int-1',
      organizationId: 'org-A',
      deletedAt: null,
    });
    expect(Object.keys(args.data)).toEqual(['deletedAt']);
    expect(integration.updateMany).toHaveBeenCalledTimes(1);
  });

  it('deletes the stored direct messages of the channel', async () => {
    const { repo, directMessage } = makeRepo();
    await repo.deleteChannel('org-A', 'int-1');
    expect(directMessage.deleteMany).toHaveBeenCalledWith({
      where: { integrationId: 'int-1', organizationId: 'org-A' },
    });
  });

  it('deletes the stored tokens when the provider revoked the grant', async () => {
    const { repo, integration } = makeRepo();
    await repo.deleteChannel('org-A', 'int-1', true);

    const args = integration.updateMany.mock.calls[0][0];
    expect(args.where).toEqual({
      id: 'int-1',
      organizationId: 'org-A',
      deletedAt: null,
    });
    expect(args.data).toMatchObject({
      token: '',
      refreshToken: null,
      tokenExpiration: null,
    });
    expect(args.data.deletedAt).toBeInstanceOf(Date);
  });

  it('keeps the first deletion time of a channel deleted twice', async () => {
    const { repo, integration } = makeRepo();
    integration.updateMany.mockResolvedValue({ count: 0 });
    await repo.deleteChannel('org-A', 'int-1');
    expect(integration.updateMany).toHaveBeenCalledTimes(1);

    // a revocation of an already deleted channel still drops its tokens,
    // without moving deletedAt
    await repo.deleteChannel('org-A', 'int-1', true);
    const last = integration.updateMany.mock.calls[2][0];
    expect(last.where).toEqual({ id: 'int-1', organizationId: 'org-A', deletedAt: { not: null } });
    expect(last.data).toEqual({
      token: '',
      refreshToken: null,
      tokenExpiration: null,
    });
  });
});

describe('IntegrationRepository channel edits', () => {
  const edits = (repo: IntegrationRepository) => [
    () => repo.enableChannel('org-A', 'int-1'),
    () => repo.updateCustomName('org-A', 'int-1', 'n'),
    () => repo.setTimes('org-A', 'int-1', { time: [{ time: 1 }] } as any),
    () => repo.updateProviderSettings('org-A', 'int-1', '[]'),
  ];

  it('never edits or re-enables a removed channel', async () => {
    const { repo, integration } = makeRepo();
    for (const edit of edits(repo)) {
      expect(await edit()).toEqual({ id: 'int-1' });
    }

    for (const [args] of integration.updateMany.mock.calls) {
      expect(args.where).toEqual({
        id: 'int-1',
        organizationId: 'org-A',
        deletedAt: null,
      });
    }
    expect(integration.updateMany).toHaveBeenCalledTimes(4);
  });

  it('records that the customer turned a channel off, and clears it when they turn it on', async () => {
    const { repo, integration } = makeRepo();

    expect(await repo.disableChannel('org-A', 'int-1')).toEqual({ id: 'int-1' });
    // one statement, only on a live channel that is on
    expect(integration.updateMany.mock.calls[0][0]).toEqual({
      where: {
        id: 'int-1',
        organizationId: 'org-A',
        deletedAt: null,
        disabled: false,
      },
      data: { disabled: true, disabledReason: 'USER' },
    });

    await repo.enableChannel('org-A', 'int-1');
    expect(integration.updateMany.mock.calls[1][0].data).toEqual({
      disabled: false,
      disabledReason: null,
    });
  });

  it('leaves a channel already off as it is, keeping why it is off', async () => {
    const { repo, integration } = makeRepo();
    integration.updateMany.mockResolvedValue({ count: 0 });
    integration.findFirst.mockResolvedValue({ id: 'int-1' });

    expect(await repo.disableChannel('org-A', 'int-1')).toEqual({ id: 'int-1' });
    expect(integration.updateMany).toHaveBeenCalledTimes(1);
    expect(integration.findFirst.mock.calls[0][0]).toEqual({
      where: { id: 'int-1', organizationId: 'org-A', deletedAt: null },
      select: { id: true },
    });

    // removed or unknown: 404, like every other channel edit
    integration.findFirst.mockResolvedValue(null);
    await expect(repo.disableChannel('org-A', 'int-1')).rejects.toBeInstanceOf(
      NotFoundException
    );
  });

  it('answers 404 for a deleted or unknown channel instead of a 500', async () => {
    const { repo, integration } = makeRepo();
    integration.updateMany.mockResolvedValue({ count: 0 });
    for (const edit of edits(repo)) {
      await expect(edit()).rejects.toBeInstanceOf(NotFoundException);
    }
  });

  it('only links a customer that is not deleted', async () => {
    const { repo, customer, integration } = makeRepo();
    customer.findFirst.mockResolvedValue({ id: 'c1' });
    await repo.updateOnCustomerName('org-A', 'int-1', 'Acme');
    expect(customer.findFirst.mock.calls[0][0].where).toEqual({
      orgId: 'org-A',
      name: 'Acme',
      deletedAt: null,
    });
    expect(integration.update).toHaveBeenCalled();
  });
});

describe('IntegrationRepository.countLiveChannelsOnGrant', () => {
  it('counts the live channels of the account for these providers in every organization, pending location choices included', async () => {
    const { repo, integration } = makeRepo();
    await repo.countLiveChannelsOnGrant('google-sub', ['gmb', 'youtube'], ['int-1', 'int-2']);

    // no inBetweenSteps filter: a pending location choice holds the grant too
    expect(integration.count.mock.calls[0][0]).toEqual({
      where: {
        rootInternalId: 'google-sub',
        providerIdentifier: { in: ['gmb', 'youtube'] },
        deletedAt: null,
        id: { notIn: ['int-1', 'int-2'] },
      },
    });
  });
});

describe('IntegrationRepository messaging channels', () => {
  it('deletes every stored direct message of the account with it', async () => {
    const { repo, integration, directMessage } = makeRepo();
    (integration as any).findMany = jest.fn().mockResolvedValue([]);
    const post = { updateMany: jest.fn().mockResolvedValue({ count: 0 }) };
    (repo as any)._posts = { model: { post } };
    await repo.deleteIntegrationsForAccount('org-A', ['int-9']);
    // every channel's messages, the lifecycle-owned ones included
    expect(directMessage.deleteMany).toHaveBeenCalledWith({
      where: { organizationId: 'org-A' },
    });
  });

  it('finds every channel of a number that is not deleted, matched on its account', async () => {
    const { repo, integration } = makeRepo();
    (integration as any).findMany = jest.fn().mockResolvedValue([]);
    await repo.getMessagingChannelsByInternalId('whatsapp', '901', '111');
    // turned off or waiting for a reconnect still receives
    expect((integration as any).findMany.mock.calls[0][0]).toEqual({
      where: { deletedAt: null, providerIdentifier: 'whatsapp', internalId: '901', rootInternalId: '111' },
      take: 2,
      select: {
        id: true, organizationId: true, providerIdentifier: true, internalId: true,
        rootInternalId: true, messagingGeneration: true, messagingConnectedAt: true,
      },
    });
  });

  it('finds the number in another workspace even while it is off or waits for a reconnect', async () => {
    const { repo, integration } = makeRepo();
    integration.findFirst.mockResolvedValue(null);
    await repo.getChannelElsewhere('org-A', 'whatsapp', '901');
    // the same channels a webhook is stored for: only deleted ones are free
    expect(integration.findFirst.mock.calls[0][0].where).toEqual({
      deletedAt: null,
      providerIdentifier: 'whatsapp',
      internalId: '901',
      organizationId: { not: 'org-A' },
    });
  });
});
