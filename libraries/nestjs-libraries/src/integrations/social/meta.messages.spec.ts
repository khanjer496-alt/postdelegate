import 'reflect-metadata';
import {
  FacebookProvider,
  metaMessagingFailure,
} from '@gitroom/nestjs-libraries/integrations/social/facebook.provider';
import { InstagramStandaloneProvider } from '@gitroom/nestjs-libraries/integrations/social/instagram.standalone.provider';
import { MessagingFailed } from '@gitroom/nestjs-libraries/integrations/social.abstract';

// Only the Graph calls are replaced, the messaging methods run as is
const graph = (answer: (url: string, init: any) => { status?: number; body: any }) => {
  const calls: { url: string; init: any }[] = [];
  const spy = jest.spyOn(global, 'fetch').mockImplementation(async (url: any, init: any = {}) => {
    calls.push({ url: String(url), init });
    const { status = 200, body } = answer(String(url), init);
    return { ok: status < 400, status, json: async () => body } as any;
  });
  return { calls, spy };
};

afterEach(() => {
  jest.restoreAllMocks();
});

const fbMessage = (over: any = {}) => ({
  id: 'm_1',
  created_time: '2026-12-14T10:00:00+0000',
  from: { id: 'psid-1', name: 'Fan' },
  to: { data: [{ id: 'page-1', name: 'Brand' }] },
  message: 'Is this in stock?',
  ...over,
});

describe('Meta messaging scopes', () => {
  const original = process.env;
  beforeEach(() => {
    process.env = { ...original };
  });
  afterEach(() => {
    process.env = original;
  });

  it('requests no messaging permission by default', () => {
    delete process.env.FACEBOOK_OPTIONAL_SCOPES;
    delete process.env.INSTAGRAM_STANDALONE_OPTIONAL_SCOPES;
    const facebook = new FacebookProvider();
    const instagram = new InstagramStandaloneProvider();
    expect(facebook.scopes).not.toContain('pages_messaging');
    expect(instagram.scopes).not.toContain('instagram_business_manage_messages');
    expect(facebook.messagesAvailable).toBe(false);
    expect(instagram.messagesAvailable).toBe(false);
  });

  it('turns the inbox on only when the optional scopes list the permissions', () => {
    process.env.INSTAGRAM_STANDALONE_OPTIONAL_SCOPES = 'instagram_business_manage_messages';
    process.env.FACEBOOK_OPTIONAL_SCOPES = 'pages_messaging';
    expect(new InstagramStandaloneProvider().messagesAvailable).toBe(true);
    // Meta lists pages_manage_metadata for reading a Page's conversations
    expect(new FacebookProvider().messagesAvailable).toBe(false);
    process.env.FACEBOOK_OPTIONAL_SCOPES = 'pages_messaging,pages_manage_metadata';
    const facebook = new FacebookProvider();
    expect(facebook.messagesAvailable).toBe(true);
    expect(facebook.scopes).toEqual([
      'pages_show_list',
      'pages_manage_posts',
      'pages_read_engagement',
      'pages_manage_metadata',
      'pages_messaging',
    ]);
  });
});

describe('metaMessagingFailure', () => {
  it('maps Meta errors to what the inbox shows', () => {
    expect(metaMessagingFailure(10, 2018278)).toBe('window');
    expect(metaMessagingFailure(10, 2534022)).toBe('window');
    // a refused permission: the inbox checks whether the token holds it
    expect(metaMessagingFailure(10)).toBe('permission');
    // the app itself may not message yet: reconnecting would not help
    expect(metaMessagingFailure(200, 2018028)).toBe('unavailable');
    expect(metaMessagingFailure(3)).toBe('unavailable');
    expect(metaMessagingFailure(230)).toBe('permission');
    expect(metaMessagingFailure(190, 463)).toBe('reconnect');
    expect(metaMessagingFailure(102)).toBe('reconnect');
    expect(metaMessagingFailure(200)).toBe('permission');
    // rate limits are not fixed by reconnecting
    expect(metaMessagingFailure(4)).toBe('unavailable');
    expect(metaMessagingFailure(17)).toBe('unavailable');
    expect(metaMessagingFailure(613)).toBe('unavailable');
    expect(metaMessagingFailure(551)).toBe('unavailable');
    expect(metaMessagingFailure(undefined)).toBe('unavailable');
  });
});

describe('FacebookProvider Messenger inbox', () => {
  it('lists the Page conversations with the other person and the newest message', async () => {
    const { calls } = graph(() => ({
      body: {
        data: [
          {
            id: 't_1',
            updated_time: '2026-12-14T10:00:00+0000',
            participants: { data: [{ id: 'page-1', name: 'Brand' }, { id: 'psid-1', name: 'Fan' }] },
            messages: { data: [fbMessage()] },
          },
        ],
      },
    }));
    const list = await new FacebookProvider().listConversations('page-1', 'page-token', 25);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toMatch(
      /^https:\/\/graph\.facebook\.com\/v[\d.]+\/page-1\/conversations\?platform=messenger&limit=25&access_token=page-token&fields=/
    );
    expect(list).toEqual([
      {
        id: 't_1',
        participant: { id: 'psid-1', name: 'Fan' },
        snippet: 'Is this in stock?',
        updatedAt: '2026-12-14T10:00:00.000Z',
      },
    ]);
  });

  it.each([
    '(#100) Tried accessing nonexisting field (messages)',
    'Invalid parameter',
    '(#100) The parameter limit is not supported here',
  ])('lists with the documented fields only, without the last messages, when Meta answers code 100: %s', async (message) => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { calls } = graph((url) => {
      if (url.includes('/conversations?') && url.includes('messages.limit')) {
        return { status: 400, body: { error: { code: 100, message } } };
      }
      return {
        body: {
          data: [
            {
              id: 't_1',
              updated_time: '2026-12-14T10:00:00+0000',
              participants: { data: [{ id: 'page-1', name: 'Brand' }, { id: 'psid-1', name: 'Fan' }] },
            },
          ],
        },
      };
    });
    const [conversation] = await new FacebookProvider().listConversations('page-1', 'page-token', 25);
    // no read per conversation for its last message
    expect(calls).toHaveLength(2);
    expect(decodeURIComponent(calls[1].url)).toContain('fields=id,updated_time,participants');
    expect(warn).toHaveBeenCalledTimes(1);
    expect(conversation.participant).toEqual({ id: 'psid-1', name: 'Fan' });
    expect(conversation.snippet).toBe('');
    // the fallback is for that request only: the next listing asks for the
    // expanded fields again
    calls.length = 0;
    await new FacebookProvider().listConversations('page-1', 'page-token', 25);
    expect(calls[0].url).toContain('fields=');
  });

  it('never falls back for a deleted or unknown id, and keeps expansion on', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const { calls } = graph((url) =>
      url.includes('/gone?')
        ? { status: 400, body: { error: { code: 100, error_subcode: 33, message: 'Unsupported get request. Object does not exist' } } }
        : {
            body: {
              id: 't_1',
              participants: { data: [{ id: 'page-1' }, { id: 'psid-1', name: 'Fan' }] },
              messages: { data: [fbMessage()] },
            },
          }
    );
    await expect(
      new FacebookProvider().conversationMessages('page-1', 'page-token', 'gone')
    ).rejects.toMatchObject({ reason: 'unavailable' });
    expect(calls).toHaveLength(1);
    calls.length = 0;
    await new FacebookProvider().conversationMessages('page-1', 'page-token', 't_1');
    expect(calls).toHaveLength(1);
    expect(decodeURIComponent(calls[0].url)).toContain('messages.limit(20)');
  });

  it('reads message details one at a time and skips only deleted ones', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    let open = 0;
    let most = 0;
    const answer = (url: string) => {
      // a field error on the expanded thread read switches this request to
      // the documented reads
      if (url.includes('/t_1?') && url.includes('limit')) {
        return { status: 400, body: { error: { code: 100, message: 'Unknown path components' } } };
      }
      if (url.includes('/t_1?')) {
        return { status: 200, body: { messages: { data: [{ id: 'm_1' }, { id: 'm_gone' }, { id: 'm_3' }] } } };
      }
      if (url.includes('/m_gone?')) {
        return { status: 400, body: { error: { code: 100, error_subcode: 33 } } };
      }
      return { status: 200, body: fbMessage({ id: url.includes('/m_3?') ? 'm_3' : 'm_1' }) };
    };
    jest.spyOn(global, 'fetch').mockImplementation(async (url: any) => {
      open++;
      most = Math.max(most, open);
      await new Promise((resolve) => setTimeout(resolve, 5));
      open--;
      const { status, body } = answer(String(url));
      return { ok: status < 400, status, json: async () => body } as any;
    });
    const thread = await new FacebookProvider().conversationMessages('page-1', 'page-token', 't_1');
    expect(thread.messages.map((message) => message.id).sort()).toEqual(['m_1', 'm_3']);
    expect(most).toBe(1);
  });

  it('spaces the message reads out and gives up on a read that runs out of time', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    let clock = Date.now();
    jest.spyOn(Date, 'now').mockImplementation(() => clock);
    const reads: number[] = [];
    const { calls } = graph((url) => {
      if (url.includes('/t_1?') && url.includes('limit')) {
        return { status: 400, body: { error: { code: 100, message: 'Some other wording' } } };
      }
      if (url.includes('/t_1?')) {
        return { body: { messages: { data: Array.from({ length: 20 }, (_, i) => ({ id: `m_${i}` })) } } };
      }
      reads.push(performance.now());
      // every read takes 10 seconds of the 25-second budget
      clock += 10_000;
      return { body: fbMessage() };
    });
    await expect(
      new FacebookProvider().conversationMessages('page-1', 'page-token', 't_1')
    ).rejects.toMatchObject({ reason: 'unavailable' });
    // three reads start inside the budget, the fourth is never made
    expect(reads).toHaveLength(3);
    expect(reads[1] - reads[0]).toBeGreaterThanOrEqual(450);
    expect(calls.every((call) => call.init.signal)).toBe(true);
  });

  it('fails the whole thread read on a rate limit instead of dropping messages', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    graph((url) => {
      if (url.includes('/t_1?') && url.includes('limit')) {
        return { status: 400, body: { error: { code: 100, message: 'Unknown field' } } };
      }
      if (url.includes('/t_1?')) {
        return { body: { messages: { data: [{ id: 'm_1' }, { id: 'm_2' }] } } };
      }
      if (url.includes('/m_2?')) {
        return { status: 400, body: { error: { code: 613, message: 'Calls to this api have exceeded the rate limit.' } } };
      }
      return { body: fbMessage() };
    });
    await expect(
      new FacebookProvider().conversationMessages('page-1', 'page-token', 't_1')
    ).rejects.toMatchObject({ reason: 'unavailable' });
  });

  it('answers a send without a response as unconfirmed, sent once', async () => {
    const spy = jest.spyOn(global, 'fetch').mockRejectedValue(new Error('The operation was aborted due to timeout'));
    await expect(
      new FacebookProvider().sendConversationMessage('page-1', 'page-token', 'psid-1', 'Hello')
    ).rejects.toMatchObject({ reason: 'unconfirmed' });
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('tells a missing permission from a granted one with the app token', async () => {
    process.env.FACEBOOK_APP_ID = 'app';
    process.env.FACEBOOK_APP_SECRET = 'secret';
    const { calls } = graph(() => ({
      body: { data: { is_valid: true, scopes: ['pages_show_list', 'pages_messaging', 'pages_manage_metadata'] } },
    }));
    expect(await new FacebookProvider().messagingPermissionGranted('page-1', 'page-token')).toBe(true);
    expect(calls[0].url).toContain('debug_token?input_token=page-token&access_token=app|secret');
    // kept a few minutes for the same Page and token
    expect(await new FacebookProvider().messagingPermissionGranted('page-1', 'page-token')).toBe(true);
    expect(calls).toHaveLength(1);
    graph(() => ({ body: { data: { is_valid: true, scopes: ['pages_show_list'] } } }));
    // a new token (a reconnect) is checked again
    expect(await new FacebookProvider().messagingPermissionGranted('page-1', 'new-token')).toBe(false);
    graph(() => ({ status: 500, body: {} }));
    expect(await new FacebookProvider().messagingPermissionGranted('page-2', 'page-token')).toBeUndefined();
  });

  it('reads a thread oldest first and marks the Page own messages', async () => {
    graph(() => ({
      body: {
        id: 't_1',
        participants: { data: [{ id: 'page-1' }, { id: 'psid-1', name: 'Fan' }] },
        messages: {
          data: [
            fbMessage({ id: 'm_2', from: { id: 'page-1', name: 'Brand' }, message: 'Yes!', created_time: '2026-12-14T10:05:00+0000' }),
            fbMessage(),
          ],
        },
      },
    }));
    const thread = await new FacebookProvider().conversationMessages('page-1', 'page-token', 't_1');
    expect(thread.participant).toEqual({ id: 'psid-1', name: 'Fan' });
    expect(thread.messages).toEqual([
      { id: 'm_1', text: 'Is this in stock?', createdAt: '2026-12-14T10:00:00.000Z', own: false },
      { id: 'm_2', text: 'Yes!', createdAt: '2026-12-14T10:05:00.000Z', own: true },
    ]);
  });

  it('sends one standard RESPONSE message and never retries it', async () => {
    const { calls } = graph(() => ({ status: 500, body: { error: { code: 2, message: 'Service temporarily unavailable' } } }));
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    // a Meta server error: the message may have gone out
    await expect(
      new FacebookProvider().sendConversationMessage('page-1', 'page-token', 'psid-1', 'Hello')
    ).rejects.toEqual(new MessagingFailed('unconfirmed'));
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toMatch(/\/page-1\/messages\?access_token=page-token$/);
    expect(JSON.parse(calls[0].init.body)).toEqual({
      recipient: { id: 'psid-1' },
      messaging_type: 'RESPONSE',
      message: { text: 'Hello' },
    });
  });

  it('reports a refused permission without the response', async () => {
    graph(() => ({ status: 403, body: { error: { code: 230, message: 'Requires pages_messaging permission token=secret' } } }));
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const failure = await new FacebookProvider()
      .listConversations('page-1', 'page-token', 25)
      .catch((err) => err);
    expect(failure).toBeInstanceOf(MessagingFailed);
    expect(failure.reason).toBe('permission');
    expect(failure.message).not.toContain('secret');
  });
});

describe('InstagramStandaloneProvider inbox', () => {
  it('reads the Instagram Login inbox on graph.instagram.com with the account own username', async () => {
    const { calls } = graph((url) => {
      if (url.includes('/me?')) return { body: { user_id: 'ig-1', username: 'brand' } };
      return {
        body: {
          data: [
            {
              id: 'aWdfZAG06',
              updated_time: 1765706400,
              participants: { data: [{ id: 'other-id-of-brand', username: 'brand' }, { id: 'igsid-1', username: 'fan' }] },
              messages: {
                data: [
                  {
                    id: 'm_1',
                    created_time: '2026-12-14T10:00:00+0000',
                    from: { id: 'igsid-1', username: 'fan' },
                    to: { data: [{ id: 'ig-1', username: 'brand' }] },
                    message: 'hey',
                  },
                ],
              },
            },
          ],
        },
      };
    });
    const list = await new InstagramStandaloneProvider().listConversations('ig-1', 'ig-token___x', 25);
    expect(calls[1].url).toMatch(
      /^https:\/\/graph\.instagram\.com\/v[\d.]+\/ig-1\/conversations\?platform=instagram&limit=25&access_token=ig-token&fields=/
    );
    expect(list).toEqual([
      {
        id: 'aWdfZAG06',
        participant: { id: 'igsid-1', name: 'fan', username: 'fan' },
        snippet: 'hey',
        updatedAt: new Date(1765706400 * 1000).toISOString(),
      },
    ]);
  });

  it('marks its own messages by username within a thread', async () => {
    graph((url) => {
      if (url.includes('/me?')) return { body: { user_id: 'ig-3', username: 'brand' } };
      return {
        body: {
          id: 'conv',
          participants: { data: [{ id: 'other-id-of-brand', username: 'brand' }, { id: 'igsid-1', username: 'fan' }] },
          messages: {
            data: [
              { id: 'm_2', created_time: '2026-12-14T10:05:00+0000', from: { id: 'other-id-of-brand', username: 'brand' }, message: 'Hi!' },
              { id: 'm_1', created_time: '2026-12-14T10:00:00+0000', from: { id: 'igsid-1', username: 'fan' }, message: 'hey' },
            ],
          },
        },
      };
    });
    const thread = await new InstagramStandaloneProvider().conversationMessages('ig-3', 'ig-token', 'conv');
    expect(thread.participant.id).toBe('igsid-1');
    expect(thread.messages.map((message) => [message.id, message.own])).toEqual([
      ['m_1', false],
      ['m_2', true],
    ]);
  });

  it('stops when the account itself can no longer be read', async () => {
    graph(() => ({ status: 400, body: { error: { code: 190, message: 'expired' } } }));
    await expect(
      new InstagramStandaloneProvider().listConversations('ig-2', 'expired-token', 25)
    ).rejects.toMatchObject({ reason: 'reconnect' });
  });

  it('sends a DM through the Instagram send API without a message tag', async () => {
    const { calls } = graph(() => ({ body: { recipient_id: 'igsid-1', message_id: 'mid-1' } }));
    const sent = await new InstagramStandaloneProvider().sendConversationMessage('ig-1', 'ig-token___x', 'igsid-1', 'Thanks!');
    expect(sent).toEqual({ id: 'mid-1' });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toMatch(/^https:\/\/graph\.instagram\.com\/v[\d.]+\/ig-1\/messages\?access_token=ig-token$/);
    expect(JSON.parse(calls[0].init.body)).toEqual({
      recipient: { id: 'igsid-1' },
      message: { text: 'Thanks!' },
    });
  });

  it('maps an outside-window refusal so the inbox can explain it', async () => {
    graph(() => ({ status: 400, body: { error: { code: 10, error_subcode: 2534022 } } }));
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    await expect(
      new InstagramStandaloneProvider().sendConversationMessage('ig-1', 'ig-token', 'igsid-1', 'Late')
    ).rejects.toMatchObject({ reason: 'window' });
  });
});

it('REVIEW – a 2xx DM response without a message ID is unconfirmed', async () => {
  graph(() => ({body: {}}));
  await expect(new FacebookProvider().sendConversationMessage('page-1','page-token','psid-1','Hello')).rejects.toMatchObject({ reason: 'unconfirmed' });
});

it.each(['', '  ', 123])('rejects an unconfirmed Instagram reply receipt %j', async (message_id) => {
  graph(() => ({ body: { message_id } }));
  await expect(
    new InstagramStandaloneProvider().sendConversationMessage('ig-1', 'token', 'person', 'Hello')
  ).rejects.toMatchObject({ reason: 'unconfirmed' });
});
