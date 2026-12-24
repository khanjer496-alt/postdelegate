import { MessagesRepository } from './messages.repository';

const owner = {
  id: 'channel',
  organizationId: 'org',
  providerIdentifier: 'inbox',
  internalId: 'number',
  rootInternalId: 'business',
  messagingGeneration: 'generation',
  messagingConnectedAt: new Date('2026-12-14T12:00:00Z'),
};
const message = {
  owner,
  organizationId: owner.organizationId,
  integrationId: owner.id,
  conversationId: 'customer',
  participantName: 'Customer',
  platformMessageId: 'message',
  text: 'Hello',
  sentAt: new Date('2026-12-14T12:00:05Z'),
};
const setup = () => {
  const integration = {
    updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    findFirst: jest.fn().mockResolvedValue(null),
  };
  const directMessage = {
    createMany: jest.fn().mockResolvedValue({ count: 1 }),
    updateMany: jest.fn(),
    upsert: jest.fn(),
    findFirst: jest.fn(),
  };
  const model = { $transaction: (run: any) => run({ integration, directMessage }) };
  const repo = new MessagesRepository({ model: { directMessage } } as any, { model } as any);
  return { repo, integration, directMessage };
};

describe('MessagesRepository ownership and delivery', () => {
  it.each(['removed', 'ambiguous', 'unmarked'])('prevents every late write to a %s channel', async (reason) => {
    const { repo, integration, directMessage } = setup();
    if (reason === 'removed') integration.updateMany.mockResolvedValue({ count: 0 });
    if (reason === 'ambiguous') integration.findFirst.mockResolvedValue({ id: 'other' });
    const channel = reason === 'unmarked' ? { ...owner, messagingGeneration: null } : owner;
    const row = { ...message, owner: channel };
    expect(await repo.saveMessages([row])).toEqual({ count: 0 });
    expect(await repo.saveSent(row)).toBe(false);
    await repo.updateStatus(channel, 'message', 'failed', row.sentAt, 'Failure');
    expect(directMessage.createMany).not.toHaveBeenCalled();
    expect(directMessage.upsert).not.toHaveBeenCalled();
    expect(directMessage.updateMany).not.toHaveBeenCalled();
    if (reason === 'unmarked') expect(integration.updateMany).not.toHaveBeenCalled();
  });

  it('checks the owner once per batch and deduplicates only matching inbound deliveries', async () => {
    const { repo, integration, directMessage } = setup();
    const { owner: channel, ...content } = message;
    await repo.saveMessages([
      { ...message, sentAt: channel.messagingConnectedAt },
      { ...message, organizationId: 'another-org' },
      { ...message, integrationId: 'another-channel' },
      message,
    ]);
    expect(integration.updateMany).toHaveBeenCalledTimes(1);
    expect(integration.updateMany).toHaveBeenCalledWith({
      where: { ...channel, deletedAt: null, organization: { deletedAt: null } },
      data: { messagingGeneration: channel.messagingGeneration },
    });
    expect(directMessage.createMany).toHaveBeenCalledWith({
      data: [{ ...content, own: false }], skipDuplicates: true,
    });
  });

  it('preserves a delivery receipt that arrives before a send and cannot downgrade it on a late failure', async () => {
    const { repo, directMessage } = setup();
    await repo.updateStatus(owner, 'message', 'read', message.sentAt);
    expect(directMessage.createMany).toHaveBeenCalledWith({
      data: [{
        own: true, integrationId: owner.id, organizationId: owner.organizationId,
        platformMessageId: 'message', status: 'read', error: null,
        conversationId: '', sentAt: message.sentAt,
      }],
      skipDuplicates: true,
    });
    await repo.saveSent(message);
    const { update } = directMessage.upsert.mock.calls[0][0];
    expect(update).toMatchObject({ conversationId: 'customer', text: 'Hello' });
    expect(update).not.toHaveProperty('status');
    await repo.updateStatus(owner, 'message', 'failed', message.sentAt, 'Unavailable');
    expect(directMessage.updateMany.mock.calls[1][0].where).toMatchObject({
      own: true, OR: [{ status: null }, { status: { in: ['sent'] } }],
    });
  });

  it('reads the latest inbound timestamp independently of visible thread pagination', async () => {
    const { repo, directMessage } = setup();
    await repo.latestInbound('org', 'channel', 'customer');
    expect(directMessage.findFirst).toHaveBeenCalledWith({
      where: { organizationId: 'org', integrationId: 'channel', conversationId: 'customer', own: false },
      orderBy: { sentAt: 'desc' },
      select: { sentAt: true },
    });
  });
});
