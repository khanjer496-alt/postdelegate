import '../../../../../test/dom';
import React from 'react';
import { fireEvent, cleanup, render } from '@testing-library/react';
import { iosSignIn } from './ios.sign-in';
import SignIn from '../../app/(ios)/ios/sign-in/page';
import Activate from '../../app/(ios)/ios/activate/page';

const challenge = 'C'.repeat(43);
const state = 'S'.repeat(43);
const code = 'A'.repeat(43);
const fetchMock = jest.fn();
const original = globalThis.fetch;
const json = (value: object) => new Response(JSON.stringify(value));
const user = { id: 'user-1', email: 'user@example.test' };
const launch = (provider: string) =>
  new URLSearchParams({ provider, challenge, state });
const nonce = (provider: string) =>
  'login-ios-' + provider + '-1234567890abcdef';
const callback = (provider: string) =>
  new URLSearchParams({
    provider,
    code: 'oauth-code',
    state: nonce(provider),
  });
function authorization(provider: string) {
  const apple = provider === 'apple';
  const url = new URL(
    apple
      ? 'https://appleid.apple.com/auth/authorize'
      : 'https://accounts.google.com/o/oauth2/v2/auth'
  );
  url.searchParams.set('state', nonce(provider));
  url.searchParams.set(
    'redirect_uri',
    window.location.origin +
      (apple
        ? '/api/auth/oauth/apple/redirect'
        : '/integrations/social/youtube')
  );
  return url;
}

async function begin(provider: string) {
  const destination = authorization(provider).href;
  fetchMock.mockResolvedValueOnce(new Response(destination));
  expect(await iosSignIn(launch(provider))).toEqual({
    step: 'redirect',
    destination,
  });
  expect(fetchMock).toHaveBeenCalledWith(
    '/api/auth/oauth/' + provider.toUpperCase(),
    expect.objectContaining({
      headers: { 'x-postdelegate-client': 'ios-native' },
      redirect: 'error',
    })
  );
  window.history.replaceState(null, '', '/ios/sign-in?' + callback(provider));
}

beforeEach(() => {
  globalThis.fetch = fetchMock.mockReset();
  window.sessionStorage.clear();
  window.localStorage.setItem('returnUrl', '/billing');
});

afterEach(() => {
  cleanup();
  globalThis.fetch = original;
  expect(window.localStorage.getItem('returnUrl')).toBe('/billing');
});

describe.each(['google', 'apple'])('%s sign-in', (provider) => {
  it('checks the account before approval and returns only the one-time code and state', async () => {
    await begin(provider);
    fetchMock
      .mockResolvedValueOnce(json({ login: true }))
      .mockResolvedValueOnce(json(user));
    const view = render(React.createElement(SignIn));
    await view.findByText(user.email);
    expect(window.location.search).toBe('');
    expect(window.sessionStorage.length).toBe(0);
    expect(fetchMock.mock.calls.map((call) => call[0])).toEqual([
      '/api/auth/oauth/' + provider.toUpperCase(),
      '/api/auth/oauth/' + provider.toUpperCase() + '/exists',
      '/api/user/self',
    ]);
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({
      code: 'oauth-code',
      state: nonce(provider),
    });
    fetchMock.mockResolvedValueOnce(
      json({ code, auth: 'never-forward', redirect: 'https://outside.test' })
    );
    // jsdom does not implement external navigation. Inspect the fallback link
    // rendered from exactly the same URL as the system-browser redirect.
    const log = console.error;
    const errors = jest
      .spyOn(console, 'error')
      .mockImplementation((...args) => {
        if (!String(args[0]).includes('Not implemented: navigation'))
          log(...args);
      });
    try {
      fireEvent.click(view.getByRole('button', { name: 'Approve sign-in' }));
      const link = await view.findByRole('link', { name: 'Open PostDelegate' });
      expect(link.getAttribute('href')).toBe(
        'com.postdelegate.app://auth/callback?code=' + code + '&state=' + state
      );
    } finally {
      errors.mockRestore();
    }
    expect(fetchMock.mock.calls[3][0]).toBe('/api/auth/ios/authorize');
    expect(JSON.parse(fetchMock.mock.calls[3][1].body)).toEqual({
      challenge,
      state,
      accountId: user.id,
    });
    expect(view.container.innerHTML).not.toMatch(
      /billing|checkout|never-forward|outside\.test/
    );
  });

  it('registers only on explicit submission and still asks for sign-in approval', async () => {
    await begin(provider);
    fetchMock.mockResolvedValueOnce(json({ token: 'provider-secret' }));
    const view = render(React.createElement(SignIn));
    const field = await view.findByRole('textbox');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(window.sessionStorage.length).toBe(0);
    expect(view.container.innerHTML).not.toMatch(
      /provider-secret|billing|checkout|pricing/
    );
    expect(window.location.href).not.toContain('provider-secret');
    fireEvent.change(field, { target: { value: ' Test workspace ' } });
    fetchMock
      .mockResolvedValueOnce(json({ register: true }))
      .mockResolvedValueOnce(json(user));
    fireEvent.click(view.getByRole('button', { name: 'Create account' }));
    await view.findByText(user.email);
    expect(fetchMock.mock.calls[2][0]).toBe('/api/auth/register');
    expect(JSON.parse(fetchMock.mock.calls[2][1].body)).toEqual({
      provider: provider.toUpperCase(),
      providerToken: 'provider-secret',
      company: 'Test workspace',
    });
    fireEvent.click(view.getByRole('button', { name: 'Cancel' }));
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(view.container.textContent).toContain('cancelled');
  });

  it('rejects stale, replayed and cross-tab callbacks before exchanging any code', async () => {
    await expect(iosSignIn(callback(provider))).rejects.toThrow();
    await begin(provider);
    const wrong = callback(provider);
    wrong.set('state', nonce(provider).replace('abcdef', 'fedcba'));
    await expect(iosSignIn(wrong)).rejects.toThrow();
    const clock = jest
      .spyOn(Date, 'now')
      .mockReturnValue(Date.now() + 11 * 60 * 1000);
    try {
      await expect(iosSignIn(callback(provider))).rejects.toThrow();
    } finally {
      clock.mockRestore();
    }
    await expect(iosSignIn(callback(provider))).rejects.toThrow();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('refuses a foreign provider or redirect and duplicate parameters', async () => {
    for (const change of [
      (url: URL) => {
        url.hostname = 'outside.test';
      },
      (url: URL) =>
        url.searchParams.set('redirect_uri', 'https://outside.test'),
      (url: URL) => url.searchParams.append('state', nonce(provider)),
      (url: URL) =>
        url.searchParams.append('redirect_uri', 'https://outside.test'),
    ]) {
      const url = authorization(provider);
      change(url);
      fetchMock.mockResolvedValueOnce(new Response(url.href));
      await expect(iosSignIn(launch(provider))).rejects.toThrow();
      expect(window.sessionStorage.length).toBe(0);
    }
  });
});

it('rejects malformed launches before contacting any provider', async () => {
  const extra = launch('google');
  extra.append('returnUrl', '/billing');
  for (const params of [
    extra,
    launch('github'),
    new URLSearchParams({ provider: 'google', state, challenge: 'short' }),
  ]) {
    await expect(iosSignIn(params)).rejects.toThrow();
  }
  expect(fetchMock).not.toHaveBeenCalled();
});

it.each([{ can: true }, { can: false, reason: 'activated' }])(
  'confirms an emailed token without a web login or checkout (%j)',
  async (body) => {
    window.history.replaceState(null, '', '/ios/activate#code=email-token');
    const view = render(React.createElement(Activate));
    expect(window.location.hash).toBe('');
    expect(fetchMock).not.toHaveBeenCalled();
    fetchMock.mockResolvedValueOnce(json(body));
    fireEvent.click(view.getByRole('button', { name: 'Confirm email' }));
    await view.findByText('Email confirmed');
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/auth/activate',
      expect.objectContaining({
        method: 'POST',
        credentials: 'omit',
        redirect: 'error',
        body: JSON.stringify({ code: 'email-token' }),
        headers: expect.objectContaining({
          'x-postdelegate-client': 'ios-native',
        }),
      })
    );
    expect(view.container.innerHTML).not.toMatch(
      /billing|checkout|pricing|email-token/
    );
  }
);
