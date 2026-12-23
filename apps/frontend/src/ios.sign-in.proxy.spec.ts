jest.mock('@gitroom/helpers/utils/internal.fetch', () => ({
  internalFetch: jest.fn(),
}));
import { NextRequest } from 'next/server';
import { proxy } from './proxy';

const origin = 'https://app.test';
const state = 'login-ios-google-1234567890abcdef';
const callback = '/integrations/social/youtube?state=' + state;
const run = (path: string, cookie = '') =>
  proxy(new NextRequest(origin + path, { headers: { cookie } }));

describe.each(['', 'auth=existing-session'])(
  'iOS callbacks with cookie "%s"',
  (cookie) => {
    it.each(['/ios/sign-in', '/ios/activate'])(
      'keeps %s isolated from web onboarding',
      async (path) => {
        const result = await run(path, cookie);
        expect(result.headers.get('location')).toBeNull();
        expect(result.headers.get('cache-control')).toContain('no-store');
        expect(result.headers.get('referrer-policy')).toBe('no-referrer');
        expect(result.headers.get('x-frame-options')).toBe('DENY');
      }
    );

    it('uses a fixed destination for Google, with only state and code', async () => {
      const result = await run(
        callback +
          '&code=abc%2F12&returnUrl=/billing&provider=other&loggedAuth=x',
        cookie
      );
      expect(result.headers.get('location')).toBe(
        origin +
          '/ios/sign-in?provider=google&state=' +
          state +
          '&code=abc%2F12'
      );
      expect(result.headers.get('referrer-policy')).toBe('no-referrer');
    });

    it.each([
      '&error=access_denied',
      '&code=one&code=two',
      '&code=one&state=two',
    ])('never forwards ambiguous or cancelled callback %s', async (extra) => {
      const result = await run(callback + extra, cookie);
      expect(result.headers.get('location')).toBe(
        origin + '/ios/sign-in?provider=google&state=' + state
      );
    });
  }
);

it('leaves standard website Google callbacks on the website', async () => {
  const response = await run(
    '/integrations/social/youtube?state=login-1234567890abcdef&code=abc&scope=https%3A%2F%2Fwww.googleapis.com%2Fauth%2Fuserinfo.email'
  );
  expect(new URL(response.headers.get('location')!).pathname).toBe('/auth');
});
