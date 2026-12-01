import '../../../../../test/dom';
import { createElement } from 'react';
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
} from '@testing-library/react';
import { AiSettings } from './ai.settings.component';

const mockFetch = jest.fn();
const mockCredentialRefresh = jest.fn();
const mockGlobalRefresh = jest.fn();
const mockShow = jest.fn();

jest.mock('@gitroom/helpers/utils/custom.fetch', () => ({
  useFetch: () => mockFetch,
}));
jest.mock('@gitroom/frontend/components/layout/user.context', () => ({
  useUser: () => ({ orgId: 'workspace-1', role: 'ADMIN' }),
}));
jest.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => (_key: string, fallback: string) => fallback,
}));
jest.mock('@gitroom/react/toaster/toaster', () => ({
  useToaster: () => ({ show: mockShow }),
}));
jest.mock('@gitroom/react/helpers/delete.dialog', () => ({
  deleteDialog: jest.fn(),
}));
jest.mock('swr', () => ({
  __esModule: true,
  default: () => ({ mutate: mockCredentialRefresh }),
  useSWRConfig: () => ({ mutate: mockGlobalRefresh }),
}));

const TEST_KEY = 'sk-test-credential-for-spec';

beforeEach(() => {
  jest.clearAllMocks();
  mockFetch.mockResolvedValue({ ok: true, status: 201 });
  mockCredentialRefresh.mockResolvedValue(undefined);
  mockGlobalRefresh.mockResolvedValue(undefined);
});

afterEach(cleanup);

it('connects a masked key to the starting workspace and refreshes Studio before returning', async () => {
  const onConnected = jest.fn();
  let refreshStudio!: () => void;
  mockGlobalRefresh.mockImplementation((cacheKey: string) =>
    cacheKey === 'studio-ai'
      ? new Promise<void>((resolve) => {
          refreshStudio = resolve;
        })
      : Promise.resolve()
  );
  const view = render(
    createElement(AiSettings, {
      setup: { workspaceId: 'workspace-1', onConnected },
    })
  );
  const input = view.getByLabelText('OpenAI API key');
  expect(input.getAttribute('type')).toBe('password');
  expect(
    view
      .getByRole('link', { name: 'Create an OpenAI API key' })
      .getAttribute('href')
  ).toBe('https://platform.openai.com/api-keys');

  fireEvent.change(input, { target: { value: ' ' + TEST_KEY + ' ' } });
  const connect = view.getByRole('button', { name: 'Connect key' });
  fireEvent.click(connect);
  fireEvent.keyDown(input, { key: 'Enter' });

  expect(mockFetch).toHaveBeenCalledTimes(1);
  expect(mockFetch).toHaveBeenCalledWith('/ai-credentials', {
    method: 'POST',
    body: JSON.stringify({
      provider: 'openai',
      apiKey: TEST_KEY,
      expectedWorkspaceId: 'workspace-1',
    }),
  });
  await waitFor(() =>
    expect(mockGlobalRefresh).toHaveBeenCalledWith('studio-ai')
  );
  expect(mockCredentialRefresh).toHaveBeenCalledTimes(1);
  expect(mockGlobalRefresh).toHaveBeenCalledWith('/user/self');
  expect(onConnected).not.toHaveBeenCalled();

  await act(async () => {
    refreshStudio();
  });
  expect(onConnected).toHaveBeenCalledTimes(1);
});

it('keeps the setup open without the key field if the server detects a workspace switch', async () => {
  const onConnected = jest.fn();
  mockFetch.mockResolvedValueOnce({ ok: false, status: 409 });
  const view = render(
    createElement(AiSettings, {
      setup: { workspaceId: 'workspace-1', onConnected },
    })
  );
  fireEvent.change(view.getByLabelText('OpenAI API key'), {
    target: { value: TEST_KEY },
  });
  fireEvent.click(view.getByRole('button', { name: 'Connect key' }));

  expect((await view.findByRole('alert')).textContent).toContain(
    'The active workspace changed.'
  );
  expect(view.queryByLabelText('OpenAI API key')).toBeNull();
  expect(mockCredentialRefresh).not.toHaveBeenCalled();
  expect(onConnected).not.toHaveBeenCalled();
});
