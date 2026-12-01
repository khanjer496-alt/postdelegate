import '../../../../../test/dom';
import React from 'react';
import { cleanup, fireEvent, render } from '@testing-library/react';

const mockOpenModal = jest.fn();
const mockToast = jest.fn();
const mockCopy = jest.fn(() => true);
const mockUser = jest.fn();
const mockSettings = jest.fn();

jest.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT:
    () =>
    (_key: string, fallback: string, data: Record<string, string> = {}) =>
      fallback.replace(/{{(\w+)}}/g, (match, name) => data[name] ?? match),
}));
jest.mock('@gitroom/frontend/components/layout/user.context', () => ({
  useUser: () => mockUser(),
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
