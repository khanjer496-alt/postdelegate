// the real service pulls in prisma; the webhook only needs the channel lookup
// and the message store, replaced below
jest.mock('@gitroom/nestjs-libraries/integrations/integration.manager', () => ({ IntegrationManager: class {} }));
jest.mock('@gitroom/nestjs-libraries/integrations/refresh.integration.service', () => ({ RefreshIntegrationService: class {} }));
jest.mock('@gitroom/nestjs-libraries/database/prisma/integrations/integration.service', () => ({ IntegrationService: class {} }));
// the profiler is a native module; only the body scrubbing is used
jest.mock('@sentry/profiling-node', () => ({ nodeProfilingIntegration: jest.fn() }));

import 'reflect-metadata';
import { createHmac } from 'crypto';
import { Test } from '@nestjs/testing';
import { MessagesService } from '@gitroom/nestjs-libraries/database/prisma/messages/messages.service';
import { WhatsappProvider } from '@gitroom/nestjs-libraries/integrations/social/whatsapp.provider';
import { dropSecretRequestBody } from '@gitroom/nestjs-libraries/sentry/initialize.sentry';
import {
  MESSAGES_WEBHOOK_PATH,
  messagesWebhookBody,
  PublicMessagesWebhookController,
} from './public.messages.webhook.controller';

// A delivery over HTTP as main.ts sets the app up (Nest's rawBody option and
// the webhook's own body parser), through the controller, the service and
// the WhatsApp provider's signature check. Only the database is replaced.
describe('PublicMessagesWebhookController over HTTP', () => {
  const original = process.env;
  const integrationService = {
    getMessagingChannelsByInternalId: jest.fn().mockResolvedValue([{
      id: 'int-1', organizationId: 'org-1', providerIdentifier: 'whatsapp', internalId: '901',
      rootInternalId: '111', messagingGeneration: 'grant-1', messagingConnectedAt: new Date(Date.now() - 3600000),
    }]),
  };
  const repository = {
    saveMessages: jest.fn().mockResolvedValue({ count: 1 }),
    updateStatus: jest.fn().mockResolvedValue({ count: 1 }),
  };
  let app: any;
  let base = '';

  beforeAll(async () => {
    process.env = {
      ...original,
      PD_FF_MESSAGES: 'on',
      PD_FF_WHATSAPP: 'on',
      WHATSAPP_APP_ID: 'test-app',
      WHATSAPP_APP_SECRET: 'secret-1',
      WHATSAPP_CONFIG_ID: 'test-config',
      WHATSAPP_WEBHOOK_VERIFY_TOKEN: 'verify-1',
    };
    const whatsapp = new WhatsappProvider();
    const service = new MessagesService(
      integrationService as any,
      { getSocialIntegration: (id: string) => (id === 'whatsapp' ? whatsapp : undefined) } as any,
      {} as any,
      repository as any
    );
    const module = await Test.createTestingModule({
      controllers: [PublicMessagesWebhookController],
      providers: [{ provide: MessagesService, useValue: service }],
    }).compile();
    app = module.createNestApplication({ rawBody: true });
    app.use(MESSAGES_WEBHOOK_PATH, messagesWebhookBody);
    await app.listen(0, '127.0.0.1');
    base = (await app.getUrl()).replace('[::1]', '127.0.0.1');
  });

  afterAll(async () => {
    await app?.close();
    process.env = original;
  });

  // the bytes Meta sends, spacing and all: a body parsed and written again
  // would no longer match the signature
  const raw = `{ "object": "whatsapp_business_account",  "entry": [ { "id": "111", "changes": [ { "field": "messages", "value": {
    "metadata": { "phone_number_id": "901" },
    "contacts": [ { "wa_id": "15550001111", "profile": { "name": "Customer" } } ],
    "messages": [ { "id": "wamid.in", "from": "15550001111", "timestamp": "${Math.floor(Date.now() / 1000) - 60}", "type": "text", "text": { "body": "Caf\\u00e9?" } } ]
  } } ] } ] }`;
  const sign = (body: string, secret = 'secret-1') =>
    `sha256=${createHmac('sha256', secret).update(Buffer.from(body)).digest('hex')}`;
  const post = (body: string, signature?: string) =>
    fetch(`${base}${MESSAGES_WEBHOOK_PATH}/whatsapp`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(signature ? { 'x-hub-signature-256': signature } : {}),
      },
      body,
    });

  it('stores a delivery signed over its raw bytes', async () => {
    const response = await post(raw, sign(raw));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ received: 1 });
    expect(integrationService.getMessagingChannelsByInternalId).toHaveBeenCalledWith('whatsapp', '901', '111');
    expect(repository.saveMessages).toHaveBeenCalledWith([
      expect.objectContaining({ integrationId: 'int-1', platformMessageId: 'wamid.in', text: 'Café?' }),
    ]);
  });

  it('refuses a delivery without the app secret signature', async () => {
    repository.saveMessages.mockClear();
    expect((await post(raw, sign(raw, 'other-secret'))).status).toBe(401);
    expect((await post(raw)).status).toBe(401);
    expect(repository.saveMessages).not.toHaveBeenCalled();
  });

  it('answers the URL check with the challenge only for the verify token', async () => {
    const ok = await fetch(
      `${base}${MESSAGES_WEBHOOK_PATH}/whatsapp?hub.mode=subscribe&hub.verify_token=verify-1&hub.challenge=12345`
    );
    expect(ok.status).toBe(200);
    expect(await ok.text()).toBe('12345');
    const wrong = await fetch(
      `${base}${MESSAGES_WEBHOOK_PATH}/whatsapp?hub.mode=subscribe&hub.verify_token=nope&hub.challenge=12345`
    );
    expect(wrong.status).toBe(404);
  });

  it('knows no other provider', async () => {
    const response = await fetch(`${base}${MESSAGES_WEBHOOK_PATH}/instagram`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: raw,
    });
    expect(response.status).toBe(404);
  });
});

// webhook bodies carry other people's messages, names and phone numbers
describe('PublicMessagesWebhookController telemetry', () => {
  it('never attaches a delivery to a Sentry error or trace', () => {
    const url = `https://api.example.com${MESSAGES_WEBHOOK_PATH}/whatsapp`;
    const event = dropSecretRequestBody({
      request: {
        url,
        method: 'POST',
        data: '{"entry":[{"changes":[{"value":{"contacts":[{"wa_id":"15550001111","profile":{"name":"Customer"}}]}}]}]}',
      },
    });
    expect(event.request).toEqual({ url, method: 'POST' });
  });
});
