import 'reflect-metadata';
import { createHmac } from 'crypto';
import {
  WhatsappProvider,
  whatsappFailure,
} from '@gitroom/nestjs-libraries/integrations/social/whatsapp.provider';
import {
  MessagingFailed,
  RefreshTransient,
} from '@gitroom/nestjs-libraries/integrations/social.abstract';

// Only the Graph calls are replaced, the provider runs as is. Nothing here
// reaches Meta or sends a message.
const graph = (answer: (url: string, init: any) => { status?: number; body: any }) => {
  const calls: { url: string; init: any }[] = [];
  jest.spyOn(global, 'fetch').mockImplementation(async (url: any, init: any = {}) => {
    calls.push({ url: String(url), init });
    const { status = 200, body } = answer(String(url), init);
    return { ok: status < 400, status, json: async () => body } as any;
  });
  return calls;
};

const original = process.env;
beforeEach(() => {
  process.env = {
    ...original,
    PD_FF_MESSAGES: 'on',
    PD_FF_WHATSAPP: 'on',
    FACEBOOK_APP_ID: 'app-1',
    FACEBOOK_APP_SECRET: 'secret-1',
    WHATSAPP_CONFIG_ID: 'config-1',
    WHATSAPP_WEBHOOK_VERIFY_TOKEN: 'verify-1',
    FRONTEND_URL: 'https://app.example.com',
  };
});
afterEach(() => {
  process.env = original;
  jest.restoreAllMocks();
});

const provider = () => new WhatsappProvider();

describe('WhatsappProvider', () => {
  it('is off unless PD_FF_WHATSAPP is on and never posts', async () => {
    delete process.env.PD_FF_WHATSAPP;
    expect(provider().featureEnabled()).toBe(false);
    process.env.PD_FF_WHATSAPP = 'on';
    expect(provider().featureEnabled()).toBe(true);
    delete process.env.PD_FF_MESSAGES;
    expect(provider().featureEnabled()).toBe(false);
    process.env.PD_FF_MESSAGES = 'on';
    delete process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN;
    expect(provider().featureEnabled()).toBe(false);
    expect(provider().messagingOnly).toBe(true);
    expect(await provider().checkValidity()).toEqual(expect.any(String));
    await expect(provider().post()).rejects.toThrow();
  });

  it('hands the in-app Embedded Signup its app, configuration and state', async () => {
    const { url, state } = await provider().generateAuthUrl();
    expect(JSON.parse(url)).toEqual({ state, appId: 'app-1', configId: 'config-1', version: expect.any(String) });
    expect(provider().isWeb3).toBe(true);
  });

  // what the launcher sends: FB.login's code and Meta's session info
  const signup = (extra: Record<string, unknown> = {}) =>
    Buffer.from(JSON.stringify({ code: 'code-1', ...extra })).toString('base64');

  // a Meta answering for the given shared accounts and numbers
  const meta = (accounts: string[], numbers: Record<string, any[]>) =>
    graph((url) => {
      if (url.includes('/oauth/access_token')) return { body: { access_token: 'biz-token' } };
      if (url.includes('/debug_token'))
        return {
          body: {
            data: {
              is_valid: true,
              granular_scopes: [{ scope: 'whatsapp_business_management', target_ids: accounts }],
            },
          },
        };
      const account = Object.keys(numbers).find((id) => url.includes(`/${id}/phone_numbers`));
      if (account) return { body: { data: numbers[account] } };
      return { body: { success: true } };
    });

  it('rejects a pending reconnect before contacting Meta when setup was turned off', async () => {
    const calls = meta(['111'], { '111': [{ id: '901', platform_type: 'CLOUD_API', status: 'CONNECTED' }] });
    delete process.env.WHATSAPP_CONFIG_ID;
    expect(await provider().authenticate({ code: signup(), codeVerifier: '' })).toContain('unavailable');
    expect(calls).toHaveLength(0);
  });

  it('onboards the account and number the signup finished with, among several', async () => {
    const calls = meta(['111', '222'], {
      '222': [
        { id: '901', display_phone_number: '+1 555 000 1111', verified_name: 'Shop', platform_type: 'CLOUD_API', status: 'CONNECTED' },
        { id: '902', display_phone_number: '+1 555 000 2222', verified_name: 'Shop 2', platform_type: 'NOT_APPLICABLE' },
      ],
    });
    const auth: any = await provider().authenticate({
      code: signup({ wabaId: '222', phoneNumberId: '902', pin: '123456' }),
      codeVerifier: '',
    });
    expect(auth).toMatchObject({
      id: '902',
      name: 'Shop 2',
      username: '+1 555 000 2222',
      accessToken: 'biz-token___222',
      rootInternalId: '222',
    });
    // re-checked every week
    expect(auth.expiresIn).toBeLessThanOrEqual(7 * 24 * 3600);
    expect(auth.scopeWarnings.join(' ')).toContain('https://business.facebook.com/latest/billing_hub/');
    // FB.login's code is exchanged without a redirect URI
    expect(calls[0].url).not.toContain('redirect_uri');
    expect(calls.some((call) => call.url.includes('/222/subscribed_apps') && call.init.method === 'POST')).toBe(false);
    expect(calls.some((call) => call.url.includes('/register'))).toBe(false);
    expect(JSON.stringify(auth)).not.toContain('123456');
    expect(await auth.beforeConnect()).toBeUndefined();
    const register = calls.find((call) => call.url.includes('/902/register'));
    expect(JSON.parse(register!.init.body)).toEqual({ messaging_product: 'whatsapp', pin: '123456' });
  });

  it('refuses rather than guesses when the account or the number is ambiguous', async () => {
    meta(['111', '222'], { '111': [{ id: '901' }], '222': [{ id: '902' }, { id: '903' }] });
    // several accounts and no session info
    expect(await provider().authenticate({ code: signup(), codeVerifier: '' })).toContain('Several WhatsApp Business Accounts');
    // an account the token was not granted
    expect(await provider().authenticate({ code: signup({ wabaId: '333', phoneNumberId: '901' }), codeVerifier: '' })).toContain('not shared');
    // several numbers and no number id
    expect(await provider().authenticate({ code: signup({ wabaId: '222' }), codeVerifier: '' })).toContain('several phone numbers');
    // a number of another account
    expect(await provider().authenticate({ code: signup({ wabaId: '222', phoneNumberId: '901' }), codeVerifier: '' })).toContain('not in that WhatsApp Business Account');
    // a code that is not the launcher's
    expect(typeof (await provider().authenticate({ code: 'raw-code', codeVerifier: '' }))).toBe('string');
  });

  it('takes the only account and number without session info', async () => {
    meta(['111'], { '111': [{ id: '901', platform_type: 'CLOUD_API', status: 'CONNECTED' }] });
    expect(await provider().authenticate({ code: signup(), codeVerifier: '' })).toMatchObject({ id: '901', rootInternalId: '111' });
  });

  it.each([undefined, 'PENDING'])('requires a connected Cloud API status, received %s', async (status) => {
    const calls = meta(['111'], { '111': [{ id: '901', platform_type: 'CLOUD_API', status }] });
    const result = await provider().authenticate({ code: signup(), codeVerifier: '' });
    expect(result).toContain('Finish setup');
    expect(calls.find((call) => call.url.includes('/phone_numbers'))!.url).toContain('platform_type,status');
    expect(calls.some((call) => call.url.includes('/subscribed_apps'))).toBe(false);
  });

  it('registers only a number that is not registered, never with a made-up PIN', async () => {
    let numbers: { id: string; platform_type: string; status?: string }[] = [{ id: '901', platform_type: 'CLOUD_API', status: 'CONNECTED' }];
    const calls = graph((url) => {
      if (url.includes('/oauth/access_token')) return { body: { access_token: 'biz-token' } };
      if (url.includes('/debug_token'))
        return { body: { data: { is_valid: true, granular_scopes: [{ scope: 'whatsapp_business_management', target_ids: ['111'] }] } } };
      if (url.includes('/phone_numbers')) return { body: { data: numbers } };
      return { body: { success: true } };
    });
    const existing = await provider().authenticate({ code: signup({ pin: '123456' }), codeVerifier: '' });
    expect(existing).not.toHaveProperty('beforeConnect');
    expect(calls.some((call) => call.url.includes('/register'))).toBe(false);
    numbers = [{ id: '901', platform_type: 'NOT_APPLICABLE' }];
    const noPin: any = await provider().authenticate({ code: signup(), codeVerifier: '' });
    expect(calls.some((call) => call.url.includes('/register'))).toBe(false);
    expect(noPin).toContain('6-digit PIN');
    expect(noPin).not.toHaveProperty('accessToken');
    expect(calls.find((call) => call.url.includes('/phone_numbers'))!.url).toContain('limit=100');
    numbers = [{ id: '901', platform_type: 'ON_PREMISE' }];
    expect(await provider().authenticate({ code: signup({ pin: '123456' }), codeVerifier: '' })).toContain('On-Premises');
    expect(calls.some((call) => call.url.includes('/register'))).toBe(false);
  });

  it('refuses failed registration without subscribing the business account', async () => {
    const calls = graph((url) => {
      if (url.includes('/oauth/access_token')) return { body: { access_token: 'example' } };
      if (url.includes('/debug_token'))
        return { body: { data: { is_valid: true, granular_scopes: [{ scope: 'whatsapp_business_management', target_ids: ['111'] }] } } };
      if (url.includes('/phone_numbers')) return { body: { data: [{ id: '901', platform_type: 'NOT_APPLICABLE' }] } };
      return { body: { success: !url.endsWith('/register') } };
    });
    const result: any = await provider().authenticate({ code: signup({ pin: '123456' }), codeVerifier: '' });
    expect(calls.some((call) => call.url.includes('/register'))).toBe(false);
    const error = await result.beforeConnect();
    expect(error).toContain('could not be registered');
    expect(error).not.toContain('123456');
    expect(calls.some((call) => call.url.includes('/register'))).toBe(true);
    expect(calls.some((call) => call.url.includes('/subscribed_apps'))).toBe(false);
  });

  it('does not confirm an unsuccessful subscription after a committed connection', async () => {
    graph(() => ({ body: { success: false } }));
    const credentials = { accessToken: 'current___111', internalId: '902', rootInternalId: '111' };
    expect(await provider().ensureGrantSubscription(credentials)).toBe(false);
  });

  it.each([null, '', ' ', 123, 'wrong', 'wamid.', 'wamid.bad id'])(
    'does not confirm a malformed WhatsApp receipt %#',
    async (id) => {
      const calls = graph(() => ({ body: { messages: [{ id }] } }));
      await expect(provider().sendConversationMessage('phone', 'token___111', '15550001111', 'Hi'))
        .rejects.toMatchObject({ reason: 'unconfirmed' });
      await expect(provider().sendMessageTemplate('phone', 'token___111', '15550001111', {
        name: 'order_ready', language: 'en_US',
      })).rejects.toMatchObject({ reason: 'unconfirmed' });
      expect(calls).toHaveLength(2);
    }
  );

  it('asks for a reconnect only when Meta says the token is no longer valid', async () => {
    graph(() => ({ body: { data: { is_valid: true } } }));
    expect(await provider().refreshToken('tok___111')).toMatchObject({ accessToken: 'tok___111' });
    graph(() => ({ body: { data: { is_valid: false } } }));
    await expect(provider().refreshToken('tok___111')).rejects.not.toBeInstanceOf(RefreshTransient);
    graph(() => ({ status: 503, body: {} }));
    await expect(provider().refreshToken('tok___111')).rejects.toBeInstanceOf(RefreshTransient);
    jest.spyOn(global, 'fetch').mockRejectedValue(new Error('network'));
    await expect(provider().refreshToken('tok___111')).rejects.toBeInstanceOf(RefreshTransient);
  });

  it('restores a shared account subscription only with matching live credentials', async () => {
    const calls = graph(() => ({ body: { success: true } }));
    const credentials = { accessToken: 'current___111', internalId: '902', rootInternalId: '111' };
    expect(await provider().ensureGrantSubscription(credentials)).toBe(true);
    expect(await provider().ensureGrantSubscription({ ...credentials, rootInternalId: '222' })).toBe(false);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toContain('/111/subscribed_apps');
    expect(calls[0].init).toMatchObject({ method: 'POST', headers: { Authorization: 'Bearer current' } });
  });

  it('stops the webhooks of the account when its channel is removed', async () => {
    const calls = graph(() => ({ body: { success: true } }));
    expect(await provider().revokeAuthorization({ accessToken: 'tok___111', internalId: '901', rootInternalId: '111' })).toEqual({ status: 'revoked' });
    expect(calls[0].url).toContain('/111/subscribed_apps');
    expect(calls[0].init.method).toBe('DELETE');
    expect(provider().authorizationGrantGroup).toBeTruthy();
    graph(() => ({ status: 400, body: { error: { code: 100 } } }));
    expect(await provider().revokeAuthorization({ accessToken: 'tok___111', internalId: '901' })).toEqual({ status: 'unknown' });
  });

  it('sends a text message to a number once, with the business token', async () => {
    const calls = graph(() => ({ body: { messages: [{ id: 'wamid.1' }] } }));
    expect(
      await provider().sendConversationMessage('phone-1', 'biz-token___waba-1', '15550001111', 'Hi')
    ).toEqual({ id: 'wamid.1' });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toContain('/phone-1/messages');
    expect(calls[0].init.headers.Authorization).toBe('Bearer biz-token');
    expect(JSON.parse(calls[0].init.body)).toEqual({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: '15550001111',
      type: 'text',
      text: { body: 'Hi', preview_url: false },
    });
  });

  it('maps billing, window and token errors without the response', async () => {
    graph(() => ({ status: 400, body: { error: { code: 131042, message: 'secret detail' } } }));
    const billing = await provider()
      .sendConversationMessage('phone-1', 't___w', '1', 'Hi')
      .catch((err) => err);
    expect(billing).toBeInstanceOf(MessagingFailed);
    expect(billing.reason).toBe('billing');
    expect(billing.detail).toContain('Billing Hub');
    expect(billing.detail).not.toContain('secret detail');
    expect(whatsappFailure(131047).reason).toBe('window');
    expect(whatsappFailure(190).reason).toBe('reconnect');
    expect(whatsappFailure(10).reason).toBe('permission');
    expect(whatsappFailure(1).reason).toBe('unavailable');
    expect(whatsappFailure(131030).detail).toContain('allowed list');
    expect(whatsappFailure(131049).detail).toContain('marketing');
  });

  it('answers a send without an answer as unconfirmed, sent once, and counts characters', async () => {
    const spy = jest.spyOn(global, 'fetch').mockRejectedValue(new Error('timeout'));
    await expect(provider().sendConversationMessage('901', 't___111', '1', 'Hi')).rejects.toMatchObject({ reason: 'unconfirmed' });
    await expect(provider().sendMessageTemplate('901', 't___111', '1', { name: 'a', language: 'en' })).rejects.toMatchObject({ reason: 'unconfirmed' });
    expect(spy).toHaveBeenCalledTimes(2);
    await expect(provider().messageTemplates('901', 't___111')).rejects.toMatchObject({ reason: 'unavailable' });
    expect(provider().messageMaxChars).toBe(4096);
    expect(provider().messageMaxBytes).toBeUndefined();
  });

  it('answers a Meta server error on a send as unconfirmed too, sent once', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const spy = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: false,
      status: 503,
      json: async () => ({ error: { code: 2, message: 'Service temporarily unavailable' } }),
    } as any);
    await expect(provider().sendConversationMessage('901', 't___111', '1', 'Hi')).rejects.toMatchObject({ reason: 'unconfirmed' });
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('is checked every week by the refresh workflow, also while nobody opens the inbox', () => {
    expect(provider().refreshCron).toBe(true);
  });

  it('lists, creates and sends templates on the shared account', async () => {
    const calls = graph((url, init) => {
      if (url.includes('message_templates') && init.method === 'POST') return { body: { id: 't-2', status: 'PENDING', category: 'UTILITY' } };
      if (url.includes('message_templates'))
        return {
          body: {
            data: [
              { id: 't-1', name: 'hello', language: 'en_US', category: 'UTILITY', status: 'APPROVED', components: [{ type: 'BODY', text: 'Hi {{1}}' }], rejected_reason: 'NONE' },
            ],
          },
        };
      return { body: { messages: [{ id: 'wamid.t' }] } };
    });
    expect(await provider().messageTemplates('phone-1', 'tok___waba-1')).toEqual([
      { id: 't-1', name: 'hello', language: 'en_US', category: 'UTILITY', status: 'APPROVED', body: 'Hi {{1}}', variables: 1 },
    ]);
    expect(calls[0].url).toContain('/waba-1/message_templates');
    await provider().createMessageTemplate('phone-1', 'tok___waba-1', {
      name: 'ready',
      language: 'en_US',
      category: 'UTILITY',
      body: 'Ready',
    });
    expect(JSON.parse(calls[1].init.body)).toEqual({
      name: 'ready',
      language: 'en_US',
      category: 'UTILITY',
      components: [{ type: 'BODY', text: 'Ready' }],
    });
    await provider().sendMessageTemplate('phone-1', 'tok___waba-1', '15550001111', { name: 'ready', language: 'en_US' });
    expect(JSON.parse(calls[2].init.body)).toMatchObject({
      to: '15550001111',
      type: 'template',
      template: { name: 'ready', language: { code: 'en_US' } },
    });
  });

  it('verifies the webhook URL with the verify token only', () => {
    expect(
      provider().messagesWebhookChallenge({ 'hub.mode': 'subscribe', 'hub.verify_token': 'verify-1', 'hub.challenge': 'abc' })
    ).toBe('abc');
    expect(
      provider().messagesWebhookChallenge({ 'hub.mode': 'subscribe', 'hub.verify_token': 'wrong', 'hub.challenge': 'abc' })
    ).toBeUndefined();
    delete process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN;
    expect(
      provider().messagesWebhookChallenge({ 'hub.mode': 'subscribe', 'hub.verify_token': '', 'hub.challenge': 'abc' })
    ).toBeUndefined();
  });

  it('accepts only deliveries signed with the app secret', () => {
    const body = Buffer.from('{"object":"whatsapp_business_account"}');
    const signature = `sha256=${createHmac('sha256', 'secret-1').update(body).digest('hex')}`;
    expect(provider().messagesWebhookValid(body, { 'x-hub-signature-256': signature })).toBe(true);
    expect(provider().messagesWebhookValid(Buffer.from('{}'), { 'x-hub-signature-256': signature })).toBe(false);
    expect(provider().messagesWebhookValid(body, {})).toBe(false);
    expect(provider().messagesWebhookValid(undefined, { 'x-hub-signature-256': signature })).toBe(false);
  });

  it('reads messages and delivery statuses from a delivery', () => {
    const events = provider().parseMessagesWebhook({
      object: 'whatsapp_business_account',
      entry: [
        {
          id: 'waba-1',
          changes: [
            {
              field: 'messages',
              value: {
                metadata: { phone_number_id: 'phone-1' },
                contacts: [{ wa_id: '15550001111', profile: { name: 'Customer' } }],
                messages: [
                  { id: 'wamid.in', from: '15550001111', timestamp: '1765706400', type: 'text', text: { body: 'Hello' } },
                  { id: 'wamid.img', from: '15550001111', timestamp: '1765706401', type: 'image' },
                  { id: 'wamid.bad', from: '15550001111', timestamp: '99999999999999999', type: 'text', text: { body: 'x' } },
                ],
                statuses: [
                  { id: 'wamid.out', status: 'failed', recipient_id: '15550001111', timestamp: '1765706402', errors: [{ code: 131042 }] },
                  { id: 'wamid.out2', status: 'read', timestamp: 'not-a-time' },
                ],
              },
            },
            { field: 'account_update', value: {} },
          ],
        },
      ],
    });
    expect(events).toEqual([
      {
        type: 'message',
        channelId: 'phone-1',
        accountId: 'waba-1',
        conversationId: '15550001111',
        participantName: 'Customer',
        message: { id: 'wamid.in', text: 'Hello', createdAt: new Date(1765706400000).toISOString() },
      },
      {
        type: 'message',
        channelId: 'phone-1',
        accountId: 'waba-1',
        conversationId: '15550001111',
        participantName: 'Customer',
        message: { id: 'wamid.img', text: '', createdAt: new Date(1765706401000).toISOString() },
      },
      {
        type: 'status',
        channelId: 'phone-1',
        accountId: 'waba-1',
        messageId: 'wamid.out',
        status: 'failed',
        conversationId: '15550001111',
        sentAt: new Date(1765706402000).toISOString(),
        error: expect.stringContaining('Billing Hub'),
      },
    ]);
    expect(events).toHaveLength(3); // malformed message and receipt timestamps are not inferred
    expect(provider().parseMessagesWebhook({ object: 'page' })).toEqual([]);
  });
});

it('REVIEW – missing delivery identifier is not an accepted send', async () => {
  graph(() => ({ body: {} }));
  await expect(provider().sendConversationMessage('phone-1', 'token___waba-1', '15550001111', 'Hello')).rejects.toMatchObject({ reason:'unconfirmed' });
});
