jest.mock('@gitroom/helpers/utils/internal.fetch', () => ({
  internalFetch: jest.fn(),
}));

import { NextRequest } from 'next/server';
import { internalFetch } from '@gitroom/helpers/utils/internal.fetch';
import { proxy } from './proxy';

const origin = 'https://app.postdelegate.com';
const challenge = 'A'.repeat(43);
const state = 'B'.repeat(43);
const nativeReturn = `/android/sign-in?challenge=${challenge}&state=${state}`;

describe('Android browser sign-in routes', () => {
  const oldFrontendUrl = process.env.FRONTEND_URL;
  beforeAll(() => {
    process.env.FRONTEND_URL = origin;
  });
  afterAll(() => {
    if (oldFrontendUrl === undefined) {
      delete process.env.FRONTEND_URL;
    } else {
      process.env.FRONTEND_URL = oldFrontendUrl;
    }
  });
  beforeEach(() => jest.clearAllMocks());

  it.each(['/android/sign-in', '/android/callback'])(
    'leaves %s to its own route with or without a browser cookie',
    async (path) => {
      for (const headers of [{}, { cookie: 'auth=browser-session' }]) {
        const response = await proxy(
          new NextRequest(
            `${origin}${path}?org=ignore&pd_ui=v2&source=android-twa`,
            { headers }
          )
        );
        expect(response.headers.get('location')).toBeNull();
        expect(response.headers.get('set-cookie')).toBeNull();
      }
      expect(internalFetch).not.toHaveBeenCalled();
    }
  );

  it('clears stale browser auth and carries the validated Android request to login', async () => {
    const target = new URL('/auth/logout', origin);
    target.searchParams.set('returnUrl', nativeReturn);
    const response = await proxy(
      new NextRequest(target, {
        headers: { cookie: 'auth=stale-browser-session' },
      })
    );
    const login = new URL(response.headers.get('location')!);
    expect(login.origin).toBe(origin);
    expect(login.pathname).toBe('/auth/login');
    expect(login.searchParams.get('returnUrl')).toBe(nativeReturn);
    expect(response.cookies.get('auth')?.value).toBe('');
  });

  it.each([
    'https://outside.test/android/sign-in',
    `//app.postdelegate.com${nativeReturn}`,
    '/auth/login',
    `${nativeReturn}#code=ignore`,
    `${nativeReturn}&org=ignore`,
    `${nativeReturn}&challenge=${challenge}`,
    `/android/sign-in?challenge=short&state=${state}`,
  ])('never copies an unapproved logout return %s', async (returnUrl) => {
    const target = new URL('/auth/logout', origin);
    target.searchParams.set('returnUrl', returnUrl);
    const response = await proxy(new NextRequest(target));
    expect(response.headers.get('location')).toBe(`${origin}/auth/login`);
  });
});
