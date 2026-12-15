// publishing a reply waits for the container first
jest.mock('@gitroom/helpers/utils/timer', () => ({
  timer: jest.fn(async () => undefined),
}));
import 'reflect-metadata';
import { ThreadsProvider } from '@gitroom/nestjs-libraries/integrations/social/threads.provider';
import {
  BadBody,
  MissingPermission,
  PlatformLimit,
  RefreshToken,
} from '@gitroom/nestjs-libraries/integrations/social.abstract';

// The engagement calls (PD_FF_ENGAGEMENT) answer through the global fetch,
// publishing a reply through this.fetch; both are replaced, nothing is sent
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
  const global = jest.spyOn(globalThis, 'fetch').mockImplementation(respond);
  const instance = new ThreadsProvider();
  instance.fetch = jest.fn(respond) as any;
  return { instance, calls, global };
};

const original = process.env.THREADS_OPTIONAL_SCOPES;
afterEach(() => {
  jest.restoreAllMocks();
  if (original === undefined) delete process.env.THREADS_OPTIONAL_SCOPES;
  else process.env.THREADS_OPTIONAL_SCOPES = original;
});

describe('ThreadsProvider engagement scopes', () => {
  it('never requests the engagement permissions by default', () => {
    delete process.env.THREADS_OPTIONAL_SCOPES;
    const provider = new ThreadsProvider();
    expect(provider.scopes).toEqual(['threads_basic', 'threads_content_publish']);
    expect(provider.mentionsAvailable).toBe(false);
    expect(provider.searchAvailable).toBe(false);
    expect(provider.replyToPostAvailable).toBe(false);
    expect(provider.deletePublishedAvailable).toBe(false);
  });

  it('requests each one only when THREADS_OPTIONAL_SCOPES lists it', () => {
    process.env.THREADS_OPTIONAL_SCOPES =
      'threads_manage_replies,threads_delete,threads_manage_mentions,threads_keyword_search';
    const provider = new ThreadsProvider();
    expect(provider.scopes).toEqual([
      'threads_basic',
      'threads_content_publish',
      'threads_manage_replies',
      'threads_delete',
      'threads_manage_mentions',
      'threads_keyword_search',
    ]);
    expect(provider.mentionsAvailable).toBe(true);
    expect(provider.searchAvailable).toBe(true);
    expect(provider.replyToPostAvailable).toBe(true);
    expect(provider.deletePublishedAvailable).toBe(true);

    process.env.THREADS_OPTIONAL_SCOPES = 'threads_keyword_search';
    const searchOnly = new ThreadsProvider();
    expect(searchOnly.searchAvailable).toBe(true);
    expect(searchOnly.mentionsAvailable).toBe(false);
    expect(searchOnly.deletePublishedAvailable).toBe(false);
  });
});

describe('ThreadsProvider mentions and search', () => {
  const post = {
    id: 'th-1',
    text: 'Loving @brand coffee',
    username: 'fan',
    permalink: 'https://www.threads.com/@fan/post/abc',
    timestamp: '2026-12-14T09:00:00+0000',
    media_type: 'TEXT_POST',
  };

  it('reads the mentions of the channel', async () => {
    const { instance, calls } = answers(() => ({ body: { data: [post] } }));
    await expect(instance.mentionPosts('user-1', 'token', 25)).resolves.toEqual([
      {
        id: 'th-1',
        text: 'Loving @brand coffee',
        username: 'fan',
        createdAt: '2026-12-14T09:00:00+0000',
        permalink: 'https://www.threads.com/@fan/post/abc',
        mediaType: 'TEXT_POST',
      },
    ]);
    const url = new URL(calls[0].url);
    expect(url.origin + url.pathname).toBe(
      'https://graph.threads.net/v1.0/user-1/mentions'
    );
    expect(url.searchParams.get('limit')).toBe('25');
    expect(url.searchParams.get('fields')).toContain('permalink');
  });

  it('searches public posts by keyword or topic, top or recent', async () => {
    const { instance, calls } = answers(() => ({ body: { data: [post] } }));
    await instance.searchPublicPosts(
      'user-1',
      'token',
      { query: 'cold brew', recent: false, topic: false },
      25
    );
    await instance.searchPublicPosts(
      'user-1',
      'token',
      { query: 'coffee', recent: true, topic: true },
      25
    );
    const [first, second] = calls.map((call) => new URL(call.url));
    expect(first.pathname).toBe('/v1.0/keyword_search');
    expect(first.searchParams.get('q')).toBe('cold brew');
    expect(first.searchParams.get('search_type')).toBe('TOP');
    expect(first.searchParams.get('search_mode')).toBe('KEYWORD');
    expect(second.searchParams.get('search_type')).toBe('RECENT');
    expect(second.searchParams.get('search_mode')).toBe('TAG');
  });

  it('asks for a reconnect when the token lacks the permission', async () => {
    const { instance } = answers(() => ({
      status: 403,
      body: {
        error: {
          message: '(#10) Application does not have permission for this action',
          code: 10,
        },
      },
    }));
    await expect(
      instance.searchPublicPosts(
        'user-1',
        'token',
        { query: 'coffee', recent: false, topic: false },
        25
      )
    ).rejects.toEqual(
      new MissingPermission(
        'Reconnect Threads to allow PostDelegate to search public posts.'
      )
    );
    await expect(instance.mentionPosts('user-1', 'token', 25)).rejects.toThrow(
      'Reconnect Threads to allow PostDelegate to read your mentions.'
    );
  });

  it('names the daily search quota once it is used up, and sends the search once', async () => {
    const { instance, calls } = answers(() => ({
      status: 400,
      body: { error: { message: 'Application request limit reached', code: 4 } },
    }));
    const search = instance.searchPublicPosts(
      'user-1',
      'token',
      { query: 'coffee', recent: false, topic: false },
      25
    );
    await expect(search).rejects.toBeInstanceOf(PlatformLimit);
    await expect(search).rejects.toThrow('2,200 searches a day');
    expect(calls).toHaveLength(1);
  });

  it('asks for a new token when it expired, and passes other errors on', async () => {
    const expired = answers(() => ({
      status: 400,
      body: { error: { message: 'Error validating access token', code: 190 } },
    }));
    await expect(
      expired.instance.mentionPosts('user-1', 'token', 25)
    ).rejects.toBeInstanceOf(RefreshToken);
    jest.restoreAllMocks();

    const other = answers(() => ({
      status: 400,
      body: { error: { message: 'Invalid parameter', code: 100 } },
    }));
    const read = other.instance.mentionPosts('user-1', 'token', 25);
    await expect(read).rejects.toBeInstanceOf(BadBody);
    await expect(read).rejects.toThrow('Invalid parameter');
  });
});

describe('ThreadsProvider replies and deletes', () => {
  it('replies to a public post and publishes the reply once', async () => {
    const { instance, calls } = answers((url, method) => {
      if (method === 'POST' && url.endsWith('/user-1/threads')) {
        return { body: { id: 'container-1' } };
      }
      if (url.includes('/container-1?fields=status')) {
        return { body: { status: 'FINISHED' } };
      }
      if (url.includes('/threads_publish')) {
        return { body: { id: 'reply-1' } };
      }
      return {
        body: { id: 'reply-1', permalink: 'https://www.threads.com/@brand/post/r1' },
      };
    });
    await expect(
      instance.replyToPost('user-1', 'token', 'th-1', 'Thanks for the shout-out!')
    ).resolves.toEqual({
      id: 'reply-1',
      url: 'https://www.threads.com/@brand/post/r1',
    });
    const container = calls[0].body as FormData;
    expect(container.get('reply_to_id')).toBe('th-1');
    expect(container.get('media_type')).toBe('TEXT');
    expect(container.get('text')).toBe('Thanks for the shout-out!');
    expect(
      calls.filter((call) => call.url.includes('/threads_publish'))
    ).toHaveLength(1);
    expect(calls.find((call) => call.url.includes('/threads_publish'))!.url).toContain(
      'creation_id=container-1'
    );
  });

  it('does not publish anything when the reply permission is missing', async () => {
    const { instance, calls } = answers(() => ({
      status: 403,
      body: { error: { message: '(#200) Permissions error', code: 200 } },
    }));
    await expect(
      instance.replyToPost('user-1', 'token', 'th-1', 'Hello')
    ).rejects.toThrow('Reconnect Threads to allow PostDelegate to reply to posts.');
    expect(calls).toHaveLength(1);
  });

  it('deletes a published post with a DELETE on its id', async () => {
    const { instance, calls } = answers(() => ({
      body: { success: true, deleted_id: 'th-9' },
    }));
    await instance.deletePublishedPost('user-1', 'token', 'th-9');
    expect(calls).toHaveLength(1);
    expect(calls[0].method).toBe('DELETE');
    expect(calls[0].url).toBe(
      'https://graph.threads.net/v1.0/th-9?access_token=token'
    );
  });

  it.each([{}, { success: true, deleted_id: 'other' }])('refuses an invalid delete receipt %j', async (body) => {
    const { instance } = answers(() => ({ body }));
    await expect(instance.deletePublishedPost('user-1', 'token', 'th-9')).rejects.toThrow('could not confirm');
  });

  it('does not count a missing publish id as a sent reply', async () => {
    const { instance, calls } = answers((url) => ({
      body: url.endsWith('/threads') ? { id: 'container-1' }
        : url.includes('fields=status') ? { status: 'FINISHED' } : {},
    }));
    await expect(instance.replyToPost('user-1', 'token', 'th-1', 'Reply')).rejects.toThrow('confirm');
    expect(calls.filter(c => c.url.includes('threads_publish'))).toHaveLength(1);
    expect(calls.some(c => c.url.includes('/undefined'))).toBe(false);
  });

  it('keeps the local receipt when both delete and read say missing or inaccessible', async () => {
    const { instance, calls } = answers(() => ({
      status: 400,
      body: {
        error: {
          message: 'Unsupported delete request. Object with ID th-9 does not exist',
          code: 100,
          error_subcode: 33,
        },
      },
    }));
    await expect(
      instance.deletePublishedPost('user-1', 'token', 'th-9')
    ).rejects.toThrow('could not confirm the post was deleted');
    expect(calls.map((call) => [call.method, call.url])).toEqual([
      ['DELETE', 'https://graph.threads.net/v1.0/th-9?access_token=token'],
      ['GET', 'https://graph.threads.net/v1.0/th-9?fields=id&access_token=token'],
    ]);
    // a read of a post that does not exist is still an error
    await expect(instance.mentionPosts('user-1', 'token', 25)).rejects.toBeInstanceOf(BadBody);
  });

  it('never reports a delete when the post can still be read, or the read fails otherwise', async () => {
    const stillThere = answers((_url, method) =>
      method === 'DELETE'
        ? { status: 400, body: {
        error: {
          message: 'Unsupported delete request. Object with ID th-9 does not exist',
          code: 100,
          error_subcode: 33,
        },
      } }
        : { body: { id: 'th-9' } }
    );
    await expect(
      stillThere.instance.deletePublishedPost('user-1', 'token', 'th-9')
    ).rejects.toThrow('Threads did not delete the post, it is still there.');
    jest.restoreAllMocks();

    const unknown = answers((_url, method) =>
      method === 'DELETE'
        ? { status: 400, body: {
        error: {
          message: 'Unsupported delete request. Object with ID th-9 does not exist',
          code: 100,
          error_subcode: 33,
        },
      } }
        : { status: 500, body: { error: { message: 'Service unavailable', code: 2 } } }
    );
    await expect(
      unknown.instance.deletePublishedPost('user-1', 'token', 'th-9')
    ).rejects.toThrow('Threads could not confirm the post was deleted.');
  });

  it('waits about 30 s at most for a reply, then says to check Threads first', async () => {
    const { instance, calls } = answers((url, method) => {
      if (method === 'POST' && url.endsWith('/user-1/threads')) {
        return { body: { id: 'container-1' } };
      }
      return { body: { status: 'IN_PROGRESS' } };
    });
    await expect(
      instance.replyToPost('user-1', 'token', 'th-1', 'Hello')
    ).rejects.toThrow('Check the post on Threads before trying again');
    expect(calls.filter((call) => call.url.includes('fields=status'))).toHaveLength(12);
    expect(calls.some((call) => call.url.includes('/threads_publish'))).toBe(false);
  });

  it('returns the reply without its link when the link cannot be read', async () => {
    const { instance, calls } = answers((url, method) => {
      if (method === 'POST' && url.endsWith('/user-1/threads')) {
        return { body: { id: 'container-1' } };
      }
      if (url.includes('/container-1?fields=status')) {
        return { body: { status: 'FINISHED' } };
      }
      if (url.includes('/threads_publish')) {
        return { body: { id: 'reply-1' } };
      }
      return { status: 500, body: { error: { message: 'oops', code: 2 } } };
    });
    await expect(
      instance.replyToPost('user-1', 'token', 'th-1', 'Hello')
    ).resolves.toEqual({ id: 'reply-1', url: undefined });
    expect(calls.filter((call) => call.url.includes('/threads_publish'))).toHaveLength(1);
  });

  it('names the daily delete limit and the missing permission', async () => {
    const limited = answers(() => ({
      status: 429,
      body: { error: { message: 'Too many calls', code: 32 } },
    }));
    await expect(
      limited.instance.deletePublishedPost('user-1', 'token', 'th-9')
    ).rejects.toThrow('100 deletes a day');
    jest.restoreAllMocks();

    const missing = answers(() => ({
      status: 403,
      body: { error: { message: 'Permissions error', code: 10 } },
    }));
    await expect(
      missing.instance.deletePublishedPost('user-1', 'token', 'th-9')
    ).rejects.toThrow('Reconnect Threads to allow PostDelegate to delete posts.');
  });
});

it('REVIEW – a negative delete result cannot be reported as deleted', async () => {
  const { instance } = answers(() => ({ body: { success: false } }));
  await expect(instance.deletePublishedPost('user-1', 'token', 'th-9')).rejects.toThrow();
});
