import '../../../../../test/dom';
import React, { act } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { FeatureFlagsProvider } from '../features/feature.flags.client';
import { Onboarding } from './onboarding';
import { OnboardingModal } from './onboarding.modal';
import { OnboardingCardV2 } from '../features/onboarding/onboarding.card.v2';

const mockOpen = jest.fn();
const mockClose = jest.fn();
const mockReplace = jest.fn();
const mockCreate = jest.fn();
const mockFetch = jest.fn();
const mockAdd = jest.fn();
const mockResume = jest.fn();
const mockReconnect = jest.fn();
const mockChannels: any[] = [];
let mockParams = new URLSearchParams();

jest.mock('next/navigation', () => ({
  useRouter: () => ({ replace: mockReplace }),
  useSearchParams: () => mockParams,
}));
jest.mock('../layout/new-modal', () => ({
  useModals: () => ({ openModal: mockOpen, closeById: mockClose }),
}));
jest.mock('../layout/user.context', () => ({
  useUser: () => ({ role: 'ADMIN', tier: { team_members: true } }),
}));
jest.mock('../launches/helpers/use.integration.list', () => ({
  useIntegrationList: () => ({ data: mockChannels }),
}));
jest.mock('../launches/calendar.context', () => ({
  useCalendar: () => ({ integrations: mockChannels, posts: [] }),
}));
jest.mock('../launches/new.post', () => ({
  useCreatePost: (_source: unknown, firstPost: boolean) => () =>
    mockCreate(firstPost),
}));
jest.mock('../launches/add.provider.component', () => ({
  useAddProvider: () => mockAdd,
  AddProviderComponent: () => 'Provider list',
  isAvailableProviderList: (data: any) => Array.isArray(data?.social),
}));
jest.mock('../public-api/public.component', () => ({
  ConnectAiSection: () => null,
  CopyButton: () => null,
}));
jest.mock('@gitroom/helpers/utils/custom.fetch', () => ({
  useFetch: () => mockFetch,
}));
jest.mock('@gitroom/react/helpers/safe.image', () => () => null);
jest.mock('@gitroom/react/helpers/variable.context', () => ({
  useVariables: () => ({ backendUrl: '' }),
}));
jest.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => (_key: string, fallback: string) => fallback,
}));

const config = () => ({ provider: () => new Map(), shouldRetryOnError: false });
const ready = {
  state: 'ready',
  name: 'Test café',
  id: 'c1',
  identifier: 'example',
};
const providerList = { ok: true, json: async () => ({ social: [] }) };
const welcome = () =>
  render(
    React.createElement(
      SWRConfig,
      { value: config() },
      React.createElement(OnboardingModal, {
        onClose: mockClose,
        onWritePost: mockCreate,
        onFinishSetup: mockResume,
      })
    )
  );
const calendar = (channel: boolean, scheduled = false, dismissed = false) => {
  mockFetch.mockResolvedValue({
    ok: true,
    json: async () => ({ dismissed, steps: { channel, scheduled } }),
  });
  return render(
    React.createElement(
      SWRConfig,
      { value: config() },
      React.createElement(OnboardingCardV2, {
        continueIntegration: () => mockResume,
        refreshChannel: () => mockReconnect,
      })
    )
  );
};

beforeEach(() => {
  jest.clearAllMocks();
  mockChannels.length = 0;
  mockParams = new URLSearchParams('onboarding=true');
  mockFetch.mockResolvedValue(providerList);
});
afterEach(cleanup);

it('offers the first post immediately on return without loading another picker', () => {
  mockChannels.push(ready);
  welcome();
  expect(screen.getByText(ready.name)).toBeTruthy();
  expect(mockFetch).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Create your first post'));
  expect(mockCreate).toHaveBeenCalledTimes(1);
});

it('keeps additional channels and optional agent setup available', async () => {
  mockChannels.push(ready);
  welcome();
  fireEvent.click(screen.getByText('Add Channel'));
  expect(await screen.findByText('Provider list')).toBeTruthy();
  fireEvent.click(screen.getByText('Connect your AI'));
  expect(screen.getByText('Connect Your AI Agent')).toBeTruthy();
  fireEvent.click(screen.getByText('Back'));
  expect(screen.getByText('Create your first post')).toBeTruthy();
});

it.each(['off', 'removed', 'incomplete', 'reconnect'])(
  'does not claim %s channels are ready',
  async (state) => {
    mockChannels.push({ ...ready, state });
    welcome();
    expect(screen.queryByText('Create your first post')).toBeNull();
    expect(screen.queryByText('Connected Channels')).toBeNull();
    expect(await screen.findByText('Provider list')).toBeTruthy();
    if (state === 'incomplete') {
      fireEvent.click(screen.getByText(/Finish setup/));
      expect(mockResume).toHaveBeenCalledWith('example', 'c1');
    }
  }
);

it('recovers when the provider directory request fails', async () => {
  mockFetch.mockResolvedValueOnce({ ok: false });
  welcome();
  fireEvent.click(await screen.findByText('Try again'));
  expect(await screen.findByText('Provider list')).toBeTruthy();
  expect(mockFetch).toHaveBeenCalledTimes(2);
});

it.each(['Close', 'Go to the calendar', 'Create your first post'])(
  'clears the welcome URL via %s and opens the composer at most once',
  async (button) => {
    mockChannels.push(ready);
    mockFetch.mockResolvedValue({ ok: true, json: async () => [] });
    const value = config();
    const route = () =>
      React.createElement(
        SWRConfig,
        { value },
        React.createElement(Onboarding)
      );
    const view = render(route());
    await act(async () => {});
    const dialog = mockOpen.mock.calls[0][0];
    render(dialog.children);
    fireEvent.click(screen.getByRole('button', { name: button }));
    expect(mockClose).toHaveBeenCalledWith('welcome');
    expect(mockReplace).toHaveBeenCalledWith('/launches');
    expect(mockCreate).not.toHaveBeenCalled();
    mockParams = new URLSearchParams();
    view.rerender(route());
    view.rerender(route());
    expect(mockOpen).toHaveBeenCalledTimes(1);
    expect(mockCreate.mock.calls).toEqual(
      button === 'Create your first post' ? [[true]] : []
    );
  }
);

it('offers one next action on the empty calendar', async () => {
  calendar(false);
  fireEvent.click(await screen.findByText('Add Channel'));
  expect(mockAdd).toHaveBeenCalledTimes(1);
  expect(screen.queryByText('Create Post')).toBeNull();
});

it('sends the first-post flag from the calendar when ready', async () => {
  mockChannels.push(ready);
  calendar(true);
  fireEvent.click(await screen.findByText('Create Post'));
  expect(mockCreate).toHaveBeenCalledWith(true);
});

it('repairs the connection first if the only channel needs a new token', async () => {
  mockChannels.push({ ...ready, state: 'reconnect', refreshNeeded: true });
  calendar(true);
  fireEvent.click(await screen.findByText('Reconnect'));
  expect(mockReconnect).toHaveBeenCalledTimes(1);
  expect(mockCreate).not.toHaveBeenCalled();
});

it('routes an inbox-only admin to Messages or another channel, never to an empty editor', async () => {
  mockChannels.push({ ...ready, messagingOnly: true });
  render(React.createElement(FeatureFlagsProvider, {
    flags: { messages: true },
    children: React.createElement(SWRConfig, { value: config() },
      React.createElement(OnboardingModal, {
        onClose: mockClose, onWritePost: mockCreate, onFinishSetup: mockResume,
      })
    ),
  }));
  expect(screen.queryByText('Create your first post')).toBeNull();
  expect(screen.getByRole('link', { name: 'Messages' }).getAttribute('href')).toBe('/messages');
  expect(await screen.findByText('Provider list')).toBeTruthy();
});

it('does not offer a first post for a ready inbox even with a stale checklist', async () => {
  mockChannels.push({ ...ready, messagingOnly: true });
  calendar(true);
  expect(await screen.findByText('Add Channel')).toBeTruthy();
  expect(screen.queryByText('Create Post')).toBeNull();
});
