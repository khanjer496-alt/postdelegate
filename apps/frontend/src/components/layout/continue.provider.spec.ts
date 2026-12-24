import '../../../../../test/dom';
import React, { act } from 'react';
import { cleanup, render } from '@testing-library/react';
import { ContinueProvider } from './continue.provider';

const mockOpen = jest.fn();
const mockReplace = jest.fn();
const mockMutate = jest.fn();
const mockFetch = jest.fn();
const mockToast = jest.fn();

jest.mock('next/navigation', () => ({
  useRouter: () => ({ replace: mockReplace }),
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
jest.mock('./new-modal', () => ({
  useModals: () => ({ openModal: mockOpen }),
}));
jest.mock('../launches/helpers/use.integration.list', () => ({
  useIntegrationList: () => ({ data: [], mutate: mockMutate }),
}));
jest.mock('../launches/helpers/use.integration', () => ({
  IntegrationContext: require('react').createContext({}),
}));
jest.mock('../new-launch/providers/continue-provider/list', () => ({
  continueProviderList: { sample: () => null },
}));
jest.mock('../launches/import/import.posts.modal', () => ({
  errorMessage: async () => 'Please try again',
}));
jest.mock('@gitroom/helpers/utils/custom.fetch', () => ({
  useFetch: () => mockFetch,
}));
jest.mock('@gitroom/react/toaster/toaster', () => ({
  useToaster: () => ({ show: mockToast }),
}));
jest.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => (_key: string, fallback: string) => fallback,
}));

const target = '/launches?display=list&added=sample&continue=first#calendar';

beforeEach(() => {
  jest.clearAllMocks();
  window.history.replaceState(null, '', target);
  mockReplace.mockImplementation((url: string) =>
    window.history.replaceState(null, '', url)
  );
});
afterEach(cleanup);

it('clears the continuation after dismissal and lets the same channel reopen', () => {
  const view = render(React.createElement(ContinueProvider));
  mockOpen.mock.calls[0][0].onClose();
  expect(mockReplace).toHaveBeenCalledWith('/launches?display=list#calendar');
  expect(mockFetch).not.toHaveBeenCalled();
  expect(mockMutate).not.toHaveBeenCalled();
  view.rerender(React.createElement(ContinueProvider));
  window.history.replaceState(null, '', target);
  view.rerender(React.createElement(ContinueProvider));
  expect(mockOpen).toHaveBeenCalledTimes(2);
});

it('keeps a failed choice open and refreshes exactly once after retry', async () => {
  let save: (data: unknown) => Promise<void>;
  const providers = jest.requireMock(
    '../new-launch/providers/continue-provider/list'
  );
  providers.continueProviderList.sample = (props: any) => {
    save = props.onSave;
    return null;
  };
  render(React.createElement(ContinueProvider));
  const dialog = mockOpen.mock.calls[0][0];
  render(dialog.children(() => dialog.onClose()));
  mockFetch
    .mockResolvedValueOnce({ ok: false })
    .mockResolvedValueOnce({ ok: true });
  await act(async () => save({ page: 'demo' }));
  expect(mockToast).toHaveBeenCalled();
  expect(mockReplace).not.toHaveBeenCalled();
  expect(mockMutate).not.toHaveBeenCalled();
  await act(async () => save({ page: 'demo' }));
  expect(mockReplace).toHaveBeenCalledTimes(1);
  expect(mockMutate).toHaveBeenCalledTimes(1);
});
