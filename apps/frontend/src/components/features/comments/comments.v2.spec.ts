import '../../../../../../test/dom';
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { CommentsV2 } from './comments.v2';

const mockFetch = jest.fn();
const mockDelete = jest.fn();
let mockRole: string | undefined;
let mockEngagement = false;
const createdAt = '2026-12-12T09:00:00Z';
const mockData: Record<string, unknown> = {
  '/comments/engagement/channels': [
    { id: 'c2', name: 'Shop', mentions: true, search: true, reply: true },
  ],
  '/comments/engagement/c2/mentions': [
    { id: 'm1', username: 'customer', text: 'Found it!', createdAt },
  ],
  '/comments/channels': [{ id: 'c1', name: 'Cafe' }],
  '/comments/c1/posts': [{ id: 'p1', caption: 'Weekend hours', createdAt, comments: 1 }],
  '/comments/c1/posts/p1': {
    comments: [{
      id: 'first', text: 'Open Sunday?', username: 'guest', createdAt,
      replies: [{ id: 'second', text: 'And Saturday?', username: 'reader', createdAt, hidden: true, replies: [] }],
    }],
    rules: [{ id: 'r1', keyword: 'hours', reply: 'Open daily', active: true }],
    autoReplies: { first: 'replied' },
  },
};

jest.mock('swr', () => ({
  __esModule: true,
  default: (path: string) => ({ data: mockData[path], mutate: jest.fn() }),
}));
jest.mock('../feature.flags.client', () => ({
  useFeature: (key: string) => key === 'comments' || (key === 'engagement' && mockEngagement),
}));
jest.mock('../../layout/user.context', () => ({
  useUser: () => mockRole ? { role: mockRole } : undefined,
}));
jest.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => mockFetch }));
jest.mock('@gitroom/react/helpers/delete.dialog', () => ({ deleteDialog: () => mockDelete() }));
jest.mock('@gitroom/react/toaster/toaster', () => ({ useToaster: () => ({ show: jest.fn() }) }));
jest.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => (_key: string, fallback: string) => fallback,
}));

beforeEach(() => {
  mockEngagement = false;
  mockFetch.mockReset().mockResolvedValue({ ok: true });
  mockDelete.mockReset();
});
afterEach(cleanup);

const viewPost = (role?: string) => {
  mockRole = role;
  const view = render(React.createElement(CommentsV2));
  fireEvent.click(screen.getByText('Weekend hours'));
  return view;
};

const expectReadOnly = () => {
  expect(screen.getByText('Open Sunday?')).toBeTruthy();
  expect(screen.getByText('And Saturday?')).toBeTruthy();
  expect(screen.getByText('auto-replied')).toBeTruthy();
  expect(screen.getByText('Open daily')).toBeTruthy();
  expect(screen.getByText('On')).toBeTruthy();
  expect(screen.getByRole('button', { name: /Weekend hours/ })).toBeTruthy();
  expect(screen.queryAllByRole('button', {
    name: /^(Reply|Hide|Unhide|Delete|On|Off|Add auto-reply|Send)$/,
  })).toHaveLength(0);
  expect(screen.queryByRole('textbox')).toBeNull();
};

it.each(['USER', undefined])('keeps comments and rules readable without write access for %s', (role) => {
  viewPost(role);
  expectReadOnly();
  expect(mockFetch).not.toHaveBeenCalled();
});

it('keeps member access to mentions and search when engagement is enabled', () => {
  mockEngagement = true;
  viewPost('USER');
  fireEvent.click(screen.getByRole('tab', { name: 'Mentions' }));
  expect(screen.getByText('Found it!')).toBeTruthy();
  expect(screen.queryByText('Reply')).toBeNull();
  fireEvent.click(screen.getByRole('tab', { name: 'Search' }));
  expect(screen.getByRole('button', { name: 'Search' })).toBeTruthy();
  fireEvent.click(screen.getByRole('tab', { name: 'Comments' }));
  expectReadOnly();
});

it.each(['ADMIN', 'SUPERADMIN'])('allows %s to reply, moderate and manage rules', async (role) => {
  viewPost(role);
  expect(screen.getByText('Hide')).toBeTruthy();
  expect(screen.getByText('Unhide')).toBeTruthy();
  expect(screen.getAllByText('Delete')).toHaveLength(3);
  expect(screen.getByRole('button', { name: 'On' })).toBeTruthy();
  expect(screen.getByText('Add auto-reply')).toBeTruthy();
  fireEvent.click(screen.getByText('Reply'));
  fireEvent.change(screen.getByPlaceholderText('Write a reply'), { target: { value: 'Yes' } });
  fireEvent.click(screen.getByText('Send'));
  await waitFor(() => expect(screen.queryByPlaceholderText('Write a reply')).toBeNull());
  expect(mockFetch).toHaveBeenCalledWith('/comments/c1/comments/first/reply', {
    method: 'POST', body: JSON.stringify({ message: 'Yes' }),
  });
});

it('closes the open editors and ignores a late delete confirmation after loss of access', async () => {
  let confirm!: (answer: boolean) => void;
  mockDelete.mockReturnValue(new Promise<boolean>((resolve) => { confirm = resolve; }));
  const view = viewPost('ADMIN');
  fireEvent.click(screen.getByText('Reply'));
  fireEvent.change(screen.getByPlaceholderText('Write a reply'), { target: { value: 'Private draft' } });
  fireEvent.change(screen.getByPlaceholderText('Keyword'), { target: { value: 'hours' } });
  const comments = screen.getByText('Open Sunday?').closest('section')!;
  fireEvent.click(within(comments).getAllByText('Delete')[0]);
  expect(mockDelete).toHaveBeenCalledTimes(1);
  mockRole = 'USER';
  view.rerender(React.createElement(CommentsV2));
  expectReadOnly();
  await act(async () => { confirm(true); });
  expect(mockFetch).not.toHaveBeenCalled();
  mockRole = 'ADMIN';
  view.rerender(React.createElement(CommentsV2));
  expect(screen.queryByPlaceholderText('Write a reply')).toBeNull();
  expect((screen.getByPlaceholderText('Keyword') as HTMLInputElement).value).toBe('');
});
