import 'reflect-metadata';
import { PinterestProvider } from '@gitroom/nestjs-libraries/integrations/social/pinterest.provider';
import { BlueskyProvider } from '@gitroom/nestjs-libraries/integrations/social/bluesky.provider';
import {
  BadBody,
  MissingPermission,
  PlatformLimit,
  RefreshToken,
} from '@gitroom/nestjs-libraries/integrations/social.abstract';

afterEach(() => jest.restoreAllMocks());

describe('Pinterest deletes a published Pin', () => {
  const answers = (answer: (method: string) => number) => {
    const calls: string[][] = [];
    jest.spyOn(globalThis, 'fetch').mockImplementation(async (url: any, options: any = {}) => {
      calls.push([options.method, String(url)]);
      const status = answer(options.method);
      return { ok: status < 300, status, text: async () => '{}' } as any;
    });
    return calls;
  };

  it('needs only the default pins:write', () => {
    const provider = new PinterestProvider();
    expect(provider.scopes).toContain('pins:write');
    expect(provider.deletePublishedAvailable).toBe(true);
  });

  it('sends one DELETE on the Pin', async () => {
    const calls = answers(() => 204);
    await new PinterestProvider().deletePublishedPost('me', 'token', 'pin-1');
    expect(calls).toEqual([['DELETE', 'https://api.pinterest.com/v5/pins/pin-1']]);
  });

  it('counts a 404 as deleted only when the Pin reads 404 too', async () => {
    answers((method) => (method === 'DELETE' ? 404 : 404));
    await expect(new PinterestProvider().deletePublishedPost('me', 't', 'pin-1')).resolves.toBeUndefined();
    jest.restoreAllMocks();
    answers((method) => (method === 'DELETE' ? 404 : 200));
    await expect(new PinterestProvider().deletePublishedPost('me', 't', 'pin-1')).rejects.toThrow('still there');
    jest.restoreAllMocks();
    answers((method) => (method === 'DELETE' ? 404 : 500));
    await expect(new PinterestProvider().deletePublishedPost('me', 't', 'pin-1')).rejects.toThrow('could not confirm');
  });

  it.each([
    [401, RefreshToken],
    [403, MissingPermission],
    [429, PlatformLimit],
    [500, BadBody],
  ])('maps %s', async (status, type) => {
    answers(() => status);
    await expect(new PinterestProvider().deletePublishedPost('me', 't', 'pin-1')).rejects.toBeInstanceOf(type);
  });
});

describe('Bluesky deletes a published post', () => {
  const did = 'did:plc:brand';
  // handles resolve to their DID: the account's old handle still points to it
  const resolveHandle = jest.fn(async ({ handle }: { handle: string }) => {
    if (handle === 'old-brand.bsky.social') return { data: { did } };
    if (handle === 'someone.else') return { data: { did: 'did:plc:other' } };
    throw Object.assign(new Error('Unable to resolve handle'), { status: 400 });
  });
  const withAgent = (deleteRecord: jest.Mock) => {
    const provider = new BlueskyProvider();
    jest.spyOn(provider as any, 'getAgent').mockResolvedValue({
      session: { did, handle: 'brand.bsky.social' },
      resolveHandle,
      com: { atproto: { repo: { deleteRecord } } },
    });
    return provider;
  };

  it.each([
    [`at://${did}/app.bsky.feed.post/3kabc`],
    ['https://bsky.app/profile/brand.bsky.social/post/3kabc'],
    ['https://bsky.app/profile/old-brand.bsky.social/post/3kabc'],
  ])('deletes the record of %s in its own repo', async (postId) => {
    const deleteRecord = jest.fn().mockResolvedValue({ success: true });
    await withAgent(deleteRecord).deletePublishedPost('brand', 'jwt', postId, {} as any);
    expect(deleteRecord).toHaveBeenCalledWith({ repo: did, collection: 'app.bsky.feed.post', rkey: '3kabc' });
  });

  it('never touches another repo, or an id it does not recognise', async () => {
    const deleteRecord = jest.fn();
    const provider = withAgent(deleteRecord);
    await expect(
      provider.deletePublishedPost('brand', 'jwt', 'at://did:plc:other/app.bsky.feed.post/3kabc', {} as any)
    ).rejects.toThrow('another account');
    await expect(
      provider.deletePublishedPost('brand', 'jwt', 'https://bsky.app/profile/someone.else/post/3kabc', {} as any)
    ).rejects.toThrow('another account');
    await expect(provider.deletePublishedPost('brand', 'jwt', 'not-an-id', {} as any)).rejects.toBeInstanceOf(BadBody);
    await expect(
      provider.deletePublishedPost('brand', 'jwt', 'https://bsky.app/profile/nobody.example/post/3kabc', {} as any)
    ).rejects.toThrow('could not tell which account');
    expect(deleteRecord).not.toHaveBeenCalled();
  });

  it('logs in once per delete request (one integration object per channel)', async () => {
    const provider = new BlueskyProvider();
    const deleteRecord = jest.fn().mockResolvedValue({ success: true });
    const getAgent = jest
      .spyOn(provider as any, 'getAgent')
      .mockResolvedValue({ session: { did, handle: 'brand.bsky.social' }, com: { atproto: { repo: { deleteRecord } } } });
    const channel = {} as any;
    await provider.deletePublishedPost('brand', 'jwt', `at://${did}/app.bsky.feed.post/3kreply`, channel);
    await provider.deletePublishedPost('brand', 'jwt', `at://${did}/app.bsky.feed.post/3kroot`, channel);
    expect(getAgent).toHaveBeenCalledTimes(1);
    expect(deleteRecord).toHaveBeenCalledTimes(2);
  });

  it('maps a login 429 to the limit', async () => {
    const provider = new BlueskyProvider();
    jest.spyOn(provider as any, 'getAgent').mockRejectedValue(Object.assign(new Error('rate'), { status: 429 }));
    await expect(
      provider.deletePublishedPost('brand', 'jwt', `at://${did}/app.bsky.feed.post/3kabc`, {} as any)
    ).rejects.toBeInstanceOf(PlatformLimit);
  });

  it.each([
    [429, PlatformLimit],
    [401, RefreshToken],
    [500, BadBody],
  ])('maps %s', async (status, type) => {
    const deleteRecord = jest.fn().mockRejectedValue(Object.assign(new Error('nope'), { status }));
    await expect(
      withAgent(deleteRecord).deletePublishedPost('brand', 'jwt', `at://${did}/app.bsky.feed.post/3kabc`, {} as any)
    ).rejects.toBeInstanceOf(type);
  });
});
