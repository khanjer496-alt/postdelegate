const mockClient = { deleteCast: jest.fn() };
jest.mock('@neynar/nodejs-sdk', () => ({
  NeynarAPIClient: class {
    constructor() {
      return mockClient;
    }
  },
}));
jest.mock('@gitroom/nestjs-libraries/dtos/webhooks/webhook.url.validator', () => ({
  isSafePublicHttpsUrl: jest.fn(async () => true),
}));

import 'reflect-metadata';
import { WordpressProvider } from '@gitroom/nestjs-libraries/integrations/social/wordpress.provider';
import { HashnodeProvider } from '@gitroom/nestjs-libraries/integrations/social/hashnode.provider';
import { LemmyProvider } from '@gitroom/nestjs-libraries/integrations/social/lemmy.provider';
import { FarcasterProvider } from '@gitroom/nestjs-libraries/integrations/social/farcaster.provider';
import {
  BadBody,
  MissingPermission,
  PlatformLimit,
  RefreshToken,
} from '@gitroom/nestjs-libraries/integrations/social.abstract';

afterEach(() => {
  jest.restoreAllMocks();
  mockClient.deleteCast.mockReset();
});
const answers = (answer: (method: string, url: string, body?: any) => { status?: number; body?: any }) => {
  const calls: { method: string; url: string; body?: any; headers?: any }[] = [];
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (url: any, options: any = {}) => {
    const method = options.method || 'GET';
    calls.push({ method, url: String(url), body: options.body, headers: options.headers });
    const { status = 200, body = {} } = answer(method, String(url), options.body);
    return { ok: status < 300, status, json: async () => body, text: async () => JSON.stringify(body) } as any;
  });
  return calls;
};

describe('WordPress moves the post to the Trash', () => {
  const token = Buffer.from(JSON.stringify({ domain: 'https://blog.example/', username: 'u', password: 'p' })).toString('base64');
  const published = { releaseId: '12', settings: JSON.stringify({ type: 'posts' }) };
  const wp = () => new WordpressProvider().deletePublishedPost('site', token, '12', {} as any, published);

  it('DELETEs without force on the post type route, then reads the post back in the Trash', async () => {
    const calls = answers(() => ({ body: { id: 12, status: 'trash' } }));
    await expect(wp()).resolves.toBe('Moved to Trash on WordPress. It can still be restored there.');
    expect(calls.map((c) => [c.method, c.url])).toEqual([
      ['DELETE', 'https://blog.example/wp-json/wp/v2/posts/12'],
      ['GET', 'https://blog.example/wp-json/wp/v2/posts/12?context=edit'],
    ]);
    expect(calls.some((c) => c.url.includes('force'))).toBe(false);
    expect(calls[0].headers.Authorization).toBe(`Basic ${Buffer.from('u:p').toString('base64')}`);
  });

  it('says "moved to Trash on WordPress" in the dialog', () => {
    const provider = new WordpressProvider();
    expect(provider.deleteOnPlatformLabel).toBe('Also move it to the Trash on WordPress');
    expect(provider.deleteOnPlatformHint).toMatch(/^Moved to Trash on WordPress/);
  });

  it('never counts it until WordPress shows it in the Trash', async () => {
    answers((method) => ({ body: { id: 12, status: method === 'GET' ? 'publish' : 'trash' } }));
    await expect(wp()).rejects.toThrow('did not confirm the post is in the Trash');
  });

  it('accepts one already in the Trash once it reads back there', async () => {
    answers((method) =>
      method === 'DELETE' ? { status: 410, body: { code: 'rest_already_trashed' } } : { body: { status: 'trash' } }
    );
    await expect(wp()).resolves.toBe('Moved to Trash on WordPress. It can still be restored there.');
  });

  it('stops with a clear message on a site with the Trash turned off, and never forces a delete', async () => {
    const calls = answers(() => ({ status: 501, body: { code: 'rest_trash_not_supported' } }));
    await expect(wp()).rejects.toThrow('Trash turned off');
    expect(calls).toHaveLength(1);
  });

  it('counts a 404 only for an unknown post id, never for a post type route that is gone', async () => {
    answers(() => ({ status: 404, body: { code: 'rest_post_invalid_id' } }));
    // never "can be restored" for a post that was deleted permanently
    await expect(wp()).resolves.toBe(
      'The post was already deleted permanently on WordPress, so there was nothing to move to the Trash.'
    );
    jest.restoreAllMocks();
    answers(() => ({ status: 404, body: { code: 'rest_no_route' } }));
    await expect(wp()).rejects.toBeInstanceOf(BadBody);
  });

  it('refuses a post without a stored type up front', () => {
    expect(new WordpressProvider().deletePublishedRefusal({ releaseId: '12', settings: '{}' })).toMatch(/post type/);
    expect(new WordpressProvider().deletePublishedRefusal(published)).toBeUndefined();
  });

  it.each([
    [403, MissingPermission],
    [429, PlatformLimit],
    [500, BadBody],
  ])('maps %s', async (status, type) => {
    answers(() => ({ status, body: { code: 'x' } }));
    await expect(wp()).rejects.toBeInstanceOf(type);
  });
});

describe('Hashnode removes the post', () => {
  it('calls removePost with the token', async () => {
    const calls = answers(() => ({ body: { data: { removePost: { post: { id: 'p1' } } } } }));
    await new HashnodeProvider().deletePublishedPost('pub', 'pat', 'p1');
    expect(calls[0].url).toBe('https://gql-beta.hashnode.com');
    expect(JSON.parse(calls[0].body)).toMatchObject({ variables: { id: 'p1' } });
    expect(JSON.parse(calls[0].body).query).toContain('removePost');
  });

  it('counts NOT_FOUND as deleted only when the post reads back as null', async () => {
    answers((_m, _u, body) =>
      String(body).includes('removePost')
        ? { body: { errors: [{ extensions: { code: 'NOT_FOUND' } }] } }
        : { body: { data: { post: null } } }
    );
    await expect(new HashnodeProvider().deletePublishedPost('pub', 'pat', 'p1')).resolves.toBeUndefined();
    jest.restoreAllMocks();
    answers((_m, _u, body) =>
      String(body).includes('removePost')
        ? { body: { errors: [{ extensions: { code: 'NOT_FOUND' } }] } }
        : { body: { data: { post: { id: 'p1' } } } }
    );
    await expect(new HashnodeProvider().deletePublishedPost('pub', 'pat', 'p1')).rejects.toBeInstanceOf(BadBody);
  });

  it.each([
    ['UNAUTHENTICATED', RefreshToken],
    ['FORBIDDEN', MissingPermission],
  ])('maps %s', async (code, type) => {
    answers(() => ({ body: { errors: [{ extensions: { code } }] } }));
    await expect(new HashnodeProvider().deletePublishedPost('pub', 'pat', 'p1')).rejects.toBeInstanceOf(type);
  });
});

describe('Lemmy deletes the post in each community, or a comment', () => {
  const lemmy = () => {
    const provider = new LemmyProvider();
    jest.spyOn(provider as any, 'getJwtAndService').mockResolvedValue({ jwt: 'jwt', service: 'https://lemmy.example' });
    return provider;
  };

  it('deletes every community post and checks Lemmy says deleted', async () => {
    const calls = answers(() => ({ body: { post_view: { post: { deleted: true } } } }));
    await lemmy().deletePublishedPost('me', 't', '5,6', {} as any, { releaseId: '5,6', releaseURL: 'https://lemmy.example/post/5' });
    expect(calls.map((c) => [c.url, JSON.parse(c.body)])).toEqual([
      ['https://lemmy.example/api/v3/post/delete', { post_id: 5, deleted: true }],
      ['https://lemmy.example/api/v3/post/delete', { post_id: 6, deleted: true }],
    ]);
  });

  it('deletes a comment row as a comment', async () => {
    const calls = answers(() => ({ body: { comment_view: { comment: { deleted: true } } } }));
    await lemmy().deletePublishedPost('me', 't', '9', {} as any, { releaseId: '9', releaseURL: 'https://lemmy.example/comment/9' });
    expect(calls[0].url).toBe('https://lemmy.example/api/v3/comment/delete');
    expect(JSON.parse(calls[0].body)).toEqual({ comment_id: 9, deleted: true });
  });

  it('says how many community posts went when a later one fails, and maps 401/403', async () => {
    let n = 0;
    answers(() => (n++ === 0 ? { body: { post_view: { post: { deleted: true } } } } : { status: 400, body: { error: 'x' } }));
    await expect(
      lemmy().deletePublishedPost('me', 't', '5,6', {} as any, { releaseId: '5,6', releaseURL: 'https://lemmy.example/post/5' })
    ).rejects.toThrow('1 of 2 community posts deleted on Lemmy, the others are still there.');
    jest.restoreAllMocks();
    answers(() => ({ status: 401, body: { error: 'not_logged_in' } }));
    await expect(
      lemmy().deletePublishedPost('me', 't', '5', {} as any, { releaseId: '5', releaseURL: 'https://lemmy.example/post/5' })
    ).rejects.toBeInstanceOf(RefreshToken);
    jest.restoreAllMocks();
    answers(() => ({ status: 400, body: { error: 'no_post_edit_allowed' } }));
    await expect(
      lemmy().deletePublishedPost('me', 't', '5', {} as any, { releaseId: '5', releaseURL: 'https://lemmy.example/post/5' })
    ).rejects.toBeInstanceOf(MissingPermission);
  });

  it('never trusts an answer that does not say deleted', async () => {
    answers(() => ({ status: 400, body: { error: 'couldnt_find_post' } }));
    await expect(
      lemmy().deletePublishedPost('me', 't', '5', {} as any, { releaseId: '5', releaseURL: 'https://lemmy.example/post/5' })
    ).rejects.toThrow('couldnt_find_post');
    jest.restoreAllMocks();
    answers(() => ({ status: 429, body: { error: 'rate_limit_error' } }));
    await expect(
      lemmy().deletePublishedPost('me', 't', '5', {} as any, { releaseId: '5', releaseURL: 'https://lemmy.example/post/5' })
    ).rejects.toBeInstanceOf(PlatformLimit);
  });
});

describe('Farcaster deletes each cast with the signer', () => {
  it('deletes every channel cast', async () => {
    mockClient.deleteCast.mockResolvedValue({ success: true });
    await new FarcasterProvider().deletePublishedPost('me', 'signer', '0xa,0xb');
    expect(mockClient.deleteCast.mock.calls).toEqual([
      [{ signerUuid: 'signer', targetHash: '0xa' }],
      [{ signerUuid: 'signer', targetHash: '0xb' }],
    ]);
  });

  it('says how many casts went when a later one fails, and maps 401/403', async () => {
    mockClient.deleteCast.mockResolvedValueOnce({ success: true }).mockResolvedValueOnce({ success: false });
    await expect(new FarcasterProvider().deletePublishedPost('me', 's', '0xa,0xb')).rejects.toThrow(
      '1 of 2 casts deleted on Farcaster, the others are still there.'
    );
    mockClient.deleteCast.mockReset();
    mockClient.deleteCast.mockRejectedValue({ response: { status: 401 } });
    await expect(new FarcasterProvider().deletePublishedPost('me', 's', '0xa')).rejects.toBeInstanceOf(RefreshToken);
    mockClient.deleteCast.mockRejectedValue({ response: { status: 403 } });
    await expect(new FarcasterProvider().deletePublishedPost('me', 's', '0xa')).rejects.toBeInstanceOf(MissingPermission);
  });

  it('never reports a failed or limited delete as deleted', async () => {
    mockClient.deleteCast.mockResolvedValue({ success: false });
    await expect(new FarcasterProvider().deletePublishedPost('me', 's', '0xa')).rejects.toBeInstanceOf(BadBody);
    mockClient.deleteCast.mockRejectedValue({ response: { status: 429 } });
    await expect(new FarcasterProvider().deletePublishedPost('me', 's', '0xa')).rejects.toBeInstanceOf(PlatformLimit);
  });
});
