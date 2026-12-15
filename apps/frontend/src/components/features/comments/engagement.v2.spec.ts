import '../../../../../../test/dom';
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MentionsSection, SearchSection } from './engagement.v2';

const mockData: Record<string, any> = {};
const mockFetch = jest.fn();
let mockRole = 'ADMIN';
jest.mock('swr', () => ({
  __esModule: true,
  default: (path: string) => ({ data: mockData[path], mutate: jest.fn() }),
}));
jest.mock('../../layout/user.context', () => ({ useUser: () => ({ role: mockRole }) }));
jest.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => mockFetch }));
jest.mock('@gitroom/react/toaster/toaster', () => ({ useToaster: () => ({ show: jest.fn() }) }));
jest.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => (_key: string, fallback: string, args: any = {}) =>
    fallback.replace('{{channel}}', args.channel || ''),
}));
jest.mock('../ui/kit.v2', () => ({
  CardV2: ({ children, actions }: any) => require('react').createElement('div', null, actions, children),
  EmptyV2: ({ children }: any) => children, buttonV2: {}, inputV2: '',
}));

const channels = '/comments/engagement/channels';
const sameMention = [{ id: 'p1', text: 'Tagged both', username: 'client', createdAt: '2026-12-12T09:00:00Z' }];
beforeEach(() => {
  mockFetch.mockReset();
  mockRole = 'ADMIN';
  mockData[channels] = ['Cafe', 'Market'].map(name => ({ id: name, name, mentions: true, search: true, reply: true }));
  for (const name of ['Cafe','Market']) mockData['/comments/engagement/'+name+'/mentions'] = sameMention;
});
afterEach(cleanup);
const draft = () => {
  render(React.createElement(MentionsSection));
  fireEvent.click(screen.getByText('Reply'));
  fireEvent.change(screen.getByRole('textbox'), {target:{value:'Cafe only'}});
};

it('never transfers a draft to another sender with the same mention', () => {
  draft();
  expect(screen.getByText('Reply as Cafe')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Channel'), {target:{value:'Market'}});
  expect(screen.queryByRole('textbox')).toBeNull();
  fireEvent.click(screen.getByText('Reply'));
  expect(screen.getByText('Reply as Market')).toBeTruthy();
  expect((screen.getByRole('textbox') as HTMLInputElement).value).toBe('');
});

it('keeps mentions read-only for a workspace member', () => {
  mockRole = 'USER';
  render(React.createElement(MentionsSection));
  expect(screen.getByText('Tagged both')).toBeTruthy();
  expect(screen.queryByText('Reply')).toBeNull();
});

it.each(['offline', 'no receipt', 'timeout'])('keeps the draft for %s and blocks a blind retry', async why => {
  draft();
  if (why === 'offline') mockFetch.mockRejectedValue(new Error('offline'));
  else mockFetch.mockResolvedValue(Response.json({}, { status: why === 'timeout' ? 504 : 200 }));
  fireEvent.click(screen.getByText('Send'));
  await screen.findByRole('alert');
  expect(screen.getByDisplayValue('Cafe only')).toBeTruthy();
  expect((screen.getByText('Send') as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByText('I checked the conversation'));
  expect((screen.getByText('Send') as HTMLButtonElement).disabled).toBe(false);
  expect(mockFetch).toHaveBeenCalledTimes(1);
});

it('drops cached search results when the selected channel disappears', () => {
  mockData['/comments/engagement/Cafe/search?q=coffee&sort=top&mode=keyword'] = sameMention;
  const view = render(React.createElement(SearchSection));
  const box = screen.getByPlaceholderText(/coffee/);
  fireEvent.change(box, {target:{ value:'coffee' }});
  fireEvent.submit(box.closest('form')!);
  expect(screen.getByText('Tagged both')).toBeTruthy();
  mockData[channels] = mockData[channels].slice(1);
  view.rerender(React.createElement(SearchSection));
  expect(screen.queryByText('Tagged both')).toBeNull();
});
