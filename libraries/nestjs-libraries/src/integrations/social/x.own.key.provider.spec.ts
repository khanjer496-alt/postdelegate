const get = jest.fn();
const constructed: any[] = [];
jest.mock('twitter-api-v2', () => ({
  TwitterApi: class {
    v2 = { get };
    constructor(tokens: any) {
      constructed.push(tokens);
    }
  },
}));

// isHistoryProvider's module pulls in the storage layer and every provider,
// neither is used here (nostr-tools ships ESM only)
jest.mock('@gitroom/nestjs-libraries/upload/upload.factory', () => ({
  UploadFactory: { createStorage: () => ({}) },
}));
jest.mock('@gitroom/nestjs-libraries/integrations/social/nostr.provider', () => ({
  NostrProvider: class {
    identifier = 'nostr';
    name = 'Nostr';
  },
}));

import { XOwnKeyProvider } from '@gitroom/nestjs-libraries/integrations/social/x.own.key.provider';
import { XProvider } from '@gitroom/nestjs-libraries/integrations/social/x.provider';
import { isHistoryProvider } from '@gitroom/nestjs-libraries/database/prisma/analytics/analytics.service';

const code = (fields: Record<string, string>) =>
  Buffer.from(JSON.stringify(fields)).toString('base64');

const keys = {
  apiKey: 'app-key',
  apiKeySecret: 'app-secret',
  accessToken: '123-user-token',
  accessTokenSecret: 'user-secret',
};

describe('XOwnKeyProvider', () => {
  const env = { ...process.env };
  beforeEach(() => {
    get.mockReset();
    constructed.length = 0;
    process.env.X_API_KEY = 'shared-key';
    process.env.X_API_SECRET = 'shared-secret';
  });
  afterEach(() => {
    process.env = { ...env };
  });

  const connect = (fields = keys) =>
    new XOwnKeyProvider().authenticate({
      code: code(fields),
      codeVerifier: 'none',
    });

  it('checks the keys against the customer app, never the shared one', async () => {
    get.mockResolvedValue({
      headers: { 'x-access-level': 'read-write' },
      data: {
        data: {
          id: 42,
          username: 'brand',
          name: 'Brand',
          verified: true,
          profile_image_url: 'https://pbs.twimg.com/a.jpg',
        },
      },
    });

    const auth = await connect();

    expect(constructed[0]).toEqual({
      appKey: 'app-key',
      appSecret: 'app-secret',
      accessToken: '123-user-token',
      accessSecret: 'user-secret',
    });
    expect(get).toHaveBeenCalledWith(
      'users/me',
      expect.anything(),
      { fullResponse: true }
    );
    expect(auth).toMatchObject({
      id: '42',
      username: 'brand',
      accessToken: '123-user-token:user-secret:app-key:app-secret',
      additionalSettings: [expect.objectContaining({ value: true })],
    });
  });

  it('posts with the app carried in the channel token', () => {
    const provider = new XOwnKeyProvider() as any;
    expect(
      provider.appCredentials('123-user-token:user-secret:app-key:app-secret')
    ).toEqual({ appKey: 'app-key', appSecret: 'app-secret' });
  });

  it('keeps the shared X app on the env keys, whatever the token holds', () => {
    const shared = new XProvider() as any;
    expect(shared.appCredentials('token:secret')).toEqual({
      appKey: 'shared-key',
      appSecret: 'shared-secret',
    });
    expect(shared.appCredentials('a:b:other-key:other-secret')).toEqual({
      appKey: 'shared-key',
      appSecret: 'shared-secret',
    });
    expect(shared.appCredentials()).toEqual({
      appKey: 'shared-key',
      appSecret: 'shared-secret',
    });
  });

  it('explains wrong keys in plain words', async () => {
    get.mockRejectedValue(
      Object.assign(new Error('Request failed with code 401'), { code: 401 })
    );
    expect(await connect()).toBe(
      'X did not accept these keys. Check that the API Key, API Key Secret, Access Token and Access Token Secret are copied in full and come from the same X app'
    );
  });

  it('refuses keys without write permission', async () => {
    get.mockResolvedValue({
      headers: { 'x-access-level': 'read' },
      data: { data: { id: 1, username: 'brand', name: 'Brand' } },
    });
    expect(await connect()).toMatch(/^These keys can only read/);
  });

  it('refuses a value that cannot be stored in the token', async () => {
    expect(await connect({ ...keys, apiKey: 'a:b' })).toMatch(/^Fill in/);
    expect(get).not.toHaveBeenCalled();
  });

  it('asks for four fields in the connect modal', async () => {
    const fields = await new XOwnKeyProvider().customFields();
    expect(fields.map((f) => f.key)).toEqual([
      'apiKey',
      'apiKeySecret',
      'accessToken',
      'accessTokenSecret',
    ]);
  });
  it('explains an X account without API credits on connect', async () => {
    get.mockRejectedValue(
      Object.assign(new Error('Request failed with code 402'), {
        code: 402,
        data: { title: 'CreditsDepleted' },
      })
    );
    expect(await connect()).toMatch(/has no API credits/);
  });

  it('tells an app without API access apart from other refusals', async () => {
    get.mockRejectedValue(
      Object.assign(new Error('Request failed with code 403'), {
        code: 403,
        data: { reason: 'client-not-enrolled', title: 'Client Forbidden' },
      })
    );
    expect(await connect()).toMatch(/^X refused the request because your X app has no API access/);

    get.mockRejectedValue(
      Object.assign(new Error('Request failed with code 403'), {
        code: 403,
        data: { type: 'https://api.x.com/2/problems/client-forbidden' },
      })
    );
    expect(await connect()).toMatch(/your X app has no API access/);

    get.mockRejectedValue(
      Object.assign(new Error('Request failed with code 403'), { code: 403 })
    );
    expect(await connect()).toMatch(/^X refused these keys/);
  });

  it('words billing and permission errors of failed posts for the app owner', () => {
    const provider = new XOwnKeyProvider();
    expect(provider.handleErrors('{}', 402)).toEqual({
      type: 'bad-body',
      value: expect.stringMatching(/has no API credits/),
    });
    expect(
      provider.handleErrors('{"title":"CreditsDepleted","type":"https://api.x.com/2/problems/credits"}')
    ).toMatchObject({ type: 'bad-body' });
    // how runInConcurrent hands over a twitter-api-v2 error: stringified, status 200
    expect(
      provider.handleErrors('{"code":402,"data":{"title":"Payment Required"}}', 200)
    ).toMatchObject({ type: 'bad-body', value: expect.stringMatching(/has no API credits/) });
    expect(
      provider.handleErrors('{"reason":"client-not-enrolled"}', 403)
    ).toMatchObject({ type: 'bad-body', value: expect.stringMatching(/no API access/) });
    expect(
      provider.handleErrors('{"type":"https://api.twitter.com/2/problems/client-forbidden"}', 403)
    ).toMatchObject({ type: 'bad-body', value: expect.stringMatching(/no API access/) });
    expect(
      provider.handleErrors(
        '{"detail":"Your client app is not configured with the appropriate oauth1 app permissions for this endpoint."}',
        403
      )
    ).toEqual({
      type: 'refresh-token',
      value: expect.stringMatching(/^Your X app can only read/),
    });
    expect(
      provider.handleErrors('{"type":"https://api.twitter.com/2/problems/usage-capped"}', 429)
    ).toMatchObject({ type: 'bad-body', value: expect.stringMatching(/usage cap or the spending limit/) });
    // everything else stays XProvider's
    expect(provider.handleErrors('Too Many Requests', 429)).toEqual(
      new XProvider().handleErrors('Too Many Requests')
    );
  });
  it('never reads the customer-billed X account for the daily analytics history', () => {
    expect(isHistoryProvider(new XOwnKeyProvider() as any)).toBe(false);
    // the shared app's channels keep their history
    expect(isHistoryProvider(new XProvider() as any)).toBe(true);
  });
});

describe('XProvider tweet images', () => {
  // real sharp: the media_type sent to X must name the format of the bytes
  const sharp = jest.requireActual('sharp');
  const withFile = (buffer: Buffer) => {
    const provider = new XOwnKeyProvider() as any;
    provider.readOrFetch = jest.fn(async () => buffer);
    return provider;
  };
  const png = () =>
    sharp({
      create: { width: 20, height: 10, channels: 4, background: { r: 255, g: 0, b: 0, alpha: 0.5 } },
    })
      .png()
      .toBuffer();

  it('sends photos as JPEG labelled image/jpeg', async () => {
    for (const path of ['https://cdn.test/a.png', 'https://cdn.test/a.webp', 'https://cdn.test/a.jpg']) {
      const upload = await withFile(await png()).tweetImage(path);
      expect(upload).toMatchObject({
        media_type: 'image/jpeg',
        media_category: 'tweet_image',
      });
      expect((await sharp(upload.buffer).metadata()).format).toBe('jpeg');
    }
  });

  it('keeps a GIF a GIF labelled image/gif, animation included', async () => {
    const frame = (r: number) =>
      sharp({ create: { width: 8, height: 8, channels: 3, background: { r, g: 0, b: 0 } } })
        .raw()
        .toBuffer();
    const animated = await sharp(Buffer.concat([await frame(255), await frame(0)]), {
      raw: { width: 8, height: 16, channels: 3, pageHeight: 8 },
    })
      .gif()
      .toBuffer();

    const upload = await withFile(animated).tweetImage('https://cdn.test/a.gif');
    expect(upload).toMatchObject({
      media_type: 'image/gif',
      media_category: 'tweet_gif',
    });
    const meta = await sharp(upload.buffer, { animated: true }).metadata();
    expect(meta.format).toBe('gif');
    expect(meta.pages).toBe(2);
  });
});
