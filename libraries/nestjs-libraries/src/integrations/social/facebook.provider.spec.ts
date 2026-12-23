import 'reflect-metadata';
import { FacebookProvider } from '@gitroom/nestjs-libraries/integrations/social/facebook.provider';

const YEAR = 365 * 24 * 60 * 60;

afterEach(() => jest.restoreAllMocks());

describe('FacebookProvider connects a Page', () => {
  // connecting talks to Graph through the global fetch, nothing is sent
  const connect = () => {
    const instance = new FacebookProvider();
    jest.spyOn(globalThis, 'fetch').mockImplementation(async (url: any) => {
      const { pathname } = new URL(String(url));
      const body = pathname.endsWith('/oauth/access_token')
        ? { access_token: 'long-lived' }
        : pathname.endsWith('/me/permissions')
        ? {
            data: instance.scopes.map((permission) => ({
              permission,
              status: 'granted',
            })),
          }
        : { id: 'user-1', name: 'Page owner' };
      return { json: async () => body } as any;
    });
    return instance.authenticate({ code: 'code', codeVerifier: 'verifier' });
  };

  // a stored date that passes stops the daily stats and asks for a reconnect
  it('gives it no end date to run into, Page access has none', async () => {
    const { expiresIn } = await connect();
    expect(expiresIn).toBeGreaterThan(50 * YEAR);
  });
});

describe('FacebookProvider checks the media before a post is saved', () => {
  const photo = { path: 'https://media.example/photo.jpg' };
  const video = { path: 'https://media.example/video.mp4' };
  const check = (posts: { path: string }[][], settings: any = {}) =>
    new FacebookProvider().checkValidity(posts, settings);

  // publishing sends a leading video on its own, and any other one as a photo
  it.each([
    ['a video, then photos', [video, photo, photo]],
    ['photos, then a video', [photo, video]],
    ['two videos', [video, video]],
  ])('refuses what Facebook would not publish whole: %s', async (_, media) => {
    expect(await check([media])).toMatch(/photos or one video/);
  });

  it.each([
    ['text only', []],
    ['one video', [video]],
    ['several photos', [photo, photo, photo]],
  ])('accepts %s', async (_, media) => {
    expect(await check([media])).toBe(true);
  });

  it('accepts photos and videos in a story, each one is its own story', async () => {
    expect(await check([[photo, video]], { post_type: 'story' })).toBe(true);
    expect(await check([[]], { post_type: 'story' })).toMatch(/at least one/);
  });

  // a comment is sent with its first attachment only
  it('refuses a comment with more than one attachment', async () => {
    expect(await check([[photo], [photo, photo]])).toMatch(/comment can have only one attachment/);
    expect(await check([[photo], [photo], []])).toBe(true);
  });
});
