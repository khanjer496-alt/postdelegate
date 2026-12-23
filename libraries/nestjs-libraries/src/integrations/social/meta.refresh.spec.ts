import 'reflect-metadata';
import { InstagramStandaloneProvider } from '@gitroom/nestjs-libraries/integrations/social/instagram.standalone.provider';
import { ThreadsProvider } from '@gitroom/nestjs-libraries/integrations/social/threads.provider';
import { RefreshTransient } from '@gitroom/nestjs-libraries/integrations/social.abstract';

// Meta answers through the global fetch, nothing is sent
const meta = (answer: (url: string) => { status?: number; body: any }) =>
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (url: any) => {
    const { status = 200, body } = answer(String(url));
    return new Response(
      typeof body === 'string' ? body : JSON.stringify(body),
      { status }
    );
  });

beforeEach(() => {
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

describe.each([
  ['Instagram', () => new InstagramStandaloneProvider()],
  ['Threads', () => new ThreadsProvider()],
])('%s renews its access', (_, provider) => {
  it('takes the new access Meta gives', async () => {
    meta(() => ({ body: { access_token: 'new' } }));
    expect(await provider().refreshToken('old')).toMatchObject({
      accessToken: 'new',
      refreshToken: 'new',
    });
  });

  // the channel stays connected and the renewal runs again a day later
  it.each([
    ['an outage', { status: 500, body: { error: { code: 2 } } }],
    ['a page', { status: 502, body: '<html>Bad Gateway</html>' }],
    ['a rate limit', { status: 403, body: { error: { code: 4 } } }],
  ])('tries again later when Meta answers with %s', async (_, answer) => {
    meta(() => answer);
    await expect(provider().refreshToken('old')).rejects.toBeInstanceOf(
      RefreshTransient
    );
  });

  it('tries again later when Meta cannot be reached', async () => {
    jest
      .spyOn(globalThis, 'fetch')
      .mockRejectedValue(new TypeError('fetch failed'));
    await expect(provider().refreshToken('old')).rejects.toBeInstanceOf(
      RefreshTransient
    );
  });

  it('asks for a reconnect when Meta says the access has ended', async () => {
    meta(() => ({
      status: 400,
      body: {
        error: { message: 'Error validating access token', code: 190 },
      },
    }));
    await expect(provider().refreshToken('old')).rejects.not.toBeInstanceOf(
      RefreshTransient
    );
  });

  // the profile is not stored on a renewal, it must not cost the new access
  it('keeps the new access when the profile cannot be read', async () => {
    meta((url) =>
      url.includes('/refresh_access_token')
        ? { body: { access_token: 'new' } }
        : { status: 502, body: '<html>Bad Gateway</html>' }
    );
    expect(await provider().refreshToken('old')).toMatchObject({
      accessToken: 'new',
    });
  });
});
