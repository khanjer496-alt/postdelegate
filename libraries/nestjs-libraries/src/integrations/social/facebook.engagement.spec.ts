import 'reflect-metadata';
import { FacebookProvider } from '@gitroom/nestjs-libraries/integrations/social/facebook.provider';
import {
  BadBody,
  MissingPermission,
  PlatformLimit,
  RefreshToken,
} from '@gitroom/nestjs-libraries/integrations/social.abstract';

// The network delete (PD_FF_ENGAGEMENT) answers through the global fetch,
// publishing through this.fetch; both are replaced, nothing is sent
const answers = (
  answer: (url: string, method: string) => { status?: number; body: any }
) => {
  const calls: { url: string; method: string; body?: any }[] = [];
  const respond = async (url: any, options: any = {}) => {
    const method = options.method || 'GET';
    calls.push({ url: String(url), method, body: options.body });
    const { status = 200, body } = answer(String(url), method);
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => body,
    } as any;
  };
  jest.spyOn(globalThis, 'fetch').mockImplementation(respond);
  const instance = new FacebookProvider();
  instance.fetch = jest.fn(respond) as any;
  return { instance, calls };
};
const gone = {
  error: { message: 'Object with ID does not exist', code: 100, error_subcode: 33 },
};
const graph = 'https://graph.facebook.com/v25.0';

afterEach(() => jest.restoreAllMocks());

describe('FacebookProvider deletes a published Page post', () => {
  it('needs only the default pages_manage_posts, and only the post (comments go with it)', () => {
    const provider = new FacebookProvider();
    expect(provider.scopes).toContain('pages_manage_posts');
    expect(provider.deletePublishedAvailable).toBe(true);
    expect(provider.deleteRepliesWithPost).toBe(true);
  });

  it('refuses every story up front (a multi-media story is several stories, only the last id is stored)', () => {
    const provider = new FacebookProvider();
    expect(
      provider.deletePublishedRefusal({ releaseId: '99', releaseURL: 'https://www.facebook.com/stories/99' })
    ).toMatch(/stories cannot be deleted/);
    expect(
      provider.deletePublishedRefusal({ releaseId: '123_456', releaseURL: 'https://www.facebook.com/123_456' })
    ).toBeUndefined();
  });

  it('sends one DELETE on the post id with the Page token', async () => {
    const { instance, calls } = answers(() => ({ body: { success: true } }));
    await instance.deletePublishedPost('page-1', 'page token', '123_456');
    expect(calls).toEqual([
      {
        url: `${graph}/123_456?access_token=page%20token`,
        method: 'DELETE',
        body: undefined,
      },
    ]);
    expect(instance.fetch).not.toHaveBeenCalled();
  });

  it('keeps the local receipt when both delete and read say missing or inaccessible', async () => {
    const confirmed = answers(() => ({ status: 400, body: gone }));
    await expect(
      confirmed.instance.deletePublishedPost('page-1', 'token', '123_456')
    ).rejects.toThrow('could not confirm the post was deleted');
    expect(confirmed.calls.map((call) => [call.method, call.url])).toEqual([
      ['DELETE', `${graph}/123_456?access_token=token`],
      ['GET', `${graph}/123_456?fields=id&access_token=token`],
    ]);
    jest.restoreAllMocks();

    const stillThere = answers((_url, method) =>
      method === 'DELETE' ? { status: 400, body: gone } : { body: { id: '123_456' } }
    );
    await expect(
      stillThere.instance.deletePublishedPost('page-1', 'token', '123_456')
    ).rejects.toThrow('Facebook did not delete the post, it is still there.');
    jest.restoreAllMocks();

    const unknown = answers((_url, method) =>
      method === 'DELETE'
        ? { status: 400, body: gone }
        : { status: 500, body: { error: { code: 2, message: 'Service unavailable' } } }
    );
    await expect(
      unknown.instance.deletePublishedPost('page-1', 'token', '123_456')
    ).rejects.toThrow('Facebook could not confirm the post was deleted.');
  });

  it.each([
    [403, { code: 200, message: 'Permissions error' }, MissingPermission, 'Reconnect Facebook to allow PostDelegate to delete Page posts.'],
    [400, { code: 32, message: 'Page request limit reached' }, PlatformLimit, 'Facebook is limiting requests'],
    [401, { code: 190, message: 'Error validating access token' }, RefreshToken, ''],
    [400, { code: 1, message: 'An unknown error occurred' }, BadBody, ''],
  ])('maps a %s with code %j', async (status, error, type, message) => {
    const { instance } = answers(() => ({ status, body: { error } }));
    const result = instance.deletePublishedPost('page-1', 'token', '123_456');
    await expect(result).rejects.toBeInstanceOf(type);
    if (message) await expect(result).rejects.toThrow(message);
  });
});

// the publishing paths keep this.fetch (with its retries) and their
// requests; the shared engagement call is not part of them
describe('FacebookProvider publishing is unchanged', () => {
  it('publishes a text post with one POST to the Page feed', async () => {
    const { instance, calls } = answers(() => ({
      body: { id: '123_456', permalink_url: 'https://www.facebook.com/123/posts/456' },
    }));
    const result = await instance.post(
      'page-1',
      'token',
      [{ id: 'post-1', message: 'Hello', settings: {}, media: [] } as any],
      { id: 'channel' } as any
    );
    expect(result).toEqual([
      {
        id: 'post-1',
        postId: '123_456',
        releaseURL: 'https://www.facebook.com/123/posts/456',
        status: 'success',
      },
    ]);
    expect(instance.fetch).toHaveBeenCalledTimes(1);
    expect(globalThis.fetch).not.toHaveBeenCalled();
    expect(calls[0].url).toBe(`${graph}/page-1/feed?access_token=token&fields=id,permalink_url`);
    expect(JSON.parse(calls[0].body)).toEqual({ message: 'Hello', published: true });
  });

  it('comments under the post with one POST', async () => {
    const { instance, calls } = answers(() => ({
      body: { id: 'comment-1', permalink_url: 'https://www.facebook.com/c' },
    }));
    await expect(
      instance.comment(
        'page-1',
        '123_456',
        undefined,
        'token',
        [{ id: 'reply-1', message: 'More', media: [] } as any],
        { id: 'channel' } as any
      )
    ).resolves.toEqual([
      { id: 'reply-1', postId: 'comment-1', releaseURL: 'https://www.facebook.com/c', status: 'success' },
    ]);
    expect(calls).toHaveLength(1);
    expect(globalThis.fetch).not.toHaveBeenCalled();
    expect(calls[0].url).toBe(`${graph}/123_456/comments?access_token=token&fields=id,permalink_url`);
  });
});
