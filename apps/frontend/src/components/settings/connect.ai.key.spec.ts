import '../../../../../test/dom';
import React from 'react';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { SWRConfig } from 'swr';

const mockOpenModal = jest.fn();
const mockToast = jest.fn();
const mockCopy = jest.fn(() => true);
const mockUser = jest.fn();
const mockSettings = jest.fn();
const mockFetch = jest.fn();

jest.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT:
    () =>
    (_key: string, fallback: string, data: Record<string, string> = {}) =>
      fallback.replace(/{{(\w+)}}/g, (match, name) => data[name] ?? match),
}));
jest.mock('@gitroom/frontend/components/layout/user.context', () => ({
  useUser: () => mockUser(),
}));
jest.mock('@gitroom/helpers/utils/custom.fetch', () => ({
  useFetch: () => mockFetch,
}));
jest.mock('@gitroom/react/helpers/variable.context', () => ({
  useVariables: () => ({
    isGeneral: true,
    backendUrl: 'https://app.postdelegate.com/api',
  }),
}));
jest.mock('@gitroom/frontend/components/layout/new-modal', () => ({
  useModals: () => ({ openModal: mockOpenModal }),
}));
jest.mock('@gitroom/react/toaster/toaster', () => ({
  useToaster: () => ({ show: mockToast }),
}));
jest.mock('copy-to-clipboard', () => ({
  __esModule: true,
  default: mockCopy,
}));
jest.mock('./ai.settings.component', () => ({
  AiSettings: (props: unknown) => {
    mockSettings(props);
    return React.createElement('p', {}, 'Workspace key form');
  },
}));

import { ConnectAiKey } from './connect.ai.key';

beforeEach(() => {
  jest.clearAllMocks();
  mockCopy.mockReturnValue(true);
  mockUser.mockReturnValue({
    orgId: 'workspace-a',
    role: 'ADMIN',
    tier: { public_api: true },
    publicApi: 'workspace-secret',
  });
});
afterEach(cleanup);

it('opens connector setup inside Studio with the public URL and official settings links', () => {
  const studio = render(
    React.createElement(ConnectAiKey, { title: 'Set up Studio AI', mcp: true })
  );
  expect(
    studio.getByRole('heading', {
      name: 'Use PostDelegate from your AI assistant',
    })
  ).toBeTruthy();
  expect(
    studio.getByRole('heading', { name: 'Use AI inside PostDelegate' })
  ).toBeTruthy();
  fireEvent.click(
    studio.getByRole('button', { name: 'Connect an AI assistant' })
  );
  expect(studio.queryByRole('link', { name: /Claude or ChatGPT/ })).toBeNull();

  const modal = render(mockOpenModal.mock.lastCall?.[0].children);
  const claude = modal.getByRole('link', { name: 'Open Claude' });
  expect(claude.getAttribute('href')).toBe(
    'https://claude.ai/customize/connectors'
  );
  expect(modal.queryByText('workspace-secret')).toBeNull();

  fireEvent.click(modal.getByRole('button', { name: 'Copy URL' }));
  expect(mockCopy).toHaveBeenCalledWith('https://app.postdelegate.com/api/mcp');
  fireEvent.click(modal.getByRole('button', { name: 'ChatGPT' }));
  const chatgpt = modal.getByRole('link', { name: 'Open ChatGPT' });
  expect(chatgpt.getAttribute('href')).toBe('https://chatgpt.com/plugins');
  expect(chatgpt.getAttribute('target')).toBe('_blank');
  expect(
    modal
      .getByRole('link', { name: 'Read the full setup guide' })
      .getAttribute('href')
  ).toBe('https://postdelegate.com/docs/mcp');
});

it('uses the same setup from the Agent and reports a blocked clipboard', () => {
  mockCopy.mockReturnValue(false);
  const agent = render(React.createElement(ConnectAiKey));
  fireEvent.click(
    agent.getByRole('button', { name: 'Connect an AI assistant' })
  );
  const modal = render(mockOpenModal.mock.lastCall?.[0].children);
  fireEvent.click(modal.getByRole('button', { name: 'Copy URL' }));
  expect(mockToast).toHaveBeenCalledWith(
    'Select and copy the text.',
    'warning'
  );
});

const renderWorkspaceConnections = () => {
  const value = {
    provider: () => new Map(),
    dedupingInterval: 0,
    loadingTimeout: 0,
    shouldRetryOnError: false,
  };
  return render(React.createElement(ConnectAiKey), {
    wrapper: ({ children }) =>
      React.createElement(SWRConfig, { value }, children),
  });
};

it('shows authorized apps once per name with the number of grants and working settings links', async () => {
  mockUser.mockReturnValue({ id: 'user-a', orgId: 'workspace-a', role: 'ADMIN' });
  mockFetch.mockResolvedValueOnce({
    ok: true,
    json: async () =>
      ['Codex', 'Claude', 'Claude'].map((name) => ({ oauthApp: { name } })),
  });

  const agent = renderWorkspaceConnections();

  expect(agent.getByRole('status').textContent).toBe('Checking app approvals…');
  expect(await agent.findByText('Codex')).toBeTruthy();
  expect(agent.getByText('Authorized')).toBeTruthy();
  expect(agent.getByText('Claude')).toBeTruthy();
  expect(agent.getByText('2 authorizations')).toBeTruthy();
  expect(mockFetch).toHaveBeenCalledWith(
    '/user/approved-apps/workspace?expectedWorkspaceId=workspace-a&expectedUserId=user-a'
  );
  expect(
    agent.getByRole('link', { name: 'Manage approved apps' }).getAttribute('href')
  ).toBe('/settings?tab=apps&view=approved_apps');
  expect(
    agent.getByRole('link', { name: 'View social channels' }).getAttribute('href')
  ).toBe('/channels');
});

it.each([
  ['another workspace', 'user-a', 'workspace-b'],
  ['another account', 'user-b', 'workspace-a'],
])('does not retain app grants when switching to %s', async (_label, id, orgId) => {
  mockUser.mockReturnValue({ id: 'user-a', orgId: 'workspace-a', role: 'ADMIN' });
  mockFetch
    .mockResolvedValueOnce({
      ok: true,
      json: async () => [{ oauthApp: { name: 'Codex' } }],
    })
    .mockResolvedValueOnce({ ok: true, json: async () => [] });

  const agent = renderWorkspaceConnections();
  expect(await agent.findByText('Codex')).toBeTruthy();

  mockUser.mockReturnValue({ id, orgId, role: 'ADMIN' });
  agent.rerender(React.createElement(ConnectAiKey));

  expect(agent.queryByText('Codex')).toBeNull();
  expect(await agent.findByText('No approved apps yet.')).toBeTruthy();
  expect(mockFetch).toHaveBeenCalledTimes(2);
  expect(mockFetch).toHaveBeenLastCalledWith(
    `/user/approved-apps/workspace?expectedWorkspaceId=${orgId}&expectedUserId=${id}`
  );
});

it('reports an unavailable approvals read separately from an empty workspace', async () => {
  mockUser.mockReturnValue({ id: 'user-a', orgId: 'workspace-a', role: 'ADMIN' });
  mockFetch.mockResolvedValueOnce({ ok: false });

  const agent = renderWorkspaceConnections();

  expect(await agent.findByText('Couldn’t load app approvals.')).toBeTruthy();
  expect(agent.queryByText('No approved apps yet.')).toBeNull();
});

it.each([
  ['Studio', { title: 'Set up Studio AI', mcp: true }],
  ['Agent', {}],
])('opens the desktop Codex setup directly from %s', (_screen, props) => {
  const entry = render(React.createElement(ConnectAiKey, props));
  fireEvent.click(entry.getByRole('button', { name: 'Set up Codex' }));

  const modal = render(mockOpenModal.mock.lastCall?.[0].children);
  expect(
    modal.getByRole('button', { name: 'Codex' }).getAttribute('aria-pressed')
  ).toBe('true');
  expect(
    modal.getByText(/Sign in to Codex with your ChatGPT account/)
  ).toBeTruthy();
  expect(modal.getByText(/Streamable HTTP/)).toBeTruthy();
  expect(modal.getByText(/choose Authenticate for PostDelegate/)).toBeTruthy();
  expect(modal.queryByText('workspace-secret')).toBeNull();
  expect(
    modal
      .getByRole('link', { name: 'Read the full setup guide' })
      .getAttribute('href')
  ).toBe('https://postdelegate.com/docs/mcp/clients#codex');

  fireEvent.click(modal.getByRole('button', { name: 'Copy URL' }));
  expect(mockCopy).toHaveBeenCalledWith('https://app.postdelegate.com/api/mcp');
});

it('offers Grok, Grok Bot, OpenBot, Hermes and a custom client from the setup dialog', () => {
  const entry = render(React.createElement(ConnectAiKey));
  fireEvent.click(entry.getByRole('button', { name: 'Connect an AI assistant' }));
  const modal = render(mockOpenModal.mock.lastCall?.[0].children);

  fireEvent.click(modal.getByRole('button', { name: 'Grok' }));
  expect(modal.getByRole('link', { name: 'Open Grok' }).getAttribute('href')).toBe(
    'https://grok.com/connectors'
  );

  for (const client of ['Grok Bot', 'OpenBot', 'Hermes', 'Other assistant or bot']) {
    fireEvent.click(modal.getByRole('button', { name: client }));
    expect(modal.getByRole('button', { name: client }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(modal.getByRole('button', { name: 'Copy URL' }));
    expect(mockCopy).toHaveBeenLastCalledWith('https://app.postdelegate.com/api/mcp');
    expect(modal.queryByText('workspace-secret')).toBeNull();
  }

  const header = 'Authorization: Bearer YOUR_AGENT_KEY';
  expect(modal.getByText(header)).toBeTruthy();
  expect(modal.getByRole('link', { name: 'Open Agent access' }).getAttribute('href')).toBe(
    '/settings?tab=global_settings#agent-access'
  );
  fireEvent.click(modal.getByRole('button', { name: /^Copy$/ }));
  expect(mockCopy).toHaveBeenLastCalledWith(header);
});

it('copies only the custom connector prompt for Meta Muse and restores URL setup for other clients', () => {
  const entry = render(React.createElement(ConnectAiKey));
  fireEvent.click(entry.getByRole('button', { name: 'Connect an AI assistant' }));
  const modal = render(mockOpenModal.mock.lastCall?.[0].children);
  fireEvent.click(modal.getByRole('button', { name: 'Meta Muse' }));

  const prompt =
    'Add PostDelegate as a custom connector using https://app.postdelegate.com/api/mcp over HTTP with OAuth. Send me the sign-in link. After I approve, list my connected channels only. Do not create or publish anything.';
  expect(modal.getByText(prompt)).toBeTruthy();
  expect(modal.getByRole('link', { name: 'Open Meta Muse' }).getAttribute('href')).toBe(
    'https://muse.ai/'
  );
  expect(
    modal.getByRole('link', { name: 'Read the full setup guide' }).getAttribute('href')
  ).toBe('https://postdelegate.com/docs/mcp/clients#muse');
  expect(modal.queryByText(/workspace-secret|YOUR_AGENT_KEY/)).toBeNull();
  fireEvent.click(modal.getByRole('button', { name: 'Copy prompt' }));
  expect(mockCopy).toHaveBeenLastCalledWith(prompt);

  fireEvent.click(modal.getByRole('button', { name: 'OpenBot' }));
  expect(modal.queryByText(prompt)).toBeNull();
  fireEvent.click(modal.getByRole('button', { name: 'Copy URL' }));
  expect(mockCopy).toHaveBeenLastCalledWith('https://app.postdelegate.com/api/mcp');
});

it('opens the key form for the current workspace and keeps the carousel in place', () => {
  const studio = render(
    React.createElement(ConnectAiKey, { title: 'Set up Studio AI' })
  );
  fireEvent.click(studio.getByRole('button', { name: 'Add OpenAI API key' }));
  const close = jest.fn();
  const modal = render(mockOpenModal.mock.lastCall?.[0].children(close));
  expect(modal.getByText('Workspace key form')).toBeTruthy();
  expect(mockSettings).toHaveBeenCalledWith({
    setup: { workspaceId: 'workspace-a', onConnected: close },
  });
  expect(studio.getByText('Set up Studio AI')).toBeTruthy();
});

it('tells regular members to ask an admin for a workspace key', () => {
  mockUser.mockReturnValue({ orgId: 'workspace-a', role: 'USER' });
  const studio = render(
    React.createElement(ConnectAiKey, { title: 'Set up Studio AI', mcp: true })
  );
  expect(
    studio.queryByRole('button', { name: 'Add OpenAI API key' })
  ).toBeNull();
  expect(
    studio.getByText('Ask your workspace admin to add a key')
  ).toBeTruthy();
  expect(
    studio.getByRole('button', { name: 'Connect an AI assistant' })
  ).toBeTruthy();
});
