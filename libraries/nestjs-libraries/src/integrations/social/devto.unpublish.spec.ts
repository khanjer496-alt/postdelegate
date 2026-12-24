import 'reflect-metadata';
import { DevToProvider } from '@gitroom/nestjs-libraries/integrations/social/dev.to.provider';
import {
  BadBody,
  MissingPermission,
  PlatformLimit,
  RefreshToken,
} from '@gitroom/nestjs-libraries/integrations/social.abstract';

afterEach(() => jest.restoreAllMocks());
const answers = (answer: (method: string, url: string) => number, drafts: { id: number }[] = []) => {
  const calls: { method: string; url: string; body?: any; headers?: any }[] = [];
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (url: any, options: any = {}) => {
    const method = options.method || 'GET';
    calls.push({ method, url: String(url), body: options.body, headers: options.headers });
    const status = answer(method, String(url));
    return { ok: status < 300, status, text: async () => '{}', json: async () => drafts } as any;
  });
  return calls;
};
const unpublishedList = 'https://dev.to/api/articles/me/unpublished?per_page=1000';
const article = 'https://dev.to/api/articles/42';

describe('dev.to unpublishes the article (its API cannot delete)', () => {
  it('says unpublish, never delete, in the dialog', () => {
    const provider = new DevToProvider();
    expect(provider.deleteOnPlatformLabel).toBe('Also unpublish it on dev.to');
    expect(provider.deleteOnPlatformHint).toMatch(/unpublished there: hidden from readers and kept as a draft/);
    expect(provider.deleteOnPlatformHint).not.toMatch(/deleted/);
  });

  it('PUTs published: false with the API key, then checks readers no longer find it', async () => {
    const calls = answers((method, url) => (method === 'GET' && url === article ? 404 : 200));
    await expect(new DevToProvider().deletePublishedPost('me', 'key', '42')).resolves.toBe(
      "Unpublished on dev.to: it's hidden from readers and kept as a draft in your dev.to dashboard."
    );
    expect(calls.map((c) => [c.method, c.url])).toEqual([
      ['PUT', article],
      ['GET', unpublishedList],
      ['GET', article],
      ['GET', 'https://dev.to/api/users/me'],
    ]);
    expect(JSON.parse(calls[0].body)).toEqual({ article: { published: false } });
    expect(calls[0].headers['api-key']).toBe('key');
  });

  it("accepts the article in the account's unpublished list as proof", async () => {
    const calls = answers(() => 200, [{ id: 7 }, { id: 42 }]);
    await expect(new DevToProvider().deletePublishedPost('me', 'key', '42')).resolves.toMatch(/^Unpublished on dev.to/);
    expect(calls.map((c) => c.url)).toEqual([article, unpublishedList]);
    expect(calls[1].headers['api-key']).toBe('key');
  });

  it('says unpublished, not deleted, in results and partial messages', () => {
    expect(new DevToProvider().deleteOnPlatformVerb).toBe('unpublished');
  });

  it('never counts it while readers still see it, or the account does not read', async () => {
    answers(() => 200);
    await expect(new DevToProvider().deletePublishedPost('me', 'key', '42')).rejects.toThrow('readers can still see it');
    jest.restoreAllMocks();
    answers((method, url) => (url.endsWith('/users/me') ? 500 : method === 'GET' ? 404 : 200));
    await expect(new DevToProvider().deletePublishedPost('me', 'key', '42')).rejects.toThrow('could not confirm');
  });

  it('says so when the article is no longer on dev.to', async () => {
    answers((method, url) => (url.endsWith('/users/me') ? 200 : 404));
    await expect(new DevToProvider().deletePublishedPost('me', 'key', '42')).resolves.toBe('The article is no longer on dev.to.');
  });

  it.each([
    [401, RefreshToken],
    [403, MissingPermission],
    [429, PlatformLimit],
    [422, BadBody],
  ])('maps %s', async (status, type) => {
    answers(() => status);
    await expect(new DevToProvider().deletePublishedPost('me', 'key', '42')).rejects.toBeInstanceOf(type);
  });
});
