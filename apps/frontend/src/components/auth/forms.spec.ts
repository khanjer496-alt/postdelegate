import '../../../../../test/dom';
import React, { act } from 'react';
import { renderToString } from 'react-dom/server';
import { hydrateRoot } from 'react-dom/client';
import { fireEvent, render, cleanup } from '@testing-library/react';

jest.mock('@gitroom/helpers/utils/custom.fetch', () => ({
  useFetch: () => mockFetch,
}));
jest.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => (_key: string, text: string) => text,
}));
jest.mock('@gitroom/react/translation/translated-label', () => ({
  TranslatedLabel: ({ label }: any) => label,
}));
jest.mock('@gitroom/react/helpers/variable.context', () => ({
  useVariables: () => mockVariables,
}));
jest.mock('@hookform/resolvers/class-validator', () => ({
  classValidatorResolver: () => async (values: any) => ({ values, errors: {} }),
}));
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn() }),
  useParams: () => ({ code: 'example-code' }),
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
jest.mock('@gitroom/helpers/utils/use.fire.events', () => ({
  useFireEvents: () => jest.fn(),
}));
jest.mock('@gitroom/react/helpers/use.track', () => ({
  useTrack: () => jest.fn(),
}));
jest.mock('react-use-cookie', () => ({
  __esModule: true,
  default: () => [''],
}));
jest.mock(
  '@gitroom/frontend/components/launches/import/import.posts.modal',
  () => ({ errorMessage: async () => 'Try again' })
);
jest.mock(
  '@gitroom/frontend/components/auth/providers/google.provider',
  () => ({ GoogleProvider: () => null })
);
jest.mock('@gitroom/frontend/components/auth/providers/apple.provider', () => ({
  AppleProvider: () => null,
}));
jest.mock(
  '@gitroom/frontend/components/auth/providers/github.provider',
  () => ({ GithubProvider: () => null })
);
jest.mock('@gitroom/frontend/components/auth/providers/oauth.provider', () => ({
  OauthProvider: () => null,
}));
jest.mock(
  '@gitroom/frontend/components/auth/providers/farcaster.provider',
  () => ({ FarcasterProvider: () => React.createElement('button', { type: 'button', 'data-farcaster-login': '' }, 'Farcaster') })
);
jest.mock('@gitroom/frontend/components/layout/loading', () => ({
  LoadingComponent: () => null,
}));

import { Login } from './login';
import { RegisterAfter } from './register';
import { Forgot } from './forgot';
import { ForgotReturn } from './forgot-return';
import { Activate } from './activate';
import { AfterActivate } from './after.activate';
import ReturnUrlComponent, { readBillingChoice, useReturnUrl } from '@gitroom/frontend/app/(app)/auth/return.url.component';

const mockFetch = jest.fn();
const cases = [
  ['login', Login, {}, '/auth/login'],
  ['register', RegisterAfter, { token: '', provider: 'LOCAL' }, '/auth'],
  ['forgot', Forgot, {}, '/auth/forgot'],
  ['reset', ForgotReturn, { token: 'example-reset-token' }, '/auth/forgot'],
  ['activate', Activate, {}, '/auth/activate'],
] as const;

beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => {
  mockFetch.mockReset();
});

describe.each(cases)(
  '%s credentials before hydration',
  (_name, Component, props, action) => {
    it('renders a POST form with a fixed local action and a disabled submit button', () => {
      const container = document.createElement('div');
      container.innerHTML = renderToString(
        React.createElement(Component as any, props)
      );
      const form = container.querySelector('form')!;
      // Read browser properties: missing method defaults to GET (the reported leak).
      expect(form.method).toBe('post');
      expect(form.textContent).not.toContain('Continue With');
      if (_name === 'register') {
        expect(form.textContent).toContain('Workspace name');
        expect(form.querySelector('input[name="company"]')).toBeTruthy();
      }
      expect(form.getAttribute('action')).toBe(action);
      expect(
        container.querySelector<HTMLButtonElement>('button[type="submit"]')!
          .disabled
      ).toBe(true);
      expect(form.action).not.toContain('example-reset-token');
    });

    it('declares the purpose of each autofill field', () => {
      const container = document.createElement('div');
      container.innerHTML = renderToString(
        React.createElement(Component as any, props)
      );
      const purposes: Record<string, string> = {
        email: 'email',
        password: _name === 'login' ? 'current-password' : 'new-password',
        repeatPassword: 'new-password',
        company: 'organization',
      };
      for (const input of container.querySelectorAll<HTMLInputElement>(
        'input'
      )) {
        expect(input.autocomplete).toBe(purposes[input.name]);
      }
    });

    it('enables submission after hydration and prevents native URL navigation', async () => {
      const element = React.createElement(Component as any, props);
      const container = document.createElement('div');
      document.body.appendChild(container);
      container.innerHTML = renderToString(element);
      let root: ReturnType<typeof hydrateRoot>;
      await act(async () => {
        root = hydrateRoot(container, element);
      });
      const button = container.querySelector<HTMLButtonElement>(
        'button[type="submit"]'
      )!;
      expect(button.disabled).toBe(false);
      const password = container.querySelector('input[type="password"]');
      if (password) {
        const paste = new Event('paste', { bubbles: true, cancelable: true });
        password.dispatchEvent(paste);
        expect(paste.defaultPrevented).toBe(false);
      }
      mockFetch.mockResolvedValue({
        ok: false,
        status: 400,
        text: async () => 'Try again',
        json: async () => ({ message: 'Try again' }),
      });
      for (const input of container.querySelectorAll<HTMLInputElement>(
        'input'
      )) {
        fireEvent.change(input, {
          target: {
            value:
              input.type === 'email'
                ? 'example@example.test'
                : 'example-password',
          },
        });
      }
      const event = new Event('submit', { bubbles: true, cancelable: true });
      await act(async () => {
        container.querySelector('form')!.dispatchEvent(event);
      });
      expect(event.defaultPrevented).toBe(true);
      expect(mockFetch).toHaveBeenCalledWith(
        expect.stringMatching(/^\/auth\//),
        expect.objectContaining({ method: 'POST' })
      );
      expect(button.disabled).toBe(false);
      await act(async () => {
        root!.unmount();
      });
      container.remove();
    });
  }
);

const mockVariables: Record<string, any> = { isGeneral: true };
describe.each([['Login', Login, {}], ['Register', RegisterAfter, { token: '', provider: '' }]])('%s provider visibility', (_name, Component, props) => {
  afterEach(() => { delete mockVariables.farcasterLoginEnabled; delete mockVariables.neynarClientId; });
  it.each([undefined, false])('hides Farcaster with a client id and an absent/false auth flag (%s)', enabled => {
    mockVariables.neynarClientId = 'example-client-id';
    mockVariables.farcasterLoginEnabled = enabled;
    expect(renderToString(React.createElement(Component as any, props))).not.toContain('data-farcaster-login');
  });
  it('shows Farcaster only when enabled with its client id', () => {
    mockVariables.neynarClientId = 'example-client-id';
    mockVariables.farcasterLoginEnabled = true;
    expect(renderToString(React.createElement(Component as any, props))).toContain('data-farcaster-login');
  });
});

describe('registration recovery', () => {
  afterEach(() => {
    cleanup();
    jest.useRealTimers();
    window.localStorage.clear();
    window.history.replaceState({}, '', '/');
  });

  it.each([400, 429, 0])('announces a provider failure (%i) with the company still editable', async (status) => {
    if (!status) mockFetch.mockRejectedValueOnce(new Error('offline'));
    else mockFetch.mockResolvedValueOnce(new Response('internal details', { status }));
    const ui = render(React.createElement(RegisterAfter, { token: 'mock', provider: 'GOOGLE' }));
    const company = ui.getByLabelText('Workspace name') as HTMLInputElement;
    fireEvent.change(company, { target: { value: 'Wild Oak' } });
    fireEvent.click(ui.getByRole('button', { name: 'Create Account' }));
    const message = (await ui.findByRole('alert')).textContent;
    expect(message).toMatch(status === 429 ? /too many attempts/i : /try again/i);
    expect(message).not.toContain('internal details');
    expect(company.value).toBe('Wild Oak');
    expect(ui.queryByLabelText('Email')).toBeNull();
    expect((ui.getByRole('button', { name: 'Create Account' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('keeps the billing review through an OAuth callback and consumes it once', () => {
    const target = '/billing?intent=pay&plan=pro&period=yearly';
    window.history.replaceState({}, '', '/auth?returnUrl=' + encodeURIComponent(target));
    const ui = render(React.createElement(ReturnUrlComponent));
    ui.unmount();
    window.history.replaceState({}, '', '/auth?provider=GOOGLE&code=x');
    expect(readBillingChoice()?.path).toBe(target);
    let clear: () => string | null;
    function Callback() {
      clear = useReturnUrl().getAndClear;
      return null;
    }
    render(React.createElement(Callback));
    expect(clear!()).toBe(window.location.origin + target);
    expect(clear!()).toBeNull();
  });

  it('retries the same activation after a lost connection and keeps expired separate', async () => {
    mockFetch.mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(Response.json({ can: false, reason: 'expired' }));
    const ui = render(React.createElement(AfterActivate));
    expect((await ui.findByRole('alert')).textContent).toContain('connect');
    fireEvent.click(ui.getByRole('button', { name: 'Try again' }));
    expect(await ui.findByText(/link has expired/)).toBeTruthy();
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(mockFetch.mock.calls[0][1].body).toBe(mockFetch.mock.calls[1][1].body);
  });

  it('waits one minute before the next deliberate resend', async () => {
    jest.useFakeTimers();
    mockFetch.mockImplementation(async () => Response.json({ success: true }));
    const ui = render(React.createElement(Activate));
    fireEvent.change(ui.getByLabelText('Email'), { target: { value: 'example@example.test' } });
    const submit = () => fireEvent.click(ui.getByRole('button', { name: 'Resend Activation Email' }));
    await act(async () => { submit(); });
    expect(mockFetch).toHaveBeenCalledTimes(1);
    act(() => jest.advanceTimersByTime(60000));
    fireEvent.click(ui.getByRole('button', { name: 'Send Again' }));
    await act(async () => { submit(); });
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });
});
