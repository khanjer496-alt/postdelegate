import '../../../../../test/dom';
import React, { act } from 'react';
import { cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { HandledResponseError } from '@gitroom/helpers/utils/custom.fetch.func';
import { AddEditModal } from '../new-launch/add.edit.modal';
import { newDayjs } from '../layout/set.timezone';
import { useLaunchStore } from '../new-launch/store';
import type { Integrations } from './calendar.context';
import { useCreatePost } from './new.post';

const mockFetch = jest.fn();
const mockOpen = jest.fn();
const mockClose = jest.fn();
const mockCalendar = {
  integrations: [] as Integrations[],
  sets: [] as any[],
  reloadCalendarView: jest.fn(),
};

jest.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => mockFetch }));
jest.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => (_key: string, fallback: string) => fallback,
}));
jest.mock('@gitroom/react/toaster/toaster', () => ({ useToaster: () => ({ show: jest.fn() }) }));
jest.mock('../layout/new-modal', () => ({
  useModals: () => ({ openModal: mockOpen, closeAll: mockClose }),
}));
jest.mock('next/link', () => 'a');
jest.mock('./calendar.context', () => ({ useCalendar: () => mockCalendar }));
jest.mock('./calendar', () => ({ SetSelectionModal: () => null }));
// Mount the actual AddEditModal so a second toggle would deselect the channel.
jest.mock('../new-launch/manage.modal', () => ({ ManageModal: () => null }));

const channel = (id: string, flags: Partial<Integrations> = {}) =>
  ({ id, disabled: false, inBetweenSteps: false, refreshNeeded: false, ...flags } as Integrations);
const ready = channel('ready');
const off = channel('off', { disabled: true });
const pending = channel('pending', { inBetweenSteps: true });
const reconnect = channel('stale', { refreshNeeded: true });
const slot = '2099-02-01T12:30:00';
const openComposer = async (integrations: Integrations[], firstPost = true) => {
  mockCalendar.integrations = integrations;
  const { result } = renderHook(() => useCreatePost(undefined, firstPost));
  await act(() => result.current());
  const dialog = mockOpen.mock.calls.at(-1)![0];
  render(typeof dialog.children === 'function' ? dialog.children(mockClose) : dialog.children);
  return dialog;
};

beforeEach(() => {
  mockFetch.mockImplementation(async () => Response.json({ date: slot }));
});

afterEach(() => {
  cleanup();
  mockCalendar.sets = [];
  mockFetch.mockReset();
  mockOpen.mockReset();
  mockClose.mockReset();
});

it('preselects the only usable channel and asks for its own posting time on explicit first entry', async () => {
  await openComposer([off, ready, pending]);
  expect(mockFetch.mock.calls).toEqual([['/posts/find-slot/ready']]);
  const { date, selectedIntegrations } = useLaunchStore.getState();
  expect(date.toISOString()).toBe(slot + '.000Z');
  expect(selectedIntegrations.map((item) => item.integration.id)).toEqual(['ready']);
});

it.each([
  { reason: 'multiple channels', channels: [ready, channel('second')], first: true },
  { reason: 'another selectable channel', channels: [ready, reconnect], first: true },
  { reason: 'ordinary entry', channels: [ready], first: false },
  { reason: 'ordinary draft before reconnecting', channels: [reconnect], first: false },
])('keeps manual selection for $reason', async ({ channels, first }) => {
  const dialog = await openComposer(channels, first);
  expect(dialog.id).toBe('add-edit-modal');
  expect(mockFetch.mock.calls).toEqual([['/posts/find-slot']]);
  expect(useLaunchStore.getState().selectedIntegrations).toHaveLength(0);
});

it('uses the selection in a saved set only once, preserving its settings', async () => {
  const template = {
    content: JSON.stringify({
      posts: [{ integration: { id: ready.id }, settings: { title: 'Original' }, value: [{ content: 'Saved' }] }],
    }),
  };
  mockCalendar.sets = [template];
  mockOpen.mockImplementationOnce(({ children }) => children.props.onSelect(template));
  await openComposer([ready]);
  expect(mockFetch.mock.calls).toEqual([['/posts/find-slot']]);
  expect(useLaunchStore.getState().selectedIntegrations).toMatchObject([
    { integration: { id: ready.id }, settings: { title: 'Original' } },
  ]);
});

it.each([
  { channels: [], first: false },
  { channels: [off, pending], first: true },
  { channels: [pending], first: false },
  { channels: [reconnect], first: true },
])('offers Channels instead of a blank composer for an unusable selection %#', async ({ channels, first }) => {
  const dialog = await openComposer(channels, first);
  expect(dialog.id).not.toBe('add-edit-modal');
  expect(screen.getByRole('alert').textContent).toMatch(/channel/i);
  expect(screen.getByRole('link', { name: 'Channels' }).getAttribute('href')).toBe('/channels');
  expect(mockFetch).not.toHaveBeenCalled();
});

it.each([
  ['offline', async () => { throw new TypeError('offline'); }],
  ['server error', async () => Response.json({ date: slot }, { status: 503 })],
  ['invalid JSON', async () => new Response('not JSON')],
  ['missing time', async () => Response.json({})],
  ['invalid time', async () => Response.json({ date: 'invalid' })],
  ['missing clock', async () => Response.json({ date: '2099-02-01' })],
  ['invalid day', async () => Response.json({ date: '2099-02-31T12:30:00Z' })],
  ['elapsed time', async () => Response.json({ date: '2000-01-01T00:00:00Z' })],
] as const)('lets a user retry after %s without falling back to immediate publication', async (_, failure) => {
  mockFetch.mockImplementationOnce(failure);
  const dialog = await openComposer([ready]);
  expect(dialog.id).not.toBe('add-edit-modal');
  expect(screen.getByRole('alert').textContent).toContain('Please try again');
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  await waitFor(() => expect(mockOpen).toHaveBeenCalledTimes(2));
  expect(mockClose).toHaveBeenCalledTimes(1);
  expect(mockOpen.mock.calls[1][0].id).toBe('add-edit-modal');
  expect(mockFetch.mock.calls).toEqual([['/posts/find-slot/ready'], ['/posts/find-slot/ready']]);
});

it('respects a billing dialog that already handled a request error', async () => {
  mockFetch.mockRejectedValueOnce(new HandledResponseError(new Response(null, { status: 402 })));
  const { result } = renderHook(() => useCreatePost({ ...mockCalendar, integrations: [ready] }, true));
  await act(() => result.current());
  expect(mockOpen).not.toHaveBeenCalled();
});

it('only looks up one slot when the first post button is tapped twice', async () => {
  const { result } = renderHook(() => useCreatePost({ ...mockCalendar, integrations: [ready] }, true));
  await act(async () => {
    await Promise.all([result.current(), result.current()]);
  });
  expect(mockFetch).toHaveBeenCalledTimes(1);
  expect(mockOpen).toHaveBeenCalledTimes(1);
});

it('does nothing when the set picker is dismissed', async () => {
  mockCalendar.sets = [{ content: '{}' }];
  mockOpen.mockImplementationOnce(({ onClose }) => onClose());
  const { result } = renderHook(() => useCreatePost({ ...mockCalendar, integrations: [ready] }, true));
  await act(() => result.current());
  expect(mockFetch).not.toHaveBeenCalled();
  expect(mockOpen).toHaveBeenCalledTimes(1);
});

it('REVIEW – never opens an empty publishing composer for an inbox-only workspace', async () => {
  const dialog = await openComposer([channel('messages', { messagingOnly: true })]);
  expect(dialog.id).not.toBe('add-edit-modal');
});

it('excludes inbox-only destinations before automatic first-post selection', async () => {
  const inbox = channel('messages', { messagingOnly: true });
  const dialog = await openComposer([inbox, ready]);
  expect(dialog.children.props.allIntegrations).toEqual([ready]);
  expect(dialog.children.props.selectedChannels).toEqual(['ready']);
  expect(mockFetch.mock.calls).toEqual([['/posts/find-slot/ready']]);
});

it('keeps the ordinary new post action out of an inbox-only composer', async () => {
  await openComposer([channel('messages', { messagingOnly: true })], false);
  expect(mockFetch).not.toHaveBeenCalled();
  expect(screen.getByRole('link', { name: 'Channels' })).toBeTruthy();
  expect(screen.queryByRole('link', { name: 'Messages' })).toBeNull();
});

it('lets an inbox-only workspace exit a directly opened standalone composer', () => {
  const inbox = channel('messages', { messagingOnly: true });
  const customClose = jest.fn();
  render(React.createElement(AddEditModal, {
    date: newDayjs(),
    integrations: [inbox],
    allIntegrations: [inbox],
    mutate: jest.fn(),
    reopenModal: jest.fn(),
    customClose,
  }));
  expect(screen.getByRole('link', { name: 'Channels' }).getAttribute('href')).toBe('/channels');
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  expect(customClose).toHaveBeenCalledTimes(1);
  expect(mockFetch).not.toHaveBeenCalled();
});
