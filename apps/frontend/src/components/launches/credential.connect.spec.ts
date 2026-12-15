/** @jest-environment node */
import React from 'react';
// These form tests do not render canvas; the optional native canvas addon is
// deliberately excluded so the test also works with a pure-JS dependency install.
jest.mock('canvas', () => null);
const { JSDOM } = require('jsdom');
const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'https://app.postdelegate.test',
});
Object.defineProperties(globalThis, {
  window: { configurable: true, value: dom.window },
  document: { configurable: true, value: dom.window.document },
  navigator: { configurable: true, value: dom.window.navigator },
  sessionStorage: { configurable: true, value: dom.window.sessionStorage },
  HTMLElement: { configurable: true, value: dom.window.HTMLElement },
});
const {
  render,
  fireEvent,
  waitFor,
  cleanup,
} = require('@testing-library/react');
import { Buffer } from 'buffer';

const mockFetch = jest.fn();
let mockRole = 'ADMIN';
jest.mock('@gitroom/frontend/components/layout/user.context', () => ({
  useUser: () => ({ role: mockRole }),
}));
const mockModal = {
  closeAll: jest.fn(),
  closeCurrent: jest.fn(),
  openModal: jest.fn(),
};
const mockToast = { show: jest.fn() };
const mockRouter = { push: jest.fn() };
const fixture = 'EXAMPLE-credential-DO-NOT-USE';
const mockVariables = {
  extensionId: 'EXAMPLE-extension',
  backendUrl: '',
  isGeneral: false,
  dub: true,
};
jest.mock('@gitroom/frontend/components/layout/new-modal', () => ({
  useModals: () => mockModal,
}));
jest.mock('@gitroom/helpers/utils/custom.fetch', () => ({
  useFetch: () => mockFetch,
}));
jest.mock('@gitroom/react/form/input', () => ({
  Input: (props: any) => {
    const { register } = require('react-hook-form').useFormContext();
    return require('react').createElement('input', {
      'aria-label': props.label,
      type: props.type,
      ...register(props.name),
    });
  },
}));
jest.mock('@gitroom/react/form/button', () => ({
  Button: ({ children, secondary, ...props }: any) =>
    require('react').createElement('button', props, children),
}));
jest.mock('@hookform/resolvers/class-validator', () => ({
  classValidatorResolver: () => () => ({ values: {}, errors: {} }),
}));
jest.mock('@gitroom/nestjs-libraries/dtos/integrations/api.key.dto', () => ({
  ApiKeyDto: class {},
}));
jest.mock('next/navigation', () => ({
  useRouter: () => mockRouter,
  usePathname: () => '/integrations/social/moltbook',
}));
jest.mock(
  '@gitroom/frontend/components/launches/helpers/top.title.component',
  () => ({ TopTitle: () => null })
);
jest.mock('@gitroom/react/helpers/variable.context', () => ({
  useVariables: () => mockVariables,
}));
jest.mock('@gitroom/react/toaster/toaster', () => ({
  useToaster: () => mockToast,
}));
jest.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => (_key: string, text: string) => text,
}));
jest.mock('@gitroom/frontend/components/launches/web3/web3.list', () => ({
  web3List: [{ identifier: 'moltbook', component: () => null }],
}));
jest.mock('@gitroom/frontend/components/layout/redirect', () => ({
  Redirect: () => null,
}));
jest.mock(
  '@gitroom/frontend/components/new-launch/providers/continue-provider/list',
  () => ({ continueProviderList: {} })
);
jest.mock(
  '@gitroom/frontend/components/launches/helpers/use.integration',
  () => ({ IntegrationContext: require('react').createContext({}) })
);
jest.mock('@gitroom/frontend/components/layout/set.timezone', () => ({
  newDayjs: () => ({ utcOffset: () => 0 }),
}));
jest.mock('@gitroom/frontend/app/(app)/auth/return.url.component', () => ({
  sameOriginUrl: () => null,
}));
jest.mock(
  '@gitroom/frontend/components/launches/import/import.posts.modal',
  () => ({ errorMessage: async (response: any, fallback: string) => { const body = await response.json().catch(() => ({})); return typeof body.message === 'string' && body.message ? body.message : fallback; } })
);

import {
  CustomVariables,
  AddProviderComponent,
  AddProviderButton,
  isAvailableProviderList,
} from './add.provider.component';
import { ContinueIntegration } from './continue.integration';
import { FeatureFlagsProvider } from '../features/feature.flags.client';

const custom = [
  'nostr',
  'bluesky',
  'lemmy',
  'listmonk',
  'wordpress',
  'devto',
  'hashnode',
  'medium',
  'x-own-key',
];
const variables = [
  {
    key: 'credential',
    label: 'Credential',
    type: 'password' as const,
    validation: '/.+/',
  },
];
const originalLocation = window.location;
const initialNodeEnv = process.env.NODE_ENV;
const navigate = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
  mockRole = 'ADMIN';
  sessionStorage.clear();
  window.history.replaceState({ routerState: 'preserve' }, '', '/');
  mockFetch.mockResolvedValue({
    status: 200,
    ok: true,
    json: async () => ({ url: 'review-state' }),
  });
});
afterEach(() => {
  cleanup();
  process.env.NODE_ENV = initialNodeEnv;
});

describe('available channel picker', () => {
  const social = [
    { identifier: 'gmb', name: 'Google My Business' },
    { identifier: 'linkedin-page', name: 'LinkedIn Page' },
    { identifier: 'example_team', name: 'North Star' },
    { identifier: 'devto', name: 'Dev.to', customFields: [{ ...variables[0], type: 'password' as const }] },
    { identifier: 'instance', name: 'Instance', isExternal: true },
    { identifier: 'wallet', name: 'Wallet', isWeb3: true },
    { identifier: 'extension', name: 'Extension', isChromeExtension: true },
  ];

  it.each([
    ['ADMIN', true, false, true],
    ['SUPERADMIN', true, false, true],
    ['ADMIN', false, false, false],
    ['USER', true, false, false],
    ['ADMIN', true, true, false],
  ] as const)('gates inbox-only connections by role %s, inbox %s and invite %s', (role, messages, invite, visible) => {
    mockRole = role;
    const view = render(React.createElement(
      FeatureFlagsProvider, {
        flags: { messages },
        children: React.createElement(AddProviderComponent, {
          invite,
          social: [...social, { name: 'Example inbox', identifier: 'inbox', messagingOnly: true }],
        }),
      }
    ));
    expect(!!view.queryByRole('button', { name: /Example inbox/ })).toBe(visible);
    expect(view.getByRole('button', { name: 'Google My Business' })).toBeTruthy();
  });

  it('filters onboarding by name or identifier, clears empty results and preserves the connection handoff', () => {
    const view = render(
      React.createElement(AddProviderComponent, {
        social: [...social],
        invite: false,
        onboarding: true,
      })
    );
    const input = view.getByRole('searchbox', { name: 'Search Channel' });
    const search = (value: string) => fireEvent.change(input, { target: { value } });
    search('  GOOGLE  business ');
    expect(view.getByRole('button', { name: 'Google My Business' })).toBeTruthy();
    expect(view.queryByRole('button', { name: 'LinkedIn Page' })).toBeNull();
    search('example team');
    expect(view.getByRole('button', { name: 'North Star' })).toBeTruthy();
    search('absent');
    expect(view.getByRole('status').textContent).toMatch(/no results/i);
    fireEvent.click(view.getByRole('button', { name: 'Clear' }));
    expect(input.value).toBe('');
    expect(document.activeElement).toBe(input);
    expect(view.getAllByRole('button')).toHaveLength(social.length);
    search('Dev to');
    fireEvent.click(view.getByRole('button', { name: 'Dev.to' }));
    const form = mockModal.openModal.mock.calls[0][0].children.props.children;
    expect(form.props).toMatchObject({ identifier: 'devto', onboarding: true });
  });

  it.each([
    ['Google Business Profile', 'Google My Business'],
    ['GMB profiles', 'Google My Business'],
    ['Facebook Pages', 'Facebook Page'],
    ['LinkedIn Pages', 'LinkedIn Page'],
    ['LinkedIn (personal)', 'LinkedIn'],
    ['LinkedIn personal profiles', 'LinkedIn'],
    ['North Star (Personal)', 'North Star'],
    ['profile', 'Team Profile'],
  ])('finds %s using the catalog name or identifier', (query, expected) => {
    const view = render(
      React.createElement(AddProviderComponent, {
        social: [
          ...social,
          { identifier: 'facebook', name: 'Facebook Page' },
          { identifier: 'linkedin', name: 'LinkedIn' },
          { identifier: 'team-profile', name: 'Team Profile' },
        ],
        invite: false,
        onboarding: true,
      })
    );
    fireEvent.change(view.getByRole('searchbox'), { target: { value: query } });
    expect(view.getByRole('button', { name: expected })).toBeTruthy();
    // The only other button is Clear.
    expect(view.getAllByRole('button')).toHaveLength(2);
  });

  it('does not offer a Page for a personal profile search matching only the identifier', () => {
    const view = render(
      React.createElement(AddProviderComponent, {
        social: [{ identifier: 'facebook', name: 'Facebook Page' }],
        invite: false,
      })
    );
    fireEvent.change(view.getByRole('searchbox'), {
      target: { value: 'Facebook personal profile' },
    });
    expect(view.queryByRole('button', { name: 'Facebook Page' })).toBeNull();
    expect(view.getByRole('status')).toBeTruthy();
  });

  it('never exposes ineligible channels when searching or clearing an invite picker', () => {
    const view = render(
      React.createElement(AddProviderComponent, { social: [...social], invite: true })
    );
    const input = view.getByRole('searchbox');
    expect(view.getAllByRole('button')).toHaveLength(3);
    for (const item of social.slice(3)) {
      fireEvent.change(input, { target: { value: item.name } });
      expect(view.queryByRole('button', { name: item.name })).toBeNull();
      expect(view.getByRole('status')).toBeTruthy();
    }
    fireEvent.click(view.getByRole('button', { name: 'Clear' }));
    expect(view.getAllByRole('button')).toHaveLength(3);
  });

  it('allows empty lists and omitted optional fields, but rejects malformed connection details', () => {
    expect(isAvailableProviderList({ social: [] })).toBe(true);
    expect(isAvailableProviderList({ social })).toBe(true);
    expect(isAvailableProviderList({ social, article: [] })).toBe(true);
    expect(isAvailableProviderList({ social: [null] })).toBe(false);
    expect(isAvailableProviderList({ social: [{ ...social[0], customFields: [null] }] })).toBe(false);
    expect(isAvailableProviderList({ social: [{ ...social[0], isExternal: 'false' }] })).toBe(false);
    expect(isAvailableProviderList({ social, article: 'invalid' })).toBe(false);
  });

  it('opens just one picker if tapped twice during a pending request', async () => {
    mockFetch.mockResolvedValueOnce(Response.json({ social }));
    const view = render(React.createElement(AddProviderButton));
    const button = view.getByRole('button', { name: 'Add Channel' });
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(mockModal.openModal).toHaveBeenCalledTimes(1));
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it.each(['offline', 'http', 'unreadable', 'invalid'])('recovers with a fresh click after an %s failure', async (failure) => {
    if (failure === 'offline') {
      mockFetch.mockRejectedValueOnce(new Error('network unavailable'));
    } else {
      mockFetch.mockResolvedValueOnce(
        failure === 'http' ? Response.json({ social }, { status: 503 })
          : failure === 'unreadable' ? new Response('bad body')
          : Response.json({ social: [{ name: 'Missing identifier' }] })
      );
    }
    mockFetch.mockResolvedValueOnce(Response.json({ social }));
    const view = render(React.createElement(AddProviderButton));
    const button = view.getByRole('button', { name: 'Add Channel' });
    expect(mockFetch).not.toHaveBeenCalled();
    fireEvent.click(button);
    await waitFor(() => expect(mockToast.show).toHaveBeenCalledWith(
      'An error occurred. Please try again.', 'warning'
    ));
    expect(mockModal.openModal).not.toHaveBeenCalled();
    fireEvent.click(button);
    await waitFor(() => expect(mockModal.openModal).toHaveBeenCalledTimes(1));
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(mockFetch).toHaveBeenLastCalledWith('/integrations/available');
    expect(mockModal.openModal.mock.calls[0][0].children.props.social).toEqual(social);
  });
});

it.each(custom)(
  '%s never puts its form credential in a navigation or request URL',
  async (identifier) => {
    const view = render(
      React.createElement(CustomVariables, {
        identifier,
        variables,
        gotoUrl: navigate,
        onboarding: true,
      })
    );
    fireEvent.change(view.getByLabelText('Credential'), {
      target: { value: fixture },
    });
    fireEvent.submit(view.container.querySelector('form')!);
    await waitFor(() => expect(navigate).toHaveBeenCalledTimes(1));
    const url = new URL(navigate.mock.calls[0][0], window.location.origin);
    expect(url.searchParams.has('code')).toBe(false);
    expect(url.searchParams.get('state')).toBe('review-state');
    expect(url.searchParams.get('onboarding')).toBe('true');
    expect(sessionStorage.getItem('extension-code:review-state')).toBe(
      Buffer.from(JSON.stringify({ credential: fixture })).toString('base64')
    );
    for (const address of [...navigate.mock.calls, ...mockFetch.mock.calls].map(
      (c) => c[0]
    )) {
      expect(address).not.toContain(fixture);
      expect(address).not.toContain(
        Buffer.from(JSON.stringify({ credential: fixture })).toString('base64')
      );
    }
  }
);

it('fails closed when custom-form sessionStorage is blocked', async () => {
  const blocked = jest
    .spyOn(window.Storage.prototype, 'setItem')
    .mockImplementation(() => {
      throw new Error('blocked');
    });
  try {
    const view = render(
      React.createElement(CustomVariables, {
        identifier: 'nostr',
        variables,
        gotoUrl: navigate,
      })
    );
    fireEvent.change(view.getByLabelText('Credential'), {
      target: { value: fixture },
    });
    fireEvent.submit(view.container.querySelector('form')!);
    await waitFor(() => expect(mockToast.show).toHaveBeenCalled());
    expect(navigate).not.toHaveBeenCalled();
    expect(mockModal.closeAll).not.toHaveBeenCalled();
  } finally {
    blocked.mockRestore();
  }
});

it('Moltbook stores its raw API key in the handoff, never the callback URL', async () => {
  const view = render(
    React.createElement(AddProviderComponent, {
      social: [
        {
          identifier: 'moltbook',
          name: 'Moltbook',
          isExternal: false,
          isWeb3: true,
        },
      ],
      article: [],
      invite: false,
    })
  );
  fireEvent.click(view.getByRole('button', { name: /moltbook/i }));
  await waitFor(() => expect(mockModal.openModal).toHaveBeenCalled());
  const child = mockModal.openModal.mock.calls[0][0].children.props.children;
  // Replace only the navigation surface; the real completion callback runs.
  const savedWindow = window;
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { location: { origin: originalLocation.origin, href: '' } },
  });
  try {
    child.props.onComplete(fixture, 'review-state');
    expect(sessionStorage.getItem('extension-code:review-state')).toBe(fixture);
    expect(window.location.href).not.toContain(fixture);
    expect(
      new URL(window.location.href, originalLocation.origin).searchParams.has(
        'code'
      )
    ).toBe(false);
  } finally {
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: savedWindow,
    });
  }
});

it('removes legacy callback codes from history before POST, preserving the body and router state', async () => {
  window.history.replaceState(
    { routerState: 'preserve' },
    '',
    '/integrations/social/wordpress?state=review-state&code=EXAMPLE-legacy-code&onboarding=true'
  );
  mockFetch.mockImplementation(async (_url: string, options: any) => {
    expect(window.location.search).not.toContain('code=');
    expect(window.history.state).toEqual({ routerState: 'preserve' });
    expect(JSON.parse(options.body).code).toBe('EXAMPLE-legacy-code');
    return { status: 401, ok: false, json: async () => ({}) };
  });
  render(
    React.createElement(ContinueIntegration, {
      provider: 'wordpress',
      logged: false,
      searchParams: {
        state: 'review-state',
        code: 'EXAMPLE-legacy-code',
        onboarding: 'true',
      },
    })
  );
  await waitFor(() => expect(mockFetch).toHaveBeenCalled());
  expect(window.location.search).toBe('?state=review-state&onboarding=true');
});

jest.mock('next/script', () => ({
  __esModule: true,
  default: () =>
    require('react').createElement('script', { 'data-tracker': 'script' }),
}));
jest.mock('@gitroom/helpers/consent/use.consent', () => ({
  useConsent: () => ({ analytics: true }),
}));
const mockPlausible = jest.fn(({ children }: any) => children);
jest.mock('next-plausible', () => ({
  __esModule: true,
  default: (props: any) => mockPlausible(props),
}));
jest.mock('@dub/analytics/react', () => ({
  Analytics: () =>
    require('react').createElement('span', { 'data-tracker': 'dub' }),
}));
import { DataFastScript, ConsentPlausible } from '../layout/analytics.scripts';
import { GoogleTagManagerComponent } from '../layout/gtm.component';
import { FacebookComponent } from '../layout/facebook.component';
import { DubAnalytics } from '../layout/dubAnalytics';

it('does not load marketing trackers on the callback even with analytics consent', () => {
  process.env.NODE_ENV = 'production';
  process.env.NEXT_PUBLIC_FACEBOOK_PIXEL = 'EXAMPLE-pixel';
  const view = render(
    React.createElement(
      React.Fragment,
      {},
      React.createElement(DataFastScript, {
        websiteId: 'EXAMPLE',
        domain: 'app.postdelegate.test',
      }),
      React.createElement(GoogleTagManagerComponent, { gtmId: 'EXAMPLE-gtm' }),
      React.createElement(FacebookComponent),
      React.createElement(DubAnalytics),
      React.createElement(ConsentPlausible, {
        domain: 'app.postdelegate.test',
        children: React.createElement('div', {}, 'App content'),
      })
    )
  );
  expect(view.container.querySelector('[data-tracker]')).toBe(null);
  expect(mockPlausible.mock.calls[0][0].enabled).toBe(false);
  expect(view.getByText('App content')).toBeTruthy();
  delete process.env.NEXT_PUBLIC_FACEBOOK_PIXEL;
});

afterAll(() => dom.window.close());

it('sends stored credentials only in the POST body and consumes the handoff after a response', async () => {
  const encoded = Buffer.from(JSON.stringify({ password: fixture })).toString(
    'base64'
  );
  sessionStorage.setItem('extension-code:review-state', encoded);
  window.history.replaceState(
    {},
    '',
    '/integrations/social/wordpress?state=review-state'
  );
  mockFetch.mockImplementation(async (url: string, options: any) => {
    expect(url).not.toContain(fixture);
    expect(url).not.toContain(encoded);
    expect(JSON.parse(options.body).code).toBe(encoded);
    return { status: 401, ok: false, json: async () => ({}) };
  });
  render(
    React.createElement(ContinueIntegration, {
      provider: 'wordpress',
      logged: false,
      searchParams: { state: 'review-state' },
    })
  );
  await waitFor(() => expect(mockFetch).toHaveBeenCalled());
  await waitFor(() =>
    expect(sessionStorage.getItem('extension-code:review-state')).toBe(null)
  );
  expect(window.location.href).not.toContain(encoded);
});

it('fails closed for extension cookies instead of using the old query fallback', async () => {
  const blocked = jest
    .spyOn(window.Storage.prototype, 'setItem')
    .mockImplementation(() => {
      throw new Error('blocked');
    });
  (globalThis as any).chrome = {
    runtime: {
      sendMessage: (_id: string, msg: any, callback: any) =>
        callback(
          msg.type === 'PING'
            ? { status: true }
            : { success: true, cookies: [{ value: fixture }] }
        ),
    },
  };
  try {
    const view = render(
      React.createElement(AddProviderComponent, {
        social: [
          {
            identifier: 'example-extension',
            name: 'Extension',
            isExternal: false,
            isWeb3: false,
            isChromeExtension: true,
          },
        ],
        article: [],
        invite: false,
      })
    );
    fireEvent.click(view.getByRole('button', { name: /extension/i }));
    mockModal.openModal.mock.calls[0][0].children.props.onConfirm();
    await waitFor(() => expect(mockToast.show).toHaveBeenCalled());
    expect(mockToast.show.mock.calls[0][0]).toMatch(/secure connection/);
    expect(window.location.href).not.toContain(fixture);
    expect(window.location.search).not.toContain('code=');
    expect(mockModal.closeAll).not.toHaveBeenCalled();
  } finally {
    blocked.mockRestore();
    delete (globalThis as any).chrome;
  }
});


it.each(['missing', 'failed'])('does not misdiagnose a %s custom-provider URL as blocked storage', async (kind) => {
  mockFetch.mockResolvedValue({ status: kind === 'failed' ? 500 : 200, ok: kind !== 'failed', json: async () => ({}) });
  const view = render(React.createElement(CustomVariables, { identifier: 'nostr', variables, gotoUrl: navigate }));
  fireEvent.change(view.getByLabelText('Credential'), { target: { value: fixture } });
  fireEvent.submit(view.container.querySelector('form')!);
  await waitFor(() => expect(mockFetch).toHaveBeenCalled());
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(mockToast.show.mock.calls.flat().join(' ')).not.toMatch(/session storage/i);
  expect(navigate).not.toHaveBeenCalled();
});

it.each(['initial', 'confirmed'])('clears the handoff when the %s connect request fails on the network', async (stage) => {
  sessionStorage.setItem('extension-code:review-state', fixture);
  mockFetch.mockImplementation(async () => {
    if (stage === 'confirmed' && mockFetch.mock.calls.length === 1) return { status: 200, ok: true, clone() { return this; }, json: async () => ({ needsConfirmation: true }) };
    throw new Error('offline');
  });
  const view = render(React.createElement(ContinueIntegration, { provider: 'wordpress', logged: false, searchParams: { state: 'review-state' } }));
  if (stage === 'confirmed') fireEvent.click(await view.findByRole('button', { name: 'Connect' }));
  await waitFor(() => expect(mockFetch.mock.calls.length).toBe(stage === 'confirmed' ? 2 : 1));
  await waitFor(() => expect(sessionStorage.getItem('extension-code:review-state')).toBe(null));
});

it.each(['cancel', 'abandon', 'confirm'])('consumes the handoff while a shared connection waits for %s', async (action) => {
  sessionStorage.setItem('extension-code:review-state', fixture);
  mockFetch.mockImplementation(async (_url, options) => {
    if (mockFetch.mock.calls.length === 1) return { status: 200, ok: true, clone() { return this; }, json: async () => ({ needsConfirmation: true }) };
    return { status: 401, ok: false, json: async () => ({}) };
  });
  const view = render(React.createElement(ContinueIntegration, { provider: 'wordpress', logged: false, searchParams: { state: 'review-state' } }));
  await view.findByRole('button', { name: 'Connect' });
  if (action === 'cancel') fireEvent.click(view.getByRole('button', { name: 'Cancel' }));
  if (action === 'confirm') { fireEvent.click(view.getByRole('button', { name: 'Connect' })); await waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(2)); expect(JSON.parse(mockFetch.mock.calls[1][1].body).code).toBe(fixture); }
  if (action === 'abandon') view.unmount();
  await waitFor(() => expect(sessionStorage.getItem('extension-code:review-state')).toBe(null));
});

it('shows the provider-start API error rather than a session-storage warning', async () => {
  mockFetch.mockResolvedValue({ status: 400, ok: false, json: async () => ({ message: 'This channel is not available in this workspace.' }) });
  const view = render(React.createElement(CustomVariables, { identifier: 'nostr', variables, gotoUrl: navigate }));
  fireEvent.change(view.getByLabelText('Credential'), { target: { value: fixture } });
  fireEvent.submit(view.container.querySelector('form')!);
  await waitFor(() => expect(mockToast.show).toHaveBeenCalled());
  expect(mockToast.show.mock.calls.flat().join(' ')).toContain('This channel is not available in this workspace.');
  expect(mockToast.show.mock.calls.flat().join(' ')).not.toMatch(/session storage/i);
  expect(navigate).not.toHaveBeenCalled();
  expect(sessionStorage.length).toBe(0);
});

it('captures the MeWe hash token for POST and removes it from current history first', async () => {
  window.history.replaceState({ router: 'keep' }, '', '/integrations/social/mewe?onboarding=true#loginRequestToken=EXAMPLE-mewe-token&state=hash-state&safe=keep');
  const snapshots: any[] = [];
  mockFetch.mockImplementation(async (_url, options) => {
    snapshots.push({ href: window.location.href, history: window.history.state, search: window.location.search, hash: window.location.hash, body: JSON.parse(options.body) });
    return { status: 401, ok: false, json: async () => ({}) };
  });
  render(React.createElement(ContinueIntegration, { provider: 'mewe', logged: false, searchParams: { onboarding: 'true' } }));
  await waitFor(() => expect(snapshots).toHaveLength(1));
  expect(snapshots[0].href).not.toContain('EXAMPLE-mewe-token');
  expect(snapshots[0].history).toEqual({ router: 'keep' });
  expect(snapshots[0].search).toBe('?onboarding=true');
  expect(snapshots[0].hash).toBe('#state=hash-state&safe=keep');
  expect(snapshots[0].body).toMatchObject({ code: 'EXAMPLE-mewe-token', state: 'hash-state' });
});

it('X (own app) shows its setup guide and saves the pasted keys without an OAuth start', async () => {
  const view = render(
    React.createElement(CustomVariables, {
      identifier: 'x-own-key',
      variables,
      gotoUrl: navigate,
    })
  );
  expect(view.getByTestId('own-app-redirect-uri').textContent).toBe(
    'https://app.postdelegate.test/integrations/social/x-own-key'
  );
  expect(view.getByText('Callback URL')).toBeTruthy();
  expect(view.getByTestId('own-app-settings').textContent).toContain(
    'Read and write'
  );
  const pricing = view.getByRole('link', { name: 'X API pricing' });
  expect(pricing.getAttribute('href')).toBe(
    'https://docs.x.com/x-api/getting-started/pricing'
  );
  fireEvent.change(view.getByLabelText('Credential'), {
    target: { value: fixture },
  });
  fireEvent.submit(view.container.querySelector('form')!);
  await waitFor(() => expect(navigate).toHaveBeenCalledTimes(1));
  expect(mockFetch).toHaveBeenCalledWith('/integrations/social/x-own-key');
  expect(
    mockFetch.mock.calls.some(([address]) => String(address).includes('own-app'))
  ).toBe(false);
});

it('Reddit (own app) still starts OAuth on its own app with the keys in the body', async () => {
  const assign = jest.fn();
  const savedWindow = window;
  const view = render(
    React.createElement(CustomVariables, {
      identifier: 'reddit-own-key',
      variables,
      gotoUrl: navigate,
    })
  );
  expect(view.getByText('Redirect uri')).toBeTruthy();
  expect(view.queryByTestId('own-app-pricing')).toBeNull();
  mockFetch.mockResolvedValue({
    status: 200,
    ok: true,
    json: async () => ({ url: 'https://www.reddit.com/api/v1/authorize?x=1' }),
  });
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      ...savedWindow,
      location: {
        origin: originalLocation.origin,
        set href(value: string) {
          assign(value);
        },
      },
    },
  });
  try {
    fireEvent.change(view.getByLabelText('Credential'), {
      target: { value: fixture },
    });
    fireEvent.submit(view.container.querySelector('form')!);
    await waitFor(() => expect(assign).toHaveBeenCalledTimes(1));
  } finally {
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: savedWindow,
    });
  }
  expect(mockFetch).toHaveBeenCalledWith(
    '/integrations/social/reddit-own-key/own-app',
    { method: 'POST', body: JSON.stringify({ credential: fixture }) }
  );
  expect(navigate).not.toHaveBeenCalled();
});
