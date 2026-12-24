import '../../../../../test/dom';
import React from 'react';
import { cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';

const mockOpen = jest.fn();
const mockCloseById = jest.fn();
jest.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => (_key: string, fallback: string, values?: Record<string, string>) =>
    fallback.replace(/{{(\w+)}}/g, (_m, name) => values?.[name] ?? ''),
}));
jest.mock('@gitroom/react/form/button', () => ({
  Button: ({ children, onClick }: any) => React.createElement('button', { type: 'button', onClick }, children),
}));
jest.mock('@gitroom/frontend/components/layout/new-modal', () => ({
  useModals: () => ({ openModal: mockOpen, closeById: mockCloseById }),
}));

import {
  DeletePublishedPost,
  deletePostPath,
  publicationReceipt,
  deleteConfirmed,
  offersDeleteOnPlatform,
  useConfirmDeletePublished,
} from './delete.published.post';

afterEach(() => {
  cleanup();
  jest.clearAllMocks();
});

describe('offersDeleteOnPlatform', () => {
  const offer = { engagementOn: true, role: 'ADMIN', state: 'PUBLISHED', channel: { deleteOnPlatform: true } };

  it('offers it for an admin deleting a published post of a capable channel', () => {
    expect(offersDeleteOnPlatform(offer)).toBe(true);
    expect(offersDeleteOnPlatform({ ...offer, role: 'SUPERADMIN' })).toBe(true);
  });

  it.each([
    ['the flag is off', { engagementOn: false }],
    ['a member deletes', { role: 'USER' }],
    ['the user is not loaded', { role: undefined }],
    ['the post is not published', { state: 'QUEUE' }],
    ['the post failed', { state: 'ERROR' }],
    ['the channel cannot delete there', { channel: { deleteOnPlatform: false } }],
    ['the channel is unknown', { channel: undefined }],
    ['the post repeats (only its latest copy is known)', { repeats: true }],
  ])('keeps the delete as it is when %s', (_case, change) => {
    expect(offersDeleteOnPlatform({ ...offer, ...change } as any)).toBe(false);
  });
});

describe('deletePostPath', () => {
  it('checks the confirmed post, including empty or malformed responses', () => {
    expect(deleteConfirmed({ id: 'root' }, 'root')).toBe(true);
    for (const answer of [null, {}, { id: 'other' }, { error: true }, '<html>']) {
      expect(deleteConfirmed(answer, 'root')).toBe(false);
    }
  });
  it('freezes the exact publication and version without attaching local content', () => {
    const post = { id: 'one', releaseId: 'published-1', updatedAt: new Date(0), content: 'private' };
    const receipt = publicationReceipt(post);
    post.releaseId = 'new';
    expect(JSON.parse(receipt)).toEqual({ postId:'one', releaseId:'published-1', expectedUpdatedAt:new Date(0).toISOString() });
  });

  it('deletes only here unless the network delete was ticked', () => {
    expect(deletePostPath('g1', false)).toBe('/posts/g1');
    expect(deletePostPath('g1', true)).toBe('/posts/g1/on-platform');
  });
});

describe('DeletePublishedPost', () => {
  it('names the network and leaves the network delete unticked', () => {
    const onAnswer = jest.fn();
    render(React.createElement(DeletePublishedPost, { network: 'Facebook', onAnswer }));
    expect(screen.getByText('Also delete it on Facebook')).toBeTruthy();
    fireEvent.click(screen.getByText('Yes, delete it!'));
    expect(onAnswer).toHaveBeenCalledWith({ onPlatform: false });
  });

  it('answers onPlatform once ticked, and false on cancel', () => {
    const onAnswer = jest.fn();
    render(React.createElement(DeletePublishedPost, { network: 'Threads', onAnswer }));
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByText('Yes, delete it!'));
    expect(onAnswer).toHaveBeenCalledWith({ onPlatform: true });
    fireEvent.click(screen.getByText('No, cancel!'));
    expect(onAnswer).toHaveBeenLastCalledWith(false);
  });
});

describe('useConfirmDeletePublished', () => {
  it('opens the destructive confirmation labelled from the channel network and resolves the answer', async () => {
    const { result } = renderHook(() => useConfirmDeletePublished());
    const answer = result.current({ identifier: 'instagram-standalone' });
    const dialog = mockOpen.mock.calls[0][0];
    expect(dialog).toMatchObject({ id: 'delete-published-post', destructive: true, askClose: false });
    render(dialog.children);
    expect(screen.getByText('Also delete it on Instagram')).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByText('Yes, delete it!'));
    await expect(answer).resolves.toEqual({ onPlatform: true });
    expect(mockCloseById).toHaveBeenCalledWith('delete-published-post');
  });

  it("shows the channel's own notice under the checkbox", () => {
    const { result } = renderHook(() => useConfirmDeletePublished());
    result.current({ identifier: 'x', deleteOnPlatformNotice: 'X may count each deleted post as an API call.' });
    render(mockOpen.mock.calls[0][0].children);
    expect(screen.getByText('X may count each deleted post as an API call.')).toBeTruthy();
  });

  it("uses the channel's own words when its network does not delete (dev.to unpublishes)", () => {
    const { result } = renderHook(() => useConfirmDeletePublished());
    result.current({
      identifier: 'devto',
      deleteOnPlatformLabel: 'Also unpublish it on dev.to',
      deleteOnPlatformHint: 'Hidden from readers and kept as a draft.',
    });
    render(mockOpen.mock.calls[0][0].children);
    expect(screen.getByText('Also unpublish it on dev.to')).toBeTruthy();
    expect(screen.getByText('Hidden from readers and kept as a draft.')).toBeTruthy();
    expect(screen.queryByText(/Also delete it on/)).toBeNull();
    expect(screen.queryByText(/cannot be undone/)).toBeNull();
  });

  it('counts closing the dialog as a cancel', async () => {
    const { result } = renderHook(() => useConfirmDeletePublished());
    const answer = result.current({ identifier: 'threads' });
    mockOpen.mock.calls[0][0].onClose();
    await expect(answer).resolves.toBe(false);
  });
});
