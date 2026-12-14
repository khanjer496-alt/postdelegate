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
  };
  const manager = { getSocialIntegration: jest.fn().mockReturnValue(provider) };
  const refresh = { refresh: jest.fn() };
  const service = new MessagesService(
    integrationService as any,
    manager as any,
    refresh as any
  );
  return { service, provider, integration, integrationService, manager, refresh };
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
