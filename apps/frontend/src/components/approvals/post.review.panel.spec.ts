/** @jest-environment node */
import { createElement } from 'react';

jest.mock('canvas', () => null);
const { JSDOM } = require('jsdom');
const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'https://app.postdelegate.test',
});
Object.defineProperties(globalThis, {
  window: { configurable: true, value: dom.window },
  document: { configurable: true, value: dom.window.document },
  navigator: { configurable: true, value: dom.window.navigator },
});
const { cleanup, fireEvent, render, screen, waitFor } = require('@testing-library/react');
import { PostReviewPanel } from './post.review.panel';

const mockFetch = jest.fn();
const mockToast = jest.fn();
const mockClose = jest.fn();
const mockMutate = jest.fn();
jest.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => mockFetch }));
jest.mock('swr', () => ({
  useSWRConfig: () => ({
    mutate: mockMutate,
    cache: new Map([['/activation/onboarding', { data: {
      dismissed: false, steps: { channel: true, scheduled: false },
    } }]]),
  }),
}));
jest.mock('./approvals.hooks', () => ({
  ...jest.requireActual('./approvals.hooks'),
  useApprovalSettings: () => ({ data: { canApprove: true } }),
  usePostHistory: () => ({ data: { items: [] } }),
}));
jest.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => (_key: string, fallback: string) => fallback,
}));
jest.mock('@gitroom/react/toaster/toaster', () => ({ useToaster: () => ({ show: mockToast }) }));
jest.mock('../layout/new-modal', () => ({ useModals: () => ({ closeAll: mockClose }) }));
jest.mock('@gitroom/react/helpers/delete.dialog', () => ({ deleteDialog: async () => true }));
jest.mock('@gitroom/react/form/button', () => ({}));
jest.mock('./approval.status.badge', () => ({ ApprovalStatusBadge: () => null }));
jest.mock('./activity.item', () => ({}));
jest.mock('./share.approval.modal', () => ({}));

const primary = '2026-12-14T14:10:00.000Z';
const sibling = '2026-12-14T14:12:00.000Z';

const approve = (updatedAt = primary) => {
  render(createElement(PostReviewPanel, {
    postId: 'primary',
    updatedAt,
    state: 'DRAFT',
    approvalStatus: 'IN_REVIEW',
    siblings: [{ id: 'sibling', state: 'DRAFT', approvalStatus: 'IN_REVIEW', updatedAt: sibling }],
  }));
  fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
};

describe('approval from the composer', () => {
  afterEach(() => {
    cleanup();
    jest.clearAllMocks();
  });
  afterAll(() => dom.window.close());

  it('submits the version the reviewer saw for the main channel and each sibling', async () => {
    mockFetch.mockResolvedValue({ ok: true, json: async () => ({ state: 'QUEUE' }) });
    approve();
    await waitFor(() => expect(mockClose).toHaveBeenCalledTimes(1));
    expect(mockMutate).toHaveBeenCalledWith('/activation/onboarding');
    expect(mockFetch.mock.calls.map(([path, options]) => [path, JSON.parse(options.body)])).toEqual([
      ['/approvals/posts/primary/approve', { expectedUpdatedAt: primary }],
      ['/approvals/posts/sibling/approve', { expectedUpdatedAt: sibling }],
    ]);
  });

  it('leaves the editor open and stops on a stale primary revision', async () => {
    mockFetch.mockResolvedValue({
      ok: false, status: 409, json: async () => ({ message: 'Review the latest version.' }),
    });
    approve();
    await waitFor(() => expect(mockToast).toHaveBeenCalledWith('Review the latest version.', 'warning'));
    expect(mockMutate).toHaveBeenCalledWith(expect.any(Function));
    expect(mockMutate).not.toHaveBeenCalledWith('/activation/onboarding');
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(mockClose).not.toHaveBeenCalled();
  });

  it('reports a partial approval if a sibling changed instead of promising all were scheduled', async () => {
    mockFetch
      .mockResolvedValueOnce({ ok: true, json: async () => ({ state: 'QUEUE' }) })
      .mockResolvedValueOnce({ ok: false, status: 409, json: async () => ({}) });
    approve();
    await waitFor(() => expect(mockClose).toHaveBeenCalledTimes(1));
    expect(mockMutate).toHaveBeenCalledWith('/activation/onboarding');
    expect(mockToast).toHaveBeenLastCalledWith(expect.stringContaining('Some channels'), 'warning');
    expect(mockToast).not.toHaveBeenCalledWith(expect.any(String), 'success');
  });

  it('keeps the reviewer in control when the connection drops', async () => {
    mockFetch.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    approve();
    await waitFor(() => expect(mockToast).toHaveBeenCalledWith(expect.any(String), 'warning'));
    expect(screen.getByRole('button', { name: 'Approve' }).disabled).toBe(false);
    expect(mockClose).not.toHaveBeenCalled();
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('never submits an unversioned approval from an old cached response', async () => {
    approve('');
    await waitFor(() => expect(mockToast).toHaveBeenCalledWith(expect.any(String), 'warning'));
    expect(mockFetch).not.toHaveBeenCalled();
    expect(mockClose).not.toHaveBeenCalled();
  });
});
