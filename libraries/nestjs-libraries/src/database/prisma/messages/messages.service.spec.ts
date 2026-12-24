jest.mock('@gitroom/nestjs-libraries/integrations/integration.manager', () => ({ IntegrationManager: class {} }));
jest.mock('@gitroom/nestjs-libraries/integrations/refresh.integration.service', () => ({ RefreshIntegrationService: class {} }));
jest.mock('@gitroom/nestjs-libraries/database/prisma/integrations/integration.service', () => ({ IntegrationService: class {} }));

import { HttpException, NotFoundException } from '@nestjs/common';
import {
  MessagesService,
  replyWindow,
} from '@gitroom/nestjs-libraries/database/prisma/messages/messages.service';
import { MessagingFailed } from '@gitroom/nestjs-libraries/integrations/social.abstract';

const now = new Date('2026-12-14T12:00:00.000Z').getTime();
beforeEach(() => {
  jest.spyOn(Date, 'now').mockReturnValue(now);
});
afterEach(() => {
  jest.restoreAllMocks();
});

const message = (over: any = {}) => ({
  id: 'm-1',
  text: 'Hi, is this in stock?',
  createdAt: '2026-12-14T10:00:00.000Z',
  own: false,
  ...over,
});
const participant = { id: 'igsid-1', name: 'Fan', username: 'fan' };

const setup = (thread: any = { participant, messages: [message()] }, over: any = {}) => {
  const provider = {
    messagesAvailable: true,
    messageReplyWindowHours: 24,
    messageMaxBytes: 1000,
    listConversations: jest.fn().mockResolvedValue([
      { id: 'conv-1', participant, snippet: 'Hi', updatedAt: '2026-12-14T10:00:00.000Z' },
    ]),
    conversationMessages: jest.fn().mockResolvedValue(thread),
    sendConversationMessage: jest.fn().mockResolvedValue({ id: 'sent-1' }),
    ...over,
  };
  const integration = {
    id: 'int-1',
    organizationId: 'org-1',
    internalId: 'ig-1',
    token: 'token',
    name: 'Brand',
    picture: null,
    type: 'social',
    providerIdentifier: 'instagram-standalone',
    // the expiry check uses dayjs(), which reads the real clock, not the Date.now mock
    tokenExpiration: new Date(new Date().getTime() + 86400000),
    deletedAt: null,
    disabled: false,
    inBetweenSteps: false,
    refreshNeeded: false,
  };
  const integrationService = {
    getIntegrationById: jest.fn().mockResolvedValue(integration),
    getIntegrationsList: jest.fn().mockResolvedValue([integration]),
    getMessagingChannelsByInternalId: jest.fn().mockResolvedValue([]),
  };
  const manager = { getSocialIntegration: jest.fn().mockReturnValue(provider) };
  const refresh = { refresh: jest.fn() };
  const repository = {
    conversations: jest.fn().mockResolvedValue([]),
    thread: jest.fn().mockResolvedValue([]),
    latestInbound: jest.fn().mockResolvedValue({ sentAt: new Date('2026-12-14T10:00:00Z') }),
    saveMessages: jest.fn().mockResolvedValue({ count: 1 }),
    saveSent: jest.fn().mockResolvedValue({}),
    updateStatus: jest.fn().mockResolvedValue({ count: 1 }),
    deleteOlderThan: jest.fn().mockResolvedValue({ found: 3, count: 3 }),
    hasConversation: jest.fn().mockResolvedValue(true),
  };
  const service = new MessagesService(
    integrationService as any,
    manager as any,
    refresh as any,
    repository as any
  );
  return { service, provider, integration, integrationService, manager, refresh, repository };
};

const status = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (err) {
    return err instanceof HttpException ? err.getStatus() : -1;
  }
  return 200;
};

describe('replyWindow', () => {
  it('is open for 24 hours after their newest message', () => {
    expect(replyWindow([message()], 24, now)).toEqual({
      canReply: true,
      closesAt: '2026-12-15T10:00:00.000Z',
    });
    expect(
      replyWindow([message({ createdAt: '2026-12-13T11:59:59.000Z' })], 24, now)
    ).toEqual({ canReply: false, closesAt: '2026-12-14T11:59:59.000Z' });
  });
  it('only counts their messages, not the channel own replies', () => {
    const messages = [
      message({ createdAt: '2026-12-13T08:00:00.000Z' }),
      message({ id: 'm-2', own: true, createdAt: '2026-12-14T11:00:00.000Z' }),
    ];
    expect(replyWindow(messages, 24, now).canReply).toBe(false);
  });
  it('is unknown when none of the shown messages is theirs, and always open without a window', () => {
    // the platform shows only the newest messages: it decides when sending
    expect(replyWindow([message({ own: true })], 24, now)).toEqual({ canReply: true, unknown: true });
    expect(replyWindow([], undefined, now)).toEqual({ canReply: true });
  });
});

describe('MessagesService', () => {
  it('lists only channels whose provider requests the messaging permission', async () => {
    const { service, manager } = setup();
    expect(await service.channels('org-1')).toEqual([
      {
        id: 'int-1',
        name: 'Brand',
        picture: null,
        identifier: 'instagram-standalone',
        windowHours: 24,
        maxBytes: 1000,
        maxChars: null,
        templates: false,
        notice: null,
        templateNotice: null,
      },
    ]);
    manager.getSocialIntegration.mockReturnValue({
      listConversations: jest.fn(),
      conversationMessages: jest.fn(),
      sendConversationMessage: jest.fn(),
      messagesAvailable: false,
    });
    expect(await service.channels('org-1')).toEqual([]);
    manager.getSocialIntegration.mockReturnValue({ messagesAvailable: true });
    expect(await service.channels('org-1')).toEqual([]);
  });

  it('reads the conversations with the channel token', async () => {
    const { service, provider } = setup();
    const result = await service.conversations('org-1', 'int-1');
    expect(provider.listConversations).toHaveBeenCalledWith('ig-1', 'token', 25);
    expect(result.access).toBe('granted');
    expect(result.conversations).toHaveLength(1);
  });

  it('answers missing access when the token lacks the permission', async () => {
    const { service, provider } = setup();
    provider.listConversations.mockRejectedValue(new MessagingFailed('reconnect'));
    expect(await service.conversations('org-1', 'int-1')).toEqual({
      access: 'missing',
      conversations: [],
    });
  });

  it('asks for a reconnect when a refused permission is missing from the token', async () => {
    const { service, provider } = setup(undefined, {
      messagingPermissionGranted: jest.fn().mockResolvedValue(false),
      messagingAccessHint: 'Turn on access in the app.',
    });
    provider.listConversations.mockRejectedValue(new MessagingFailed('permission'));
    expect(await service.conversations('org-1', 'int-1')).toEqual({
      access: 'missing',
      conversations: [],
    });
  });

  it('says messages are not available, without a reconnect loop, when the token holds the permission', async () => {
    const { service, provider } = setup(undefined, {
      messagingPermissionGranted: jest.fn().mockResolvedValue(true),
      messagingAccessHint: 'Turn on access in the app.',
    });
    provider.listConversations.mockRejectedValue(new MessagingFailed('permission'));
    expect(await service.conversations('org-1', 'int-1')).toEqual({
      access: 'blocked',
      hint: 'Turn on access in the app.',
      conversations: [],
    });
    provider.listConversations.mockResolvedValueOnce([
      { id: 'conv-1', participant, snippet: 'Hi', updatedAt: '2026-12-14T10:00:00.000Z' },
    ]);
    provider.conversationMessages.mockRejectedValue(new MessagingFailed('permission'));
    const err = await service.messages('org-1', 'int-1', 'conv-1').catch((e) => e);
    expect(err.getStatus()).toBe(409);
    expect(err.message).toContain("Messages aren't available for this account yet");
  });

  it('adds the account hint to the reconnect answer when the platform cannot tell', async () => {
    const { service, provider } = setup(undefined, { messagingAccessHint: 'Turn on access in the app.' });
    provider.listConversations.mockRejectedValue(new MessagingFailed('permission'));
    expect(await service.conversations('org-1', 'int-1')).toEqual({
      access: 'missing',
      hint: 'Turn on access in the app.',
      conversations: [],
    });
  });

  it('turns any other provider failure into a 502 without its details', async () => {
    const { service, provider } = setup();
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    provider.listConversations.mockRejectedValue(new Error('token=secret'));
    expect(await status(service.conversations('org-1', 'int-1'))).toBe(502);
  });

  it('never reaches a channel of another workspace', async () => {
    const { service, integrationService } = setup();
    integrationService.getIntegrationById.mockResolvedValue(null);
    await expect(service.conversations('org-2', 'int-1')).rejects.toBeInstanceOf(
      NotFoundException
    );
  });

  it('asks for a reconnect when an expired token cannot be refreshed', async () => {
    const { service, integration, refresh } = setup();
    integration.tokenExpiration = new Date(new Date().getTime() - 1000);
    refresh.refresh.mockResolvedValue(undefined);
    expect(await service.conversations('org-1', 'int-1')).toEqual({
      access: 'missing',
      conversations: [],
    });
  });

  it('returns the thread with its reply window', async () => {
    const { service, provider } = setup();
    const result = await service.messages('org-1', 'int-1', 'conv-1');
    expect(provider.conversationMessages).toHaveBeenCalledWith('ig-1', 'token', 'conv-1');
    expect(result).toMatchObject({
      participant,
      canReply: true,
      closesAt: '2026-12-15T10:00:00.000Z',
      windowHours: 24,
    });
  });

  it('only reads a conversation the channel lists', async () => {
    const { service, provider } = setup();
    expect(await status(service.messages('org-1', 'int-1', 'conv-of-someone-else'))).toBe(404);
    expect(provider.conversationMessages).not.toHaveBeenCalled();
  });

  it('keeps a thread readable after it leaves the newest conversations, without listing on every poll', async () => {
    const { service, provider, integration } = setup();
    integration.id = 'int-older';
    const page = (from: number) =>
      Array.from({ length: 25 }, (_, i) => ({
        id: `conv-${from + i}`,
        participant,
        snippet: 'Hi',
        updatedAt: '2026-12-14T10:00:00.000Z',
      }));
    provider.listConversations.mockResolvedValue(page(1));
    await service.conversations('org-1', 'int-older');
    // 25 newer conversations push conv-1 out of the list
    provider.listConversations.mockResolvedValue(page(100));
    await service.conversations('org-1', 'int-older');
    provider.listConversations.mockClear();
    for (let poll = 0; poll < 3; poll++) {
      expect(await status(service.messages('org-1', 'int-older', 'conv-1'))).toBe(200);
    }
    expect(provider.listConversations).not.toHaveBeenCalled();
  });

  it('lists once for an unknown conversation, then refuses it for a minute without listing', async () => {
    const { service, provider, integration } = setup();
    integration.id = 'int-unknown';
    for (let poll = 0; poll < 3; poll++) {
      expect(await status(service.messages('org-1', 'int-unknown', 'conv-new'))).toBe(404);
    }
    expect(provider.listConversations).toHaveBeenCalledTimes(1);
    // a minute later it is listed again (a new conversation)
    (Date.now as jest.Mock).mockReturnValue(now + 61_000);
    provider.listConversations.mockResolvedValue([
      { id: 'conv-new', participant, snippet: 'Hi', updatedAt: '2026-12-14T10:00:00.000Z' },
    ]);
    expect(await status(service.messages('org-1', 'int-unknown', 'conv-new'))).toBe(200);
  });

  it('stops asking for a reconnect when a reconnected channel is refused again and the platform cannot tell', async () => {
    const { service, provider, integration } = setup(undefined, {
      messagingAccessHint: 'Turn on access in the app.',
    });
    integration.id = 'int-loop';
    provider.listConversations.mockRejectedValue(new MessagingFailed('permission'));
    expect((await service.conversations('org-1', 'int-loop')).access).toBe('missing');
    // the same token again: still a reconnect
    expect((await service.conversations('org-1', 'int-loop')).access).toBe('missing');
    // reconnected (a new token), refused again: a reconnect won't help
    integration.token = 'token-after-reconnect';
    expect(await service.conversations('org-1', 'int-loop')).toEqual({
      access: 'blocked',
      hint: 'Turn on access in the app.',
      conversations: [],
    });
  });

  it('names the role on the account when the platform refuses with no account hint', async () => {
    const { service, provider, integration } = setup(undefined, {
      messagingPermissionGranted: jest.fn().mockResolvedValue(true),
    });
    integration.id = 'int-role';
    provider.conversationMessages.mockRejectedValue(new MessagingFailed('permission'));
    const err = await service.messages('org-1', 'int-role', 'conv-1').catch((e) => e);
    expect(err.message).toContain("role on the account can't manage its messages");
  });

  it('fails a thread read with a 502 when the platform rate-limits it', async () => {
    const { service, provider } = setup();
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    provider.conversationMessages.mockRejectedValue(new MessagingFailed('unavailable'));
    expect(await status(service.messages('org-1', 'int-1', 'conv-1'))).toBe(502);
  });

  it('refuses a conversation id that is not a platform id', async () => {
    const { service, provider } = setup();
    expect(await status(service.messages('org-1', 'int-1', '../me/accounts'))).toBe(400);
    expect(provider.conversationMessages).not.toHaveBeenCalled();
  });

  it('sends a reply to the other person of the thread', async () => {
    const { service, provider } = setup();
    const sent = await service.send('org-1', 'int-1', 'conv-1', '  In stock, yes!  ');
    expect(provider.sendConversationMessage).toHaveBeenCalledWith('ig-1', 'token', 'igsid-1', 'In stock, yes!');
    expect(sent).toMatchObject({ id: 'sent-1', text: 'In stock, yes!', own: true });
  });

  it('never sends outside the reply window', async () => {
    const { service, provider } = setup({
      participant,
      messages: [message({ createdAt: '2026-12-12T10:00:00.000Z' })],
    });
    expect(await status(service.send('org-1', 'int-1', 'conv-1', 'Hello'))).toBe(409);
    expect(provider.sendConversationMessage).not.toHaveBeenCalled();
  });

  it('refuses an empty or too long message before calling the platform', async () => {
    const { service, provider } = setup();
    expect(await status(service.send('org-1', 'int-1', 'conv-1', '   '))).toBe(400);
    // 334 three-byte characters are 1002 bytes
    expect(await status(service.send('org-1', 'int-1', 'conv-1', '€'.repeat(334)))).toBe(400);
    expect(provider.conversationMessages).not.toHaveBeenCalled();
    expect(provider.sendConversationMessage).not.toHaveBeenCalled();
  });

  it('answers a send without a platform answer as not confirmed, never retried', async () => {
    const { service, provider } = setup();
    provider.sendConversationMessage.mockRejectedValue(new MessagingFailed('unconfirmed'));
    const err = await service.send('org-1', 'int-1', 'conv-1', 'Hello').catch((e) => e);
    expect(err.getStatus()).toBe(504);
    expect(err.message).toContain("couldn't confirm it was sent");
    expect(provider.sendConversationMessage).toHaveBeenCalledTimes(1);
  });

  it('counts characters for platforms that limit characters', async () => {
    const { service, provider } = setup(undefined, { messageMaxBytes: undefined, messageMaxChars: 5 });
    expect(await status(service.send('org-1', 'int-1', 'conv-1', '€€€€€€'))).toBe(400);
    await service.send('org-1', 'int-1', 'conv-1', '€€€€€');
    expect(provider.sendConversationMessage).toHaveBeenCalledTimes(1);
  });

  it('lets the platform decide when none of the shown messages is theirs', async () => {
    const { service, provider } = setup({
      participant,
      messages: [message({ own: true })],
    });
    await service.send('org-1', 'int-1', 'conv-1', 'Hello');
    expect(provider.sendConversationMessage).toHaveBeenCalledTimes(1);
  });

  it('reports a reply the platform refused for its window as a 409', async () => {
    const { service, provider } = setup();
    provider.sendConversationMessage.mockRejectedValue(new MessagingFailed('window'));
    expect(await status(service.send('org-1', 'int-1', 'conv-1', 'Hello'))).toBe(409);
    expect(provider.sendConversationMessage).toHaveBeenCalledTimes(1);
  });

  it('does not send when the thread has no other person', async () => {
    const { service, provider } = setup({
      participant: { id: '', name: '' },
      messages: [message()],
    });
    expect(await status(service.send('org-1', 'int-1', 'conv-1', 'Hello'))).toBe(502);
    expect(provider.sendConversationMessage).not.toHaveBeenCalled();
  });
});

// a provider whose messages arrive by webhook and are stored (WhatsApp)
const stored = (row: any = {}) => ({
  platformMessageId: 'wamid.in-1',
  conversationId: '15550001111',
  participantName: 'Customer',
  own: false,
  text: 'Hello',
  status: null,
  error: null,
  sentAt: new Date('2026-12-14T10:00:00.000Z'),
  ...row,
});
const template = (over: any = {}) => ({
  id: 't-1',
  name: 'order_ready',
  language: 'en_US',
  category: 'UTILITY',
  status: 'APPROVED',
  body: 'Your order is ready.',
  variables: 0,
  ...over,
});
const inboxOwner = {
  id: 'int-1',
  organizationId: 'org-1',
  providerIdentifier: 'whatsapp',
  internalId: 'phone-1',
  rootInternalId: 'waba-1',
  messagingGeneration: 'grant-1',
  messagingConnectedAt: new Date(now - 4 * 3600000),
};
const webhookSetup = () => {
  const ctx = setup(undefined, {
    listConversations: undefined,
    conversationMessages: undefined,
    messagesByWebhook: true,
    messageMaxBytes: undefined,
    messageMaxChars: 4096,
    featureEnabled: () => true,
    messageTemplates: jest.fn().mockResolvedValue([template()]),
    createMessageTemplate: jest.fn().mockResolvedValue(template({ status: 'PENDING' })),
    sendMessageTemplate: jest.fn().mockResolvedValue({ id: 'wamid.t-1' }),
    messagesWebhookChallenge: jest.fn().mockReturnValue('challenge-1'),
    messagesWebhookValid: jest.fn().mockReturnValue(true),
    parseMessagesWebhook: jest.fn().mockReturnValue([]),
    messagingNotice: { text: 'Meta bills messages', url: 'https://business.facebook.com/latest/billing_hub/' },
    templateNotice: 'Meta charges templates',
  });
  Object.assign(ctx.integration, inboxOwner);
  return ctx;
};

describe('MessagesService stored inbox', () => {
  it('lists the channel with its billing and template notices', async () => {
    const { service } = webhookSetup();
    expect((await service.channels('org-1'))[0]).toMatchObject({
      identifier: 'whatsapp',
      templates: true,
      notice: { text: 'Meta bills messages' },
      templateNotice: 'Meta charges templates',
    });
  });

  it('hides the channel while its feature flag is off', async () => {
    const { service, provider } = webhookSetup();
    provider.featureEnabled = () => false;
    expect(await service.channels('org-1')).toEqual([]);
    expect(await status(service.conversations('org-1', 'int-1'))).toBe(404);
  });

  it('reads conversations and threads from the database, scoped to the workspace', async () => {
    const { service, repository } = webhookSetup();
    repository.conversations.mockResolvedValue([stored()]);
    expect(await service.conversations('org-1', 'int-1')).toEqual({
      access: 'granted',
      conversations: [
        {
          id: '15550001111',
          participant: { id: '15550001111', name: 'Customer' },
          snippet: 'Hello',
          updatedAt: '2026-12-14T10:00:00.000Z',
        },
      ],
    });
    expect(repository.conversations).toHaveBeenCalledWith('org-1', 'int-1', 25);

    repository.thread.mockResolvedValue([
      stored({ platformMessageId: 'wamid.out-1', own: true, text: 'Hi!', status: 'failed', error: 'Billing', sentAt: new Date('2026-12-14T10:05:00.000Z') }),
      stored(),
    ]);
    const thread = await service.messages('org-1', 'int-1', '15550001111');
    expect(repository.thread).toHaveBeenCalledWith('org-1', 'int-1', '15550001111', 50);
    expect(thread.messages.map((item) => item.id)).toEqual(['wamid.in-1', 'wamid.out-1']);
    expect(thread.messages[1]).toMatchObject({ own: true, status: 'failed', error: 'Billing' });
    expect(thread.canReply).toBe(true);
  });

  it('sends inside the 24-hour window and stores the sent message', async () => {
    const { service, provider, repository } = webhookSetup();
    repository.thread.mockResolvedValue([stored()]);
    await service.send('org-1', 'int-1', '15550001111', 'On its way');
    expect(provider.sendConversationMessage).toHaveBeenCalledWith(
      'phone-1',
      'token',
      '15550001111',
      'On its way'
    );
    expect(repository.saveSent).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 'org-1',
        integrationId: 'int-1',
        conversationId: '15550001111',
        platformMessageId: 'sent-1',
        text: 'On its way',
      })
    );
  });

  it('reads the stored inbox without refreshing the token, and refreshes it to send', async () => {
    const { service, repository, integration, refresh } = webhookSetup();
    integration.tokenExpiration = new Date(Date.now() - 1000);
    repository.thread.mockResolvedValue([stored()]);
    await service.conversations('org-1', 'int-1');
    await service.messages('org-1', 'int-1', '15550001111');
    expect(refresh.refresh).not.toHaveBeenCalled();
    refresh.refresh.mockResolvedValue({ accessToken: 'fresh' });
    await service.send('org-1', 'int-1', '15550001111', 'Hi');
    expect(refresh.refresh).toHaveBeenCalledTimes(1);
  });

  it('sends with the current token when the weekly check could not reach the platform', async () => {
    const { service, provider, repository, integration, refresh, integrationService } = webhookSetup();
    integration.tokenExpiration = new Date(Date.now() - 1000);
    repository.thread.mockResolvedValue([stored()]);
    // a full refresh (it is the only one this channel gets), which left the
    // channel ready
    refresh.refresh.mockResolvedValue(false);
    await service.send('org-1', 'int-1', '15550001111', 'Hi');
    expect(refresh.refresh).toHaveBeenCalledWith(integration, '', false);
    expect(provider.sendConversationMessage).toHaveBeenCalledWith('phone-1', 'token', '15550001111', 'Hi');
    // the platform rejected the token: the channel waits for a reconnect
    integrationService.getIntegrationById
      .mockResolvedValueOnce(integration)
      .mockResolvedValueOnce({ ...integration, refreshNeeded: true });
    expect(await status(service.send('org-1', 'int-1', '15550001111', 'Hi'))).toBe(409);
    expect(provider.sendConversationMessage).toHaveBeenCalledTimes(1);
  });

  it('deletes stored messages older than a year', async () => {
    const { service, repository } = webhookSetup();
    expect(await service.deleteExpiredMessages()).toEqual({ deleted: 3 });
    const before: Date = repository.deleteOlderThan.mock.calls[0][0];
    // dayjs() reads the real clock, not the Date.now mock
    const days = (new Date().getTime() - before.getTime()) / 86400000;
    expect(Math.round(days)).toBe(365);
  });

  it('deletes them 5,000 at a time with a heartbeat after each page', async () => {
    const { service, repository } = webhookSetup();
    repository.deleteOlderThan
      .mockResolvedValueOnce({ found: 5000, count: 5000 })
      .mockResolvedValueOnce({ found: 5000, count: 4999 })
      .mockResolvedValueOnce({ found: 12, count: 12 });
    const heartbeat = jest.fn();
    expect(await service.deleteExpiredMessages(heartbeat)).toEqual({ deleted: 10011 });
    expect(repository.deleteOlderThan).toHaveBeenCalledTimes(3);
    expect(repository.deleteOlderThan.mock.calls.every((call: any[]) => call[1] === 5000)).toBe(true);
    expect(heartbeat).toHaveBeenCalledTimes(3);
  });

  it('only reads and answers a stored conversation of the channel, never listing the platform', async () => {
    const { service, provider, repository } = webhookSetup();
    repository.hasConversation.mockResolvedValue(false);
    expect(await status(service.messages('org-1', 'int-1', '15550009999'))).toBe(404);
    // a free-form message to a number nobody wrote from is refused
    expect(await status(service.send('org-1', 'int-1', '15550009999', 'Hi'))).toBe(404);
    expect(provider.sendConversationMessage).not.toHaveBeenCalled();
    expect(repository.hasConversation).toHaveBeenCalledWith('org-1', 'int-1', '15550009999');
    expect(repository.thread).not.toHaveBeenCalled();
  });

  it('reads and answers a stored conversation with a message from the other person', async () => {
    const { service, provider, repository } = webhookSetup();
    repository.thread.mockResolvedValue([stored()]);
    expect(await service.messages('org-1', 'int-1', '15550001111')).toMatchObject({
      canReply: true,
      closesAt: '2026-12-15T10:00:00.000Z',
    });
    await service.send('org-1', 'int-1', '15550001111', 'Thanks!');
    expect(provider.sendConversationMessage).toHaveBeenCalledWith('phone-1', 'token', '15550001111', 'Thanks!');
  });

  it('treats a stored conversation with no message from them as closed, not unknown', async () => {
    const { service, provider, repository } = webhookSetup();
    // only a template the channel sent: the person never wrote
    repository.latestInbound.mockResolvedValue(null);
    repository.thread.mockResolvedValue([stored({ own: true, text: 'Your order shipped' })]);
    const thread = await service.messages('org-1', 'int-1', '15550001111');
    expect(thread.canReply).toBe(false);
    expect(thread).not.toHaveProperty('unknown');
    expect(await status(service.send('org-1', 'int-1', '15550001111', 'Hi'))).toBe(409);
    expect(provider.sendConversationMessage).not.toHaveBeenCalled();
  });

  it('refuses a free-form reply outside the window', async () => {
    const { service, provider, repository } = webhookSetup();
    repository.latestInbound.mockResolvedValue({ sentAt: new Date('2026-12-13T11:00:00Z') });
    repository.thread.mockResolvedValue([
      stored({ sentAt: new Date('2026-12-13T11:00:00.000Z') }),
    ]);
    expect(await status(service.send('org-1', 'int-1', '15550001111', 'Hi'))).toBe(409);
    expect(provider.sendConversationMessage).not.toHaveBeenCalled();
  });

  it('shows a billing failure plainly with its own status', async () => {
    const { service, provider, repository } = webhookSetup();
    repository.thread.mockResolvedValue([stored()]);
    provider.sendConversationMessage.mockRejectedValue(
      new MessagingFailed('billing', 'Add a payment method in Meta Billing Hub')
    );
    const err = await service
      .send('org-1', 'int-1', '15550001111', 'Hi')
      .catch((e) => e);
    // never 402, which the app shows as PostDelegate's own plan limit
    expect(err.getStatus()).toBe(422);
    expect(err.message).toBe('Add a payment method in Meta Billing Hub');
  });

  it('sends one approved template without variables to one number', async () => {
    const { service, provider, repository } = webhookSetup();
    const sent = await service.sendTemplate('org-1', 'int-1', {
      to: '+1 (555) 000-2222',
      name: 'order_ready',
      language: 'en_US',
    });
    expect(provider.sendMessageTemplate).toHaveBeenCalledWith('phone-1', 'token', '15550002222', {
      name: 'order_ready',
      language: 'en_US',
    });
    expect(sent).toMatchObject({ id: 'wamid.t-1', conversationId: '15550002222', own: true });
    expect(repository.saveSent).toHaveBeenCalledWith(
      expect.objectContaining({ conversationId: '15550002222', text: 'Your order is ready.' })
    );
  });

  it('files the template under the id WhatsApp gives the person', async () => {
    const { service, provider, repository } = webhookSetup();
    provider.sendMessageTemplate.mockResolvedValue({ id: 'wamid.t-2', conversationId: '5511900001111' });
    const sent = await service.sendTemplate('org-1', 'int-1', {
      to: '+55 11 0000-1111',
      name: 'order_ready',
      language: 'en_US',
    });
    expect(sent.conversationId).toBe('5511900001111');
    expect(repository.saveSent).toHaveBeenCalledWith(
      expect.objectContaining({ conversationId: '5511900001111' })
    );
  });

  it('sends a template to someone already in a conversation by their id', async () => {
    const { service, provider, repository } = webhookSetup();
    repository.thread.mockResolvedValue([stored({ conversationId: 'US.123' })]);
    await service.sendTemplate('org-1', 'int-1', { to: 'US.123', name: 'order_ready', language: 'en_US' });
    expect(provider.sendMessageTemplate).toHaveBeenCalledWith('phone-1', 'token', 'US.123', expect.anything());
  });

  it('refuses templates that are not approved or need variables', async () => {
    const { service, provider } = webhookSetup();
    provider.messageTemplates.mockResolvedValue([
      template({ status: 'PENDING' }),
      template({ name: 'with_vars', variables: 1 }),
    ]);
    expect(
      await status(service.sendTemplate('org-1', 'int-1', { to: '15550002222', name: 'order_ready', language: 'en_US' }))
    ).toBe(400);
    expect(
      await status(service.sendTemplate('org-1', 'int-1', { to: '15550002222', name: 'with_vars', language: 'en_US' }))
    ).toBe(400);
    expect(
      await status(service.sendTemplate('org-1', 'int-1', { to: 'not a number!', name: 'order_ready', language: 'en_US' }))
    ).toBe(400);
    // not a phone number and nobody the channel has talked to
    expect(
      await status(service.sendTemplate('org-1', 'int-1', { to: '12', name: 'order_ready', language: 'en_US' }))
    ).toBe(400);
    expect(provider.sendMessageTemplate).not.toHaveBeenCalled();
  });

  it('submits a text template and refuses bad names or variables', async () => {
    const { service, provider } = webhookSetup();
    await service.createTemplate('org-1', 'int-1', {
      name: 'Order_Ready',
      language: 'en_US',
      category: 'UTILITY',
      body: ' Your order is ready. ',
    });
    expect(provider.createMessageTemplate).toHaveBeenCalledWith('phone-1', 'token', {
      name: 'order_ready',
      language: 'en_US',
      category: 'UTILITY',
      body: 'Your order is ready.',
    });
    expect(
      await status(service.createTemplate('org-1', 'int-1', { name: 'bad name', language: 'en_US', category: 'UTILITY', body: 'x' }))
    ).toBe(400);
    expect(
      await status(service.createTemplate('org-1', 'int-1', { name: 'ok', language: 'en_US', category: 'UTILITY', body: 'Hi {{1}}' }))
    ).toBe(400);
  });

  it('takes ids with a dot but never a bare dot path', async () => {
    const { service, repository } = webhookSetup();
    await service.messages('org-1', 'int-1', 'US.1234567890');
    expect(repository.thread).toHaveBeenCalledWith('org-1', 'int-1', 'US.1234567890', 50);
    expect(await status(service.messages('org-1', 'int-1', '..'))).toBe(400);
  });

  it('has no templates for providers without them', async () => {
    const { service } = setup();
    expect(await status(service.templates('org-1', 'int-1'))).toBe(404);
  });
});

describe('MessagesService webhook', () => {
  const raw = Buffer.from(JSON.stringify({ object: 'whatsapp_business_account' }));
  const env = process.env;
  beforeEach(() => {
    process.env = { ...env, PD_FF_MESSAGES: 'on' };
  });
  afterEach(() => {
    process.env = env;
  });

  it('stays closed while the Messages inbox is off', async () => {
    const { service, provider } = webhookSetup();
    delete process.env.PD_FF_MESSAGES;
    expect(() => service.webhookChallenge('whatsapp', {})).toThrow(NotFoundException);
    expect(await status(service.webhook('whatsapp', raw, {}))).toBe(404);
    expect(provider.messagesWebhookValid).not.toHaveBeenCalled();
  });

  it('echoes the challenge only for a webhook provider that accepts it', () => {
    const { service, provider, manager } = webhookSetup();
    expect(service.webhookChallenge('whatsapp', { 'hub.challenge': 'c' })).toBe('challenge-1');
    provider.messagesWebhookChallenge.mockReturnValue(undefined);
    expect(() => service.webhookChallenge('whatsapp', {})).toThrow(NotFoundException);
    manager.getSocialIntegration.mockReturnValue({ identifier: 'x' });
    expect(() => service.webhookChallenge('x', {})).toThrow(NotFoundException);
  });

  it('refuses an unsigned delivery and an unknown or switched-off provider', async () => {
    const { service, provider, manager } = webhookSetup();
    provider.messagesWebhookValid.mockReturnValue(false);
    expect(await status(service.webhook('whatsapp', raw, {}))).toBe(401);
    expect(provider.parseMessagesWebhook).not.toHaveBeenCalled();
    provider.featureEnabled = () => false;
    expect(await status(service.webhook('whatsapp', raw, {}))).toBe(404);
    manager.getSocialIntegration.mockReturnValue(undefined);
    expect(await status(service.webhook('nope', raw, {}))).toBe(404);
  });

  it('stores messages and applies statuses only for the unique current owner', async () => {
    const { service, provider, repository, integrationService } = webhookSetup();
    integrationService.getMessagingChannelsByInternalId.mockImplementation(async (_: string, id: string) =>
      id === 'phone-1'
        ? [inboxOwner]
        : []
    );
    provider.parseMessagesWebhook.mockReturnValue([
      {
        type: 'message',
        channelId: 'phone-1',
        accountId: 'waba-1',
        conversationId: '15550001111',
        participantName: 'Customer',
        message: { id: 'wamid.in-1', text: 'Hello', createdAt: '2026-12-14T10:00:00.000Z' },
      },
      {
        type: 'message',
        channelId: 'phone-1',
        accountId: 'waba-1',
        conversationId: '15550001111',
        participantName: 'Customer',
        message: { id: 'wamid.in-2', text: 'Still there?', createdAt: '2026-12-14T10:01:00.000Z' },
      },
      {
        type: 'status',
        channelId: 'phone-1',
        accountId: 'waba-1',
        messageId: 'wamid.out-1',
        status: 'failed',
        error: 'Billing',
        conversationId: '15550001111',
        sentAt: '2026-12-14T10:02:00.000Z',
      },
      { type: 'status', channelId: 'phone-unknown', accountId: 'waba-1', messageId: 'wamid.x', status: 'read', sentAt: '2026-12-14T10:02:00Z' },
    ]);
    expect(await service.webhook('whatsapp', raw, {})).toEqual({ received: 4 });
    // one lookup per number and account, matched on both
    expect(integrationService.getMessagingChannelsByInternalId).toHaveBeenCalledTimes(2);
    expect(integrationService.getMessagingChannelsByInternalId).toHaveBeenCalledWith('whatsapp', 'phone-1', 'waba-1');
    // every message of the delivery in one write
    expect(repository.saveMessages).toHaveBeenCalledTimes(1);
    expect(repository.saveMessages).toHaveBeenCalledWith([
      expect.objectContaining({ owner: inboxOwner, organizationId: 'org-1', integrationId: 'int-1', own: false, platformMessageId: 'wamid.in-1' }),
      expect.objectContaining({ owner: inboxOwner, integrationId: 'int-1', platformMessageId: 'wamid.in-2' }),
    ]);
    expect(repository.updateStatus).toHaveBeenCalledTimes(1);
    expect(repository.updateStatus).toHaveBeenCalledWith(
      inboxOwner, 'wamid.out-1', 'failed', new Date('2026-12-14T10:02:00.000Z'), 'Billing'
    );
  });

  it.each([
    ['multiple owners', [inboxOwner, { ...inboxOwner, id: 'other', organizationId: 'other' }]],
    ['legacy row', [{ ...inboxOwner, messagingGeneration: null }]],
    ['unknown start', [{ ...inboxOwner, messagingConnectedAt: null }]],
    ['another account', [{ ...inboxOwner, rootInternalId: 'waba-2' }]],
    ['reconnect in the event second', [{ ...inboxOwner, messagingConnectedAt: new Date(now - 3600000) }]],
  ] as const)('suppresses inbound and status events with %s', async (_, matches) => {
    const { service, provider, repository, integrationService } = webhookSetup();
    integrationService.getMessagingChannelsByInternalId.mockResolvedValue(matches);
    const common = { channelId: 'phone-1', accountId: 'waba-1' };
    const sentAt = new Date(now - 3600000 + 500).toISOString();
    provider.parseMessagesWebhook.mockReturnValue([
      { ...common, type: 'message', message: { id: 'wamid.old', createdAt: sentAt } },
      { ...common, type: 'status', messageId: 'wamid.old', sentAt, status: 'read' },
    ]);
    await service.webhook('whatsapp', raw, {});
    expect(repository.saveMessages).not.toHaveBeenCalled();
    expect(repository.updateStatus).not.toHaveBeenCalled();
  });

  it('does not retain receipts or messages missing account or trustworthy event time', async () => {
    const { service, provider, repository, integrationService } = webhookSetup();
    integrationService.getMessagingChannelsByInternalId.mockResolvedValue([inboxOwner]);
    provider.parseMessagesWebhook.mockReturnValue([
      { type: 'message', channelId: 'phone-1', message: { id: 'wamid.x', createdAt: new Date(now).toISOString() } },
      { type: 'status', channelId: 'phone-1', accountId: 'waba-1', messageId: 'wamid.y', status: 'read' },
      { type: 'status', channelId: 'phone-1', accountId: 'waba-1', messageId: 'wamid.z', status: 'failed', sentAt: new Date(now + 3600000).toISOString() },
    ]);
    await service.webhook('whatsapp', raw, {});
    expect(repository.saveMessages).not.toHaveBeenCalled();
    expect(repository.updateStatus).not.toHaveBeenCalled();
  });

  it('answers 503 when the delivery cannot be stored, so Meta retries it', async () => {
    const { service, provider, repository, integrationService } = webhookSetup();
    integrationService.getMessagingChannelsByInternalId.mockResolvedValue([inboxOwner]);
    provider.parseMessagesWebhook.mockReturnValue([
      {
        type: 'message',
        channelId: 'phone-1',
        accountId: 'waba-1',
        conversationId: '1',
        participantName: '',
        message: { id: 'w', text: '', createdAt: '2026-12-14T10:00:00.000Z' },
      },
    ]);
    repository.saveMessages.mockRejectedValue(new Error('db down'));
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(await status(service.webhook('whatsapp', raw, {}))).toBe(503);
  });
});

it('REVIEW – a delayed inbound message must not follow a number into a different workspace', async () => {
  const oldEnv = process.env;
  process.env = { ...oldEnv, PD_FF_MESSAGES: 'on' };
  try {
    const { service, provider, repository, integrationService } = webhookSetup();
    const original = { ...inboxOwner, id: 'one', organizationId: 'first', createdAt: new Date(now - 4*3600000) };
    const replacement = { ...inboxOwner, id: 'two', organizationId: 'second', createdAt: new Date(now - 3600000),
      messagingGeneration: 'grant-2', messagingConnectedAt: new Date(now - 3600000) };
    const raw = Buffer.from(JSON.stringify({ object: 'whatsapp_business_account' }));
    provider.parseMessagesWebhook.mockReturnValue([{
      type: 'message', channelId: 'phone-1', accountId: 'waba-1',
      conversationId: '15550001111', participantName: 'Customer',
      message: { id: 'wamid.retry', text: 'Sample', createdAt: new Date(now - 2*3600000).toISOString() }
    }]);
    integrationService.getMessagingChannelsByInternalId.mockResolvedValueOnce([original]).mockResolvedValueOnce([replacement]);
    await service.webhook('whatsapp', raw, {});
    await service.webhook('whatsapp', raw, {});
    const owners = repository.saveMessages.mock.calls.flatMap(([rows]) => rows.map((r: any) => r.organizationId));
    expect(owners).toEqual(['first']);
  } finally { process.env = oldEnv; }
});

it('REVIEW – 50 recent outgoing replies must not hide an inbound message inside the reply window', async () => {
  const { service, repository } = webhookSetup();
  const history = Array.from({length: 50}, (_, i) =>
    stored({ own: true, platformMessageId: 'out'+i, sentAt: new Date(now-60000*(i+1)) })
  ).concat([stored({own:false, sentAt:new Date(now-3600000)})]);
  repository.thread.mockImplementation(async (_org, _channel, _id, limit) => history.slice(0,limit));
  repository.latestInbound.mockResolvedValue({ sentAt: history[50].sentAt });
  const thread = await service.messages('org-1','int-1','15550001111');
  expect(thread.canReply).toBe(true);
  expect(thread.messages).toHaveLength(50);
  expect(thread.closesAt).toBe(new Date(now + 23 * 3600000).toISOString());
  await service.send('org-1', 'int-1', '15550001111', 'Hi');
  expect(repository.latestInbound).toHaveBeenCalledTimes(2);
  expect(repository.latestInbound).toHaveBeenCalledWith('org-1', 'int-1', '15550001111');
});

it('rechecks a connection changed during template lookup before sending', async () => {
  const { integration, integrationService, provider, service } = webhookSetup();
  integrationService.getIntegrationById.mockResolvedValueOnce(integration)
    .mockResolvedValueOnce({ ...integration, messagingGeneration: 'new grant' });
  expect(await status(service.sendTemplate('org-1', 'int-1', {
    name: 'order_ready', language: 'en_US', to: '15550001111',
  }))).toBe(409);
  expect(provider.sendMessageTemplate).not.toHaveBeenCalled();
});

it('never stores or reports an empty send receipt as confirmed', async () => {
  const { provider, service, repository } = webhookSetup();
  provider.sendConversationMessage.mockResolvedValue({ id: ' ' });
  provider.sendMessageTemplate.mockResolvedValue({});
  expect(await status(service.send('org-1', 'int-1', '15550001111', 'Hello'))).toBe(504);
  expect(await status(service.sendTemplate('org-1', 'int-1', {
    name: 'order_ready', language: 'en_US', to: '15550001111',
  }))).toBe(504);
  expect(repository.saveSent).not.toHaveBeenCalled();
});
