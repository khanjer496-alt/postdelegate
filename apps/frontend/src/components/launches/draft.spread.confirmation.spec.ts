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
const { act, cleanup, fireEvent, render, renderHook, screen, waitFor } = require('@testing-library/react');
const { default: useSWR, SWRConfig } = require('swr');
import { useDraftSpread } from './draft.spread';
import { DraftSpreadConfirmation } from './draft.spread.confirmation';

const request = jest.fn();
const useTestProgress = (key: string, load: () => Promise<unknown>) => useSWR(key, load);

jest.mock('@gitroom/helpers/utils/custom.fetch', () => ({
  useFetch: () => request,
}));
jest.mock('next/link', () => ({
  __esModule: true,
  default: ({ children, href }: any) => createElement('a', { href }, children),
}));
jest.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => (_key: string, fallback: string, values?: Record<string, string | number>) =>
    Object.entries(values ?? {}).reduce(
      (value, [name, replacement]) => value.replace(`{{${name}}}`, String(replacement)),
      fallback
    ),
}));
jest.mock('@gitroom/react/form/button', () => ({
  Button: ({ children, disabled, onClick }: any) => (
    createElement('button', { disabled, onClick }, children)
  ),
}));
jest.mock('./calendar.context', () => ({
  useCalendar: () => ({
    listState: 'draft',
    listPosts: [],
    reloadCalendarView: jest.fn(),
  }),
}));
jest.mock('@gitroom/frontend/components/layout/set.timezone', () => ({
  getTimezone: () => 'America/New_York',
  newDayjs: () => ({ format: () => 'Nov 30, 15:00' }),
}));

const show = () => render(
  createElement(
    SWRConfig, { value: { provider: () => new Map() } },
    createElement(DraftSpreadConfirmation, {
      workspaceKey: 'workspace-key', postIds: ['draft-1', 'gone'],
    })
  )
);

describe('Calendar confirmation opened from MCP', () => {
  beforeEach(() => request.mockReset());
  afterEach(cleanup);
  afterAll(() => dom.window.close());

  it('loads only a preview until the user selects Spread across the week', async () => {
    request
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ drafts: [
          {
            id: 'draft-1', integrationId: 'i-1', channelName: 'Bluesky',
            text: 'Our new draft', publishDate: '2026-11-30T20:00:00Z',
          },
        ] }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ posts: [
          { id: 'draft-1', status: 'in_review', date: '2026-12-02T10:00:00Z' },
        ] }),
      });
    show();
    await screen.findByText('Our new draft');
    expect(request.mock.calls.map(([path]) => path)).toEqual(['/posts/spread-drafts/preview']);
    expect(screen.getByRole('checkbox')).toHaveProperty('checked', true);
    expect(screen.getByText('Unavailable drafts in this selection (1)')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Spread across the week' }));
    await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
    expect(request.mock.calls[1][0]).toBe('/posts/spread-drafts');
    expect(JSON.parse(request.mock.calls[1][1].body)).toEqual({
      workspaceKey: 'workspace-key', postIds: ['draft-1'], timezone: 'America/New_York',
    });
    expect(await screen.findByText('0 scheduled, 1 sent for approval, 0 skipped.')).toBeTruthy();
  });

  it.each([
    ['/activation/checklist', 'scheduled', false, 2],
    ['/activation/onboarding', 'scheduled', false, 2],
    ['/activation/onboarding', 'in_review', false, 2],
    ['/activation/onboarding', 'skipped', false, 1],
    ['/activation/onboarding', 'failed', false, 1],
    ['/activation/checklist', 'scheduled', true, 1],
    ['/activation/onboarding', 'scheduled', true, 1],
  ] as const)('refreshes active %s from the List result %s (dismissed %s)', async (key, status, dismissed, reads) => {
    // No calendar rows change. Only the server can say whether a held draft
    // actually counts as scheduled.
    const load = jest.fn(async () => ({
      dismissed, steps: { channel: true, scheduled: !!request.mock.calls.length && status === 'scheduled' },
    }));
    request.mockResolvedValueOnce({
      ok: status !== 'failed', json: async () => ({ posts: [{ id: 'draft-1', status }] }),
    });
    const { result } = renderHook(() => ({
      spread: useDraftSpread(),
      progress: useTestProgress(key, load).data,
    }), {
      wrapper: ({ children }: any) => createElement(SWRConfig, {
        value: { provider: () => new Map(), loadingTimeout: 0 },
      }, children),
    });
    await waitFor(() => expect(result.current.progress?.steps.scheduled).toBe(false));
    act(() => result.current.spread.select('draft-1', 'Example', true));
    await act(async () => { await result.current.spread.submit(); });
    expect(load).toHaveBeenCalledTimes(reads);
    expect(result.current.progress.steps.scheduled).toBe(!dismissed && status === 'scheduled');
  });

  it('shows the workspace boundary without offering a scheduling action', async () => {
    request.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ workspaceMismatch: true, drafts: [] }),
    });
    show();
    expect((await screen.findByRole('alert')).textContent).toContain('Switch to the workspace');
    expect(screen.queryByRole('button', { name: 'Spread across the week' })).toBeNull();
    expect(request).toHaveBeenCalledTimes(1);
  });
});
