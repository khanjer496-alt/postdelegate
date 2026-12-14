jest.mock('googleapis', () => ({ google: { auth: { OAuth2: jest.fn() }, oauth2: jest.fn() } }));
jest.mock('@gitroom/nestjs-libraries/dtos/webhooks/webhook.url.validator', () => ({
  isSafePublicHttpsUrl: jest.fn(async () => true),
}));

import 'reflect-metadata';
import { GmbProvider } from '@gitroom/nestjs-libraries/integrations/social/gmb.provider';
import { TumblrProvider } from '@gitroom/nestjs-libraries/integrations/social/tumblr.provider';
import { DribbbleProvider } from '@gitroom/nestjs-libraries/integrations/social/dribbble.provider';
import { MoltbookProvider } from '@gitroom/nestjs-libraries/integrations/social/moltbook.provider';
import { VkProvider } from '@gitroom/nestjs-libraries/integrations/social/vk.provider';
import { SlackProvider } from '@gitroom/nestjs-libraries/integrations/social/slack.provider';
import {
  BadBody,
  MissingPermission,
  PlatformLimit,
  RefreshToken,
} from '@gitroom/nestjs-libraries/integrations/social.abstract';

afterEach(() => jest.restoreAllMocks());
const answers = (answer: (method: string, url: string) => { status?: number; body?: any }) => {
  const calls: { method: string; url: string; body?: any }[] = [];
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (url: any, options: any = {}) => {
    const method = options.method || 'GET';
    calls.push({ method, url: String(url), body: options.body });
    const { status = 200, body = {} } = answer(method, String(url));
    return {
      ok: status < 300,
      status,
      text: async () => JSON.stringify(body),
      json: async () => body,
    } as any;
  });
  return calls;
};

describe('the shared verified delete (Google Business Profile, Tumblr, Dribbble, Moltbook)', () => {
  const NAME = 'accounts/1/locations/2/localPosts/3';

  it('sends each network its delete', async () => {
    const calls = answers(() => ({ status: 204 }));
    await new GmbProvider().deletePublishedPost('locations/2', 'tok', NAME);
    await new TumblrProvider().deletePublishedPost('myblog', 'tok', '77');
    await new DribbbleProvider().deletePublishedPost('me', 'tok', '55');
    await new MoltbookProvider().deletePublishedPost('me', 'tok', '9');
    expect(calls.map((c) => [c.method, c.url, c.body])).toEqual([
      ['DELETE', `https://mybusiness.googleapis.com/v4/${NAME}`, undefined],
      ['POST', 'https://api.tumblr.com/v2/blog/myblog/post/delete', '{"id":"77"}'],
      ['DELETE', 'https://api.dribbble.com/v2/shots/55', undefined],
      ['DELETE', 'https://www.moltbook.com/api/v1/posts/9', undefined],
    ]);
  });

  it('never takes a renamed Tumblr blog (every read 404s) for a deleted post', async () => {
    answers(() => ({ status: 404 }));
    await expect(new TumblrProvider().deletePublishedPost('oldname', 'tok', '77')).rejects.toThrow(
      'Tumblr could not confirm the post was deleted. Check it on Tumblr'
    );
  });

  it('says "try again" when the blog check meets a temporary 5xx', async () => {
    answers((method, url) => ({ status: url.endsWith('/info') ? 503 : 404 }));
    await expect(new TumblrProvider().deletePublishedPost('myblog', 'tok', '77')).rejects.toThrow(
      'Tumblr could not confirm the post was deleted. Try again in a moment.'
    );
  });

  it("checks a Google post's location before trusting a 404", async () => {
    const calls = answers((method, url) => ({ status: url.includes('?pageSize=1') ? 200 : 404 }));
    await new GmbProvider().deletePublishedPost('locations/2', 'tok', NAME);
    expect(calls[2].url).toBe('https://mybusiness.googleapis.com/v4/accounts/1/locations/2/localPosts?pageSize=1');
  });

  it('never deletes a Google post it does not know the resource name of', async () => {
    const calls = answers(() => ({ status: 204 }));
    await expect(new GmbProvider().deletePublishedPost('l', 'tok', 'missing')).rejects.toBeInstanceOf(BadBody);
    expect(calls).toHaveLength(0);
  });

  it('counts a 404 as deleted only when reading it back answers 404 too and the blog still reads', async () => {
    const calls = answers((method, url) => ({ status: url.endsWith('/info') ? 200 : 404 }));
    await expect(new TumblrProvider().deletePublishedPost('myblog', 'tok', '77')).resolves.toBeUndefined();
    expect(calls.slice(1).map((c) => [c.method, c.url])).toEqual([
      ['GET', 'https://api.tumblr.com/v2/blog/myblog/posts/77'],
      ['GET', 'https://api.tumblr.com/v2/blog/myblog/info'],
    ]);
    jest.restoreAllMocks();
    answers((method) => ({ status: method === 'GET' ? 200 : 404 }));
    await expect(new DribbbleProvider().deletePublishedPost('me', 'tok', '55')).rejects.toThrow('Dribbble did not delete the post, it is still there');
    jest.restoreAllMocks();
    answers((method) => ({ status: method === 'GET' ? 500 : 404 }));
    await expect(new DribbbleProvider().deletePublishedPost('me', 'tok', '55')).rejects.toThrow('could not confirm');
  });

  it.each([
    [401, RefreshToken],
    [403, MissingPermission],
    [429, PlatformLimit],
    [500, BadBody],
  ])('maps %s', async (status, type) => {
    answers(() => ({ status }));
    await expect(new MoltbookProvider().deletePublishedPost('me', 'tok', '9')).rejects.toBeInstanceOf(type);
  });

  it('refuses a Moltbook post with comments (Moltbook cannot delete them), deletes replies with Dribbble shots', () => {
    const moltbook = new MoltbookProvider();
    expect(moltbook.deletePublishedRefusal({ releaseId: '9', releaseURL: 'https://www.moltbook.com/post/9' })).toBeUndefined();
    expect(moltbook.deletePublishedRefusal({ releaseId: 'c1', releaseURL: 'https://www.moltbook.com/post/9' })).toMatch(/comments/);
    expect(new DribbbleProvider().deleteRepliesWithPost).toBe(true);
  });
});

describe('VK deletes the wall post', () => {
  it('calls wall.delete for the owner wall, its comments go with it', async () => {
    const calls = answers(() => ({ body: { response: 1 } }));
    const vk = new VkProvider();
    await vk.deletePublishedPost('123', 'tok', '45');
    expect(calls[0].url).toContain('https://api.vk.ru/method/wall.delete?');
    expect([...(calls[0].body as FormData).entries()]).toEqual([['owner_id', '123'], ['post_id', '45']]);
    expect(vk.deleteRepliesWithPost).toBe(true);
  });

  it.each([
    [5, RefreshToken],
    [15, MissingPermission],
    [29, PlatformLimit],
    [100, BadBody],
  ])('maps error %s', async (code, type) => {
    answers(() => ({ body: { error: { error_code: code, error_msg: 'x' } } }));
    await expect(new VkProvider().deletePublishedPost('123', 'tok', '45')).rejects.toBeInstanceOf(type);
  });
});

describe('Slack deletes the bot message', () => {
  const published = { releaseId: '1700.1', releaseURL: 'https://team.slack.com/archives/C0123/p17000001?thread_ts=1&cid=C0123' };

  it('calls chat.delete in the channel of the permalink', async () => {
    const calls = answers(() => ({ body: { ok: true } }));
    await new SlackProvider().deletePublishedPost('team', 'tok', '1700.1', {} as any, published);
    expect(calls[0]).toMatchObject({ method: 'POST', url: 'https://slack.com/api/chat.delete' });
    expect(JSON.parse(calls[0].body)).toEqual({ channel: 'C0123', ts: '1700.1' });
  });

  it('refuses a message without a permalink up front', () => {
    expect(new SlackProvider().deletePublishedRefusal({ releaseId: '1', releaseURL: '' })).toMatch(/channel/);
    expect(new SlackProvider().deletePublishedRefusal(published)).toBeUndefined();
  });

  it.each([
    [{ status: 429, body: { ok: false, error: 'ratelimited' } }, PlatformLimit],
    [{ body: { ok: false, error: 'token_revoked' } }, RefreshToken],
    [{ body: { ok: false, error: 'cant_delete_message' } }, MissingPermission],
    [{ body: { ok: false, error: 'message_not_found' } }, BadBody],
  ])('never reports %j as deleted', async (answer, type) => {
    answers(() => answer);
    await expect(
      new SlackProvider().deletePublishedPost('team', 'tok', '1700.1', {} as any, published)
    ).rejects.toBeInstanceOf(type);
  });
});
