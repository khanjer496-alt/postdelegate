jest.mock('@gitroom/helpers/utils/internal.fetch', () => ({
  internalFetch: jest.fn(),
}));

import { NextRequest } from 'next/server';
import { internalFetch } from '@gitroom/helpers/utils/internal.fetch';
import { proxy } from './proxy';

const run = async (url: string, cookie?: string) => {
  const request = new NextRequest(url, {
    headers: cookie ? { cookie } : {},
  });
  const response = await proxy(request);
  return response.headers.get('location');
};

describe('proxy (signed out)', () => {
  it.each(['/affiliates', '/admin/affiliates', '/settings?tab=affiliates'])(
    'redirects an Android app link away from %s', async (path) => {
      const url = new URL(path, 'https://app.test');
      url.searchParams.set('source', 'android-twa');
      const location = new URL((await run(url.href))!);
      expect(location.pathname).toBe('/settings');
      expect(location.searchParams.get('source')).toBe('android-twa');
      expect(location.searchParams.has('tab')).toBe(false);
    }
  );

  it('keeps the Affiliates Settings deep link for ordinary web sign-in', async () => {
    const location = new URL((await run('https://app.test/settings?tab=affiliates'))!);
    expect(location.pathname).toBe('/auth/login');
    expect(location.searchParams.get('returnUrl')).toBe('/settings?tab=affiliates');
  });
  it('sends an email link to the login page and back to it after', async () => {
    const location = new URL(
      (await run('https://app.test/settings?tab=team'))!
    );
    expect(location.pathname).toBe('/auth/login');
    expect(location.searchParams.get('returnUrl')).toBe('/settings?tab=team');
    expect(location.searchParams.get('provider')).toBeNull();
  });

  it('carries an Android App Link through sign-in without storing the marker in returnUrl', async () => {
    const location = new URL(
      (await run(
        'https://app.test/billing/lifetime?source=android-twa&campaign=summer'
      ))!
    );
    expect(location.pathname).toBe('/auth/login');
    expect(location.searchParams.get('source')).toBe('android-twa');
    expect(location.searchParams.get('returnUrl')).toBe(
      '/billing/lifetime?campaign=summer'
    );
  });

  it('carries the Android app referrer across a redirect', async () => {
    const response = await proxy(
      new NextRequest('https://app.test/billing', {
        headers: { referer: 'android-app://com.postdelegate.app' },
      })
    );
    const location = new URL(response.headers.get('location')!);
    expect(location.searchParams.get('source')).toBe('android-twa');
    expect(location.searchParams.get('returnUrl')).toBe('/billing');
  });

  it('keeps the provider on a sign-in callback with a code', async () => {
    const location = new URL(
      (await run('https://app.test/settings?code=abc&state=xyz'))!
    );
    expect(location.pathname).toBe('/auth');
    expect(location.searchParams.get('code')).toBe('abc');
    expect(location.searchParams.get('provider')).toBe(
      process.env.POSTIZ_GENERIC_OAUTH ? 'GENERIC' : 'GITHUB'
    );
  });

  it('keeps sending a workspace invite to the sign up page', async () => {
    const location = new URL((await run('https://app.test/?org=invite'))!);
    expect(location.pathname).toBe('/auth');
    expect(location.searchParams.get('org')).toBe('invite');
  });

  it('keeps the bare root on the sign up page', async () => {
    const location = new URL((await run('https://app.test/'))!);
    expect(location.pathname).toBe('/auth');
  });

  it('does not come back to a cancelled provider sign-in', async () => {
    const location = new URL(
      (await run(
        'https://app.test/integrations/social/youtube?state=login&error=access_denied'
      ))!
    );
    expect(location.pathname).toBe('/auth/login');
    expect(location.searchParams.get('returnUrl')).toBeNull();
  });

  it('spends the invite cookie after joining a workspace', async () => {
    (internalFetch as jest.Mock).mockResolvedValue(
      new Response(JSON.stringify({ id: null, error: 'wrong_email' }))
    );
    const response = await proxy(
      new NextRequest('https://app.test/?org=invite', {
        headers: { cookie: 'auth=token; org=invite' },
      })
    );
    const cookies = response.headers.get('set-cookie') || '';
    expect(cookies).toMatch(/org=;/);
    expect(cookies).toContain('invite_error=wrong_email');
  });
});

describe('proxy (a session cookie is already present)', () => {
  const withCookie = (url: string) => run(url, 'auth=stale-or-other-account');

  it.each([
    ['activation', 'https://app.test/auth/activate/one-time-code'],
    ['activation with a trailing slash', 'https://app.test/auth/activate/one-time-code/'],
    ['password reset', 'https://app.test/auth/forgot/one-time-token'],
  ])('lets the emailed %s link open instead of redirecting to the app', async (_name, url) => {
    expect(await withCookie(url)).toBeNull();
  });

  it.each([
    'https://app.test/auth/login',
    'https://app.test/auth',
    'https://app.test/auth/activate',
    'https://app.test/auth/forgot',
    'https://app.test/auth/activate/code/extra',
  ])('still sends a signed-in visitor away from %s', async (url) => {
    const location = new URL((await withCookie(url))!);
    expect(location.pathname).toBe('/');
  });

  it('carries an Android launch to the signed-in dashboard', async () => {
    const location = new URL(
      (await withCookie('https://app.test/?source=android-twa'))!
    );
    expect(location.searchParams.get('source')).toBe('android-twa');
  });

  it('is unchanged for the same link without a cookie', async () => {
    expect(await run('https://app.test/auth/activate/one-time-code')).toBeNull();
  });
});

describe('proxy (/.well-known/ documents nothing serves)', () => {
  it.each([
    ['signed out', undefined],
    ['signed in', 'auth=token'],
  ])('answers 404 as JSON instead of a redirect, %s', async (_name, cookie) => {
    for (const path of [
      '/.well-known/oauth-authorization-server',
      '/.well-known/openid-configuration',
      '/.well-known/ai-catalog.json',
      '/.well-known/nonexistent?code=google&org=invite',
    ]) {
      const response = await proxy(
        new NextRequest(new URL(path, 'https://app.test'), {
          headers: cookie ? { cookie } : {},
        })
      );
      expect(response.status).toBe(404);
      expect(response.headers.get('location')).toBeNull();
      expect(response.headers.get('content-type')).toContain('application/json');
      expect(await response.json()).toEqual({
        message: 'Not Found',
        statusCode: 404,
      });
    }
  });

  it('keeps the login redirect for a page that only mentions the path', async () => {
    const location = new URL(
      (await run('https://app.test/launches?next=/.well-known/mcp.json'))!
    );
    expect(location.pathname).toBe('/auth/login');
  });
});

describe('proxy (?pd_ui layout links)', () => {
  const previous = process.env.PD_UI_V2;
  afterEach(() => {
    if (previous === undefined) delete process.env.PD_UI_V2;
    else process.env.PD_UI_V2 = previous;
  });
  const signedIn = (url: string) =>
    proxy(new NextRequest(url, { headers: { cookie: 'auth=token' } }));

  // The cookie used to be set client-side after the server had rendered the
  // shell, so the switch showed one load late. It must be on the redirect,
  // before the page that reads it is requested.
  it.each(['v2', 'v1'])(
    'stores pd_ui=%s on a redirect that drops only the param',
    async (value) => {
      process.env.PD_UI_V2 = 'optin';
      const response = await signedIn(
        `https://app.test/launches?pd_ui=${value}&week=12`
      );
      const location = new URL(response.headers.get('location')!);
      expect(location.pathname).toBe('/launches');
      expect(location.searchParams.get('pd_ui')).toBeNull();
      expect(location.searchParams.get('week')).toBe('12');
      const cookie = response.headers.get('set-cookie') || '';
      expect(cookie).toContain(`pd_ui=${value}`);
      expect(cookie).toMatch(/Path=\//i);
      expect(cookie).toMatch(/Max-Age=31536000/i);
      // the in-app switch rewrites it through document.cookie
      expect(cookie).not.toMatch(/HttpOnly/i);
      expect(cookie).not.toMatch(/Domain=/i);
    }
  );

  it('keeps the layout link through the root redirect', async () => {
    process.env.PD_UI_V2 = 'on';
    const response = await signedIn('https://app.test/?pd_ui=v1');
    expect(new URL(response.headers.get('location')!).pathname).toBe('/');
    expect(response.headers.get('set-cookie') || '').toContain('pd_ui=v1');
  });

  it.each([
    ['the flag is off', 'off', 'https://app.test/launches?pd_ui=v2'],
    ['the value is unknown', 'optin', 'https://app.test/launches?pd_ui=v3'],
  ])('does nothing when %s', async (_name, mode, url) => {
    process.env.PD_UI_V2 = mode;
    const response = await signedIn(url);
    expect(response.headers.get('location')).toBeNull();
    expect(response.headers.get('set-cookie') || '').not.toContain('pd_ui=');
  });
});

describe('marketing handoff', () => {
  it.each(['ar', 'de', 'es', 'fr', 'it', 'pt', 'en'])('sets %s on first render and saves it for callbacks', async (lang) => {
    for (const path of ['/auth', '/auth/login', '/auth/activate/token']) {
      const response = await proxy(new NextRequest(`https://app.test${path}?lang=${lang}`, {
        headers: { 'accept-language': 'ja', cookie: 'i18next=ru' },
      }));
      expect(response.headers.get('x-middleware-request-x-i18next-current-language')).toBe(lang);
      expect(response.cookies.get('i18next')?.value).toBe(lang);
    }
  });

  it('ignores unsupported choices and falls back to the saved preference or browser', async () => {
    for (const cookie of ['', 'i18next=ar']) {
      const response = await proxy(new NextRequest('https://app.test/auth?lang=unknown', {
        headers: { 'accept-language': 'de-DE', cookie },
      }));
      expect(response.headers.get('x-middleware-request-x-i18next-current-language')).toBe(cookie ? 'ar' : 'de');
    }
  });

  it.each(['/auth', '/auth/login'])('routes a signed-in visitor on %s only to a validated plan review', async (path) => {
    const target = '/billing?intent=pay&plan=pro&period=yearly';
    const url = 'https://app.test' + path + '?lang=ar&returnUrl=';
    expect(await run(url + encodeURIComponent(target), 'auth=session')).toBe('https://app.test' + target);
    const duplicate = url + encodeURIComponent(target) + '&returnUrl=' + encodeURIComponent(target);
    expect(new URL((await run(duplicate, 'auth=session'))!).pathname).toBe('/');
    for (const bad of ['https://example.org', '/billing?finishTrial=true', target + '&foo=bar']) {
      expect(new URL((await run(url + encodeURIComponent(bad), 'auth=session'))!).pathname).toBe('/');
    }
  });

  it('keeps only a validated plan when changing accounts after activation', async () => {
    const target = '/billing?intent=pay&plan=team&period=monthly';
    const url = 'https://app.test/auth/logout?returnUrl=';
    const destination = new URL((await run(url + encodeURIComponent(target), 'auth=session'))!);
    expect(destination.pathname).toBe('/auth/login');
    expect(destination.searchParams.get('returnUrl')).toBe(target);
    expect(await run(url + encodeURIComponent('https://example.org'), 'auth=session')).toBe('https://app.test/auth/login');
  });
});
