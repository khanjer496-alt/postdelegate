import 'reflect-metadata';
import { LinkedinProvider } from '@gitroom/nestjs-libraries/integrations/social/linkedin.provider';
import { LinkedinPageProvider } from '@gitroom/nestjs-libraries/integrations/social/linkedin.page.provider';
import { XProvider } from '@gitroom/nestjs-libraries/integrations/social/x.provider';
import { XOwnKeyProvider } from '@gitroom/nestjs-libraries/integrations/social/x.own.key.provider';
import {
  BadBody,
  MissingPermission,
  PlatformLimit,
  RefreshToken,
} from '@gitroom/nestjs-libraries/integrations/social.abstract';

// the network delete (PD_FF_ENGAGEMENT) calls the global fetch once per
// request; it is replaced, nothing is sent
const answers = (answer: (url: string, method: string) => { status?: number; body?: any }) => {
  const calls: { url: string; method: string; headers: any }[] = [];
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (url: any, options: any = {}) => {
    const method = options.method || 'GET';
    calls.push({ url: String(url), method, headers: options.headers });
    const { status = 200, body } = answer(String(url), method);
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => body ?? {},
      text: async () => JSON.stringify(body ?? {}),
    } as any;
  });
  return calls;
};
afterEach(() => jest.restoreAllMocks());

describe('LinkedIn deletes a published post', () => {
  it('needs only the write scope it posts with, personal and Page', () => {
    expect(new LinkedinProvider().scopes).toContain('w_member_social');
    expect(new LinkedinPageProvider().scopes).toContain('w_organization_social');
    expect(new LinkedinProvider().deletePublishedAvailable).toBe(true);
    expect(new LinkedinPageProvider().deleteRepliesWithPost).toBe(true);
  });

  it.each(['urn:li:share:6844785523593134080', 'urn:li:ugcPost:68447855235931240'])(
    'sends DELETE on the encoded %s with the versioned headers',
    async (urn) => {
      const calls = answers(() => ({ status: 204 }));
      await new LinkedinPageProvider().deletePublishedPost('org-1', 'token', urn);
      expect(calls).toHaveLength(1);
      expect(calls[0].method).toBe('DELETE');
      expect(calls[0].url).toBe(`https://api.linkedin.com/rest/posts/${encodeURIComponent(urn)}`);
      expect(calls[0].headers).toMatchObject({
        'LinkedIn-Version': '202601',
        'X-Restli-Protocol-Version': '2.0.0',
        'X-RestLi-Method': 'DELETE',
        Authorization: 'Bearer token',
      });
    }
  );

  it.each([
    [401, RefreshToken, ''],
    [403, MissingPermission, 'Reconnect LinkedIn to allow PostDelegate to delete posts.'],
    [429, PlatformLimit, 'LinkedIn is limiting requests'],
    [404, BadBody, 'LinkedIn could not find this post.'],
    [500, BadBody, 'LinkedIn did not delete the post.'],
  ])('maps %s and never counts it as deleted', async (status, type, message) => {
    answers(() => ({ status, body: { message: 'x' } }));
    const result = new LinkedinProvider().deletePublishedPost('me', 'token', 'urn:li:share:1');
    await expect(result).rejects.toBeInstanceOf(type);
    if (message) await expect(result).rejects.toThrow(message);
  });
});

describe('X deletes a published post', () => {
  beforeEach(() => {
    process.env.X_API_KEY = 'app-key';
    process.env.X_API_SECRET = 'app-secret';
  });
  const tweet = 'https://api.x.com/2/tweets/111';

  it('sends one signed DELETE and says X may bill it', async () => {
    const calls = answers(() => ({ body: { data: { deleted: true } } }));
    const provider = new XOwnKeyProvider();
    await provider.deletePublishedPost('me', 'user-token:user-secret:own-key:own-secret', '111');
    expect(calls.map((c) => [c.method, c.url])).toEqual([['DELETE', tweet]]);
    expect(calls[0].headers.Authorization).toContain('oauth_consumer_key="own-key"');
    expect(calls[0].headers.Authorization).toContain('oauth_token="user-token"');
    expect(provider.deleteOnPlatformNotice).toContain('bills your X app');
    expect(provider.deleteOnPlatformNotice).toContain('read');
    expect(provider.deleteRepliesWithPost).toBeFalsy();
  });

  it("is offered only on the customer's own X app, never the shared one PostDelegate pays for", () => {
    expect(new XOwnKeyProvider().deletePublishedAvailable).toBe(true);
    expect(new XProvider().deletePublishedAvailable).toBe(false);
  });

  it('counts a 404 as deleted only when reading it back finds nothing', async () => {
    let calls = answers((_url, method) =>
      method === 'DELETE'
        ? { status: 404, body: { title: 'Not Found Error' } }
        : { body: { errors: [{ type: 'https://api.twitter.com/2/problems/resource-not-found' }] } }
    );
    await expect(new XProvider().deletePublishedPost('me', 't:s', '111')).resolves.toBeUndefined();
    expect(calls.map((c) => c.method)).toEqual(['DELETE', 'GET']);
    jest.restoreAllMocks();

    answers((_url, method) =>
      method === 'DELETE' ? { body: { data: { deleted: false } } } : { body: { data: { id: '111' } } }
    );
    await expect(new XProvider().deletePublishedPost('me', 't:s', '111')).rejects.toThrow(
      'X did not delete the post, it is still there.'
    );
    jest.restoreAllMocks();

    calls = answers((_url, method) =>
      method === 'DELETE' ? { status: 404, body: {} } : { status: 503, body: {} }
    );
    await expect(new XProvider().deletePublishedPost('me', 't:s', '111')).rejects.toThrow(
      'X could not confirm the post was deleted.'
    );
  });

  it.each([
    [401, RefreshToken],
    [403, MissingPermission],
    [429, PlatformLimit],
    [500, BadBody],
  ])('maps %s', async (status, type) => {
    answers(() => ({ status, body: { title: 'error' } }));
    await expect(new XProvider().deletePublishedPost('me', 't:s', '111')).rejects.toBeInstanceOf(type);
  });

  it("names the own app's credit problem", async () => {
    answers(() => ({ status: 402, body: { title: 'CreditsDepleted' } }));
    await expect(
      new XOwnKeyProvider().deletePublishedPost('me', 't:s:k:ks', '111')
    ).rejects.toThrow(/credits/i);
  });
});
