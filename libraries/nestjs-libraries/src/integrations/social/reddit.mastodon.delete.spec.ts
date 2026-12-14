import 'reflect-metadata';
import { RedditOwnKeyProvider } from '@gitroom/nestjs-libraries/integrations/social/reddit.own.key.provider';
import { RedditProvider } from '@gitroom/nestjs-libraries/integrations/social/reddit.provider';
import { MastodonProvider } from '@gitroom/nestjs-libraries/integrations/social/mastodon.provider';
import { MastodonCustomProvider } from '@gitroom/nestjs-libraries/integrations/social/mastodon.custom.provider';
import {
  BadBody,
  MissingPermission,
  PlatformLimit,
  RefreshToken,
} from '@gitroom/nestjs-libraries/integrations/social.abstract';

const env = { ...process.env };
afterEach(() => {
  jest.restoreAllMocks();
  process.env = { ...env };
});
const answers = (answer: (url: string, method: string) => { status?: number; body?: any }) => {
  const calls: { method: string; url: string; body?: string }[] = [];
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (url: any, options: any = {}) => {
    const method = options.method || 'GET';
    calls.push({ method, url: String(url), body: options.body ? String(options.body) : undefined });
    const { status = 200, body = {} } = answer(String(url), method);
    return { ok: status < 300, status, text: async () => JSON.stringify(body) } as any;
  });
  return calls;
};
const info = (...children: any[]) => ({ body: { data: { children: children.map((data) => ({ data })) } } });

describe('Reddit delete scope', () => {
  it('never requests edit by default, so connecting is unchanged', () => {
    delete process.env.REDDIT_OWN_KEY_OPTIONAL_SCOPES;
    const provider = new RedditOwnKeyProvider();
    expect(provider.scopes).toEqual(['read', 'identity', 'submit', 'flair']);
    expect(provider.deletePublishedAvailable).toBe(false);
  });

  it('requests edit only when the env lists it, and a token without it still connects', () => {
    process.env.REDDIT_OWN_KEY_OPTIONAL_SCOPES = 'edit';
    const provider = new RedditOwnKeyProvider();
    expect(provider.scopes).toContain('edit');
    expect(provider.deletePublishedAvailable).toBe(true);
    expect(provider.checkScopes(provider.scopes, 'read identity submit flair')).toBe(true);
    expect(new RedditProvider().deletePublishedAvailable).toBe(false);
  });
});

describe('Reddit deletes the submissions of a post', () => {
  it('deletes each one, then counts them deleted only once /api/info shows it', async () => {
    const calls = answers((url) =>
      url.includes('/api/info')
        ? info({ name: 't3_aa', author: '[deleted]' }, { name: 't3_bb', removed_by_category: 'deleted' })
        : { body: {} }
    );
    await new RedditOwnKeyProvider().deletePublishedPost('me', 'token', 'aa,bb');
    expect(calls.map((c) => [c.method, c.url, c.body])).toEqual([
      ['POST', 'https://oauth.reddit.com/api/del', 'id=t3_aa'],
      ['POST', 'https://oauth.reddit.com/api/del', 'id=t3_bb'],
      ['GET', 'https://oauth.reddit.com/api/info?id=t3_aa%2Ct3_bb', undefined],
    ]);
  });

  it('refuses a post whose submission in one subreddit never showed up', () => {
    const provider = new RedditOwnKeyProvider();
    expect(provider.deletePublishedRefusal({ releaseId: ',abc' })).toMatch(/never showed up/);
    expect(provider.deletePublishedRefusal({ releaseId: 'aa,abc' })).toBeUndefined();
  });

  it('says how many submissions went when only some are gone', async () => {
    answers((url) =>
      url.includes('/api/info')
        ? info({ name: 't3_aa', author: '[deleted]' }, { name: 't3_bb', author: 'brand' })
        : { body: {} }
    );
    await expect(new RedditOwnKeyProvider().deletePublishedPost('me', 't', 'aa,bb')).rejects.toThrow(
      '1 of 2 submissions deleted on Reddit, the others are still there.'
    );
  });

  it('never trusts a 200 when the post is still there or missing from /api/info', async () => {
    answers((url) => (url.includes('/api/info') ? info({ name: 't3_aa', author: 'brand' }) : { body: {} }));
    await expect(new RedditOwnKeyProvider().deletePublishedPost('me', 't', 'aa')).rejects.toThrow('still there');
    jest.restoreAllMocks();
    answers((url) => (url.includes('/api/info') ? info() : { body: {} }));
    await expect(new RedditOwnKeyProvider().deletePublishedPost('me', 't', 'aa')).rejects.toThrow('could not confirm');
  });

  it.each([
    [403, MissingPermission, 'Reconnect Reddit to allow deleting posts.'],
    [429, PlatformLimit, 'limiting'],
    [401, RefreshToken, ''],
    [500, BadBody, ''],
  ])('maps %s', async (status, type, message) => {
    answers(() => ({ status }));
    const result = new RedditOwnKeyProvider().deletePublishedPost('me', 't', 'aa');
    await expect(result).rejects.toBeInstanceOf(type);
    if (message) await expect(result).rejects.toThrow(message);
  });
});

describe('Mastodon deletes a published status', () => {
  it('needs only write:statuses, a default scope', () => {
    expect(new MastodonProvider().scopes).toContain('write:statuses');
    expect(new MastodonProvider().deletePublishedAvailable).toBe(true);
  });

  it('deletes on the default instance, and on a custom instance from the channel', async () => {
    process.env.MASTODON_URL = 'https://mastodon.example';
    const calls = answers(() => ({ body: { id: '1' } }));
    await new MastodonProvider().deletePublishedPost('me', 'token', '1', {} as any);
    const custom = new MastodonCustomProvider();
    jest.spyOn(custom as any, 'instanceUrl').mockReturnValue('https://my.instance');
    await custom.deletePublishedPost('me', 'token', '2', {} as any);
    expect(calls.map((c) => [c.method, c.url])).toEqual([
      ['DELETE', 'https://mastodon.example/api/v1/statuses/1'],
      ['DELETE', 'https://my.instance/api/v1/statuses/2'],
    ]);
  });

  it('counts a 404 as deleted only when the status reads 404 too and the account still reads', async () => {
    const calls = answers((url) => ({ status: url.endsWith('/verify_credentials') ? 200 : 404 }));
    await expect(new MastodonProvider().deletePublishedPost('me', 't', '1', {} as any)).resolves.toBeUndefined();
    expect(calls[2].url).toBe('https://mastodon.social/api/v1/accounts/verify_credentials');
    jest.restoreAllMocks();
    // a dead or moved custom instance answers 404 for everything
    answers(() => ({ status: 404 }));
    const custom = new MastodonCustomProvider();
    jest.spyOn(custom as any, 'instanceUrl').mockReturnValue('https://gone.instance');
    await expect(custom.deletePublishedPost('me', 't', '1', {} as any)).rejects.toThrow('could not confirm');
    jest.restoreAllMocks();
    answers((_url, method) => (method === 'DELETE' ? { status: 404 } : { status: 200 }));
    await expect(new MastodonProvider().deletePublishedPost('me', 't', '1', {} as any)).rejects.toThrow('still there');
  });

  it.each([
    [429, PlatformLimit],
    [403, MissingPermission],
    [401, RefreshToken],
    [500, BadBody],
  ])('maps %s', async (status, type) => {
    answers(() => ({ status }));
    await expect(new MastodonProvider().deletePublishedPost('me', 't', '1', {} as any)).rejects.toBeInstanceOf(type);
  });
});
