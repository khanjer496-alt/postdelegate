// the integration repository imports the uploader (ESM-only file-type)
jest.mock('@gitroom/nestjs-libraries/upload/upload.factory', () => ({
  UploadFactory: { createStorage: jest.fn() },
}));

import { randomUUID } from 'crypto';
import { PrismaClient } from '@prisma/client';
import { MessageOwner, MessagesRepository } from './messages.repository';
import { IntegrationRepository } from '../integrations/integration.repository';

// Dedicated CI database/schema only. Never falls back to DATABASE_URL.
const url = process.env.MESSAGES_TEST_DATABASE_URL;
const pg = url ? describe : describe.skip;

pg('stored direct messages PostgreSQL', () => {
  let db: PrismaClient;
  let repo: MessagesRepository;
  let integrations: IntegrationRepository;
  let org: string;
  let other: string;
  let owner: MessageOwner;
  let foreignOwner: MessageOwner;
  let channel: string;
  let foreign: string;

  const integration = (organizationId: string, extra: Record<string, unknown> = {}) =>
    db.integration.create({
      data: {
        organizationId,
        internalId: '901',
        rootInternalId: '111',
        name: 'WhatsApp fixture',
        providerIdentifier: 'whatsapp',
        type: 'social',
        token: 'not-a-provider-credential',
        messagingGeneration: randomUUID(),
        messagingConnectedAt: new Date('2024-01-01T00:00:00.000Z'),
        ...extra,
      },
    });
  const message = (row: Record<string, unknown>) => ({
    owner: row.integrationId === foreign ? foreignOwner : owner,
    organizationId: org,
    integrationId: channel,
    conversationId: '1555',
    participantName: '',
    platformMessageId: randomUUID(),
    own: false,
    text: '',
    sentAt: new Date('2026-12-14T10:00:00.000Z'),
    ...row,
  });

  beforeAll(async () => {
    db = new PrismaClient({ datasources: { db: { url } } });
    repo = new MessagesRepository({ model: db } as any, { model: db } as any);
    integrations = new IntegrationRepository(
      { model: db } as any,
      { model: db } as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      { model: db } as any,
      {} as any,
      { model: db } as any
    );
    org = (await db.organization.create({ data: { name: 'Disposable messages fixture' } })).id;
    other = (await db.organization.create({ data: { name: 'Disposable foreign tenant' } })).id;
    owner = await integration(org);
    foreignOwner = await integration(other, { internalId: '903' });
    channel = owner.id;
    foreign = foreignOwner.id;
  });
  beforeEach(async () => {
    await db.directMessage.deleteMany({ where: { organizationId: { in: [org, other] } } });
  });
  afterAll(async () => {
    if (db) {
      await db.directMessage.deleteMany({ where: { organizationId: { in: [org, other] } } });
      await db.integration.deleteMany({ where: { organizationId: { in: [org, other] } } });
      await db.organization.deleteMany({ where: { id: { in: [org, other] } } });
      await db.$disconnect();
    }
  });

  it('lists the newest message of each conversation, newest first, scoped to the workspace', async () => {
    await repo.saveMessages([
      message({ conversationId: 'a', text: 'a old', sentAt: new Date('2026-12-14T09:00:00Z') }),
      message({ conversationId: 'a', text: 'a new', sentAt: new Date('2026-12-14T11:00:00Z') }),
      message({ conversationId: 'b', text: 'b only', sentAt: new Date('2026-12-14T10:00:00Z') }),
      message({ conversationId: 'c', text: 'c old', sentAt: new Date('2026-12-14T08:00:00Z') }),
      message({ organizationId: other, integrationId: foreign, conversationId: 'z', text: 'foreign', sentAt: new Date('2026-12-14T12:00:00Z') }),
    ]);
    const rows = await repo.conversations(org, channel, 2);
    expect(rows.map((row) => [row.conversationId, row.text])).toEqual([
      ['a', 'a new'],
      ['b', 'b only'],
    ]);
    // another workspace's channel id reads nothing
    expect(await repo.conversations(org, foreign, 25)).toEqual([]);
  });

  it('stores a delivery once however many times it arrives', async () => {
    const row = message({ platformMessageId: 'wamid.dup', text: 'Hello' });
    await repo.saveMessages([row]);
    await repo.saveMessages([row]);
    expect(await db.directMessage.count({ where: { integrationId: channel } })).toBe(1);
  });

  it('never moves a status back, and keeps a failure that arrives before the send is stored', async () => {
    const id = 'wamid.out';
    const received = new Date('2026-12-14T10:00:05Z');
    // failed before the send was stored: kept as a row of its own
    await repo.updateStatus(owner, id, 'failed', received, 'Billing');
    await repo.saveSent({
      owner,
      organizationId: org,
      integrationId: channel,
      conversationId: '1555',
      participantName: 'Customer',
      platformMessageId: id,
      text: 'Your order',
      sentAt: new Date('2026-12-14T10:00:00Z'),
    });
    let row = await db.directMessage.findFirstOrThrow({ where: { integrationId: channel, platformMessageId: id } });
    expect([row.text, row.status, row.error, row.own]).toEqual(['Your order', 'failed', 'Billing', true]);

    // read, then a late delivered: stays read
    const second = 'wamid.out-2';
    await repo.saveSent({
      owner,
      organizationId: org,
      integrationId: channel,
      conversationId: '1555',
      participantName: '',
      platformMessageId: second,
      text: 'Hi',
      sentAt: new Date('2026-12-14T10:01:00Z'),
    });
    await repo.updateStatus(owner, second, 'read', received);
    await repo.updateStatus(owner, second, 'delivered', received);
    row = await db.directMessage.findFirstOrThrow({ where: { integrationId: channel, platformMessageId: second } });
    expect(row.status).toBe('read');
    // a conversation the inbox can open is one with a shown row
    expect(await repo.hasConversation(org, channel, '1555')).toBe(true);
    expect(await repo.hasConversation(org, channel, 'nobody')).toBe(false);
    expect(await repo.hasConversation(other, channel, '1555')).toBe(false);
    // a failure for a message never stored here (sent elsewhere, or a send
    // that timed out) is kept but not shown until a send fills it in
    await repo.updateStatus(owner, 'wamid.elsewhere', 'failed', received, 'Billing');
    expect((await repo.conversations(org, channel, 25)).map((item) => item.conversationId)).not.toContain('only-failed');
    expect(await repo.thread(org, channel, 'only-failed', 50)).toEqual([]);
    expect(await repo.hasConversation(org, channel, 'only-failed')).toBe(false);
    // Early receipts contain no recipient or customer text and never
    // create a visible conversation until this workspace saves its send.
    await repo.updateStatus(owner, 'wamid.unknown', 'delivered', received);
    expect(await db.directMessage.findFirst({
      where: { integrationId: channel, platformMessageId: 'wamid.unknown' },
    })).toMatchObject({ status: 'delivered', text: '', conversationId: '' });
    expect(await repo.hasConversation(org, channel, '')).toBe(false);
  });

  it.each(['delivered', 'read'])('retains an early %s receipt before the outgoing response', async (status) => {
    const row = message({ text: 'Confirmed', platformMessageId: 'wamid.early' });
    const received = new Date('2026-12-14T10:00:05Z');
    await repo.updateStatus(owner, row.platformMessageId, status, received);
    await repo.updateStatus(owner, row.platformMessageId, 'sent', received);
    expect(await repo.conversations(org, channel, 25)).toEqual([]);
    await repo.saveSent(row);
    await repo.updateStatus(owner, row.platformMessageId, 'failed', received, 'Delayed failure');
    const conversation = await repo.thread(org, channel, '1555', 50);
    expect(conversation).toHaveLength(1);
    expect(conversation[0]).toMatchObject({ text: 'Confirmed', sentAt: row.sentAt, status, error: null });
  });

  it('fences late writes on disconnect and reuse of the same channel id', async () => {
    const old = await integration(org, { internalId: '904' });
    const row = message({ owner: old, integrationId: old.id, text: 'Old message' });
    expect((await repo.saveMessages([row])).count).toBe(1);
    await integrations.deleteChannel(org, old.id);
    expect(await repo.conversations(org, old.id, 25)).toEqual([]);
    expect((await repo.saveMessages([row])).count).toBe(0);
    expect(await repo.saveSent(row)).toBe(false);
    await repo.updateStatus(old, 'wamid.after-delete', 'read', row.sentAt);
    await db.integration.update({
      where: { id: old.id },
      data: { deletedAt: null, messagingGeneration: randomUUID(), messagingConnectedAt: new Date() },
    });
    expect((await repo.saveMessages([row])).count).toBe(0);
    expect(await repo.saveSent(row)).toBe(false);
    await repo.updateStatus(old, 'wamid.after-reconnect', 'failed', row.sentAt, 'Late');
    expect(await db.directMessage.count({ where: { integrationId: old.id } })).toBe(0);
  });

  it('allows only one live owner when two workspaces connect the same number concurrently', async () => {
    const connect = (workspace: string) => integrations.createOrUpdateIntegration(
      undefined, false, workspace, 'Inbox', undefined, 'social', '907', 'inbox',
      'fixture', '', undefined, undefined, false, undefined, undefined,
      undefined, false, 'business', true
    );
    const attempts = await Promise.allSettled([connect(org), connect(other)]);
    expect(attempts.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    const rows = await integrations.getMessagingChannelsByInternalId('inbox', '907', 'business');
    expect(rows).toHaveLength(1);
    expect(rows[0].messagingGeneration).toBeTruthy();
    expect(rows[0].messagingConnectedAt).toBeInstanceOf(Date);
    const first = rows[0];
    const again = await connect(first.organizationId);
    expect(again.id).toBe(first.id);
    expect(again.messagingGeneration).not.toBe(first.messagingGeneration);
  });

  it('orders concurrent channel removal and webhook storage without orphaning messages', async () => {
    const active = await integration(org, { internalId: '905' });
    const row = message({ owner: active, integrationId: active.id, text: 'Concurrent' });
    await Promise.all([repo.saveMessages([row]), integrations.deleteChannel(org, active.id)]);
    expect(await db.directMessage.count({ where: { integrationId: active.id } })).toBe(0);
  });

  it('rejects ambiguous owners even if the second owner appears after routing', async () => {
    const active = await integration(org, { internalId: '906' });
    await integration(other, { internalId: '906' });
    const row = message({ owner: active, integrationId: active.id, text: 'Ambiguous' });
    expect((await repo.saveMessages([row])).count).toBe(0);
    expect(await repo.saveSent(row)).toBe(false);
    await repo.updateStatus(active, 'wamid.unknown', 'failed', row.sentAt, 'Failed');
    expect(await db.directMessage.count({ where: { integrationId: active.id } })).toBe(0);
  });

  it('routes a webhook to a channel that is off or waits for a reconnect, never to a deleted one', async () => {
    const waiting = await integration(org, { internalId: '902', refreshNeeded: true, disabled: true });
    const gone = await integration(other, { internalId: '902', deletedAt: new Date() });
    const found = await integrations.getMessagingChannelsByInternalId('whatsapp', '902', '111');
    expect(found.map((item) => item.id)).toEqual([waiting.id]);
    expect(found.map((item) => item.id)).not.toContain(gone.id);
    // another account's number with the same id is not matched
    expect(await integrations.getMessagingChannelsByInternalId('whatsapp', '902', '222')).toEqual([]);
  });

  it('deletes only messages older than the retention', async () => {
    await repo.saveMessages([
      message({ platformMessageId: 'old', sentAt: new Date('2025-01-01T00:00:00Z') }),
      message({ platformMessageId: 'new', sentAt: new Date('2026-12-14T00:00:00Z') }),
    ]);
    // a page smaller than what is to delete: found tells there may be more
    expect(await repo.deleteOlderThan(new Date('2025-12-14T00:00:00Z'), 1)).toEqual({ found: 1, count: 1 });
    expect(await repo.deleteOlderThan(new Date('2025-12-14T00:00:00Z'), 1)).toEqual({ found: 0, count: 0 });
    expect((await db.directMessage.findMany({ where: { integrationId: channel } })).map((row) => row.platformMessageId)).toEqual(['new']);
  });
});
