import '../../../../../test/dom';
import { waitFor } from '@testing-library/react';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { SWRConfig } from 'swr';

jest.mock('@gitroom/helpers/utils/custom.fetch', () => ({
  useFetch: () => mockFetch,
}));
jest.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => (_key: string, text = _key, args: Record<string, unknown> = {}) =>
    text.replace(/{{(\w+)}}/g, (_, key) => String(args[key])),
}));
jest.mock('@gitroom/frontend/components/analytics/chart-social', () => ({
  ChartSocial: () => null,
}));
jest.mock('@gitroom/frontend/components/layout/loading', () => ({
  LoadingComponent: () => 'Loading',
}));
jest.mock(
  '@gitroom/frontend/components/platform-analytics/recent.posts',
  () => ({ RecentPosts: () => null })
);

jest.mock('next/navigation', () => ({ useRouter: () => ({}) }));
jest.mock('react-use-cookie', () => ({
  __esModule: true,
  default: (name: string, fallback: string) => {
    const React = require('react');
    return React.useState(name === 'analyticsSectionV2' ? 'channels' : fallback);
  },
}));
jest.mock('@gitroom/react/helpers/variable.context', () => ({ useVariables: () => ({}) }));
jest.mock('@gitroom/react/toaster/toaster', () => ({ useToaster: () => ({}) }));
jest.mock('@gitroom/react/form/select', () => ({ Select: () => 'Standalone selector' }));
jest.mock('@gitroom/react/form/button', () => ({ Button: () => null }));
jest.mock('@gitroom/react/helpers/image.with.fallback', () => () => null);
jest.mock('@gitroom/react/helpers/safe.image', () => () => null);
jest.mock('@gitroom/frontend/components/launches/launches.component', () => ({ SVGLine: () => null }));
jest.mock('@gitroom/frontend/components/launches/v2/ui.v2', () => ({}));
jest.mock('@gitroom/frontend/components/layout/set.timezone', () => ({}));
jest.mock('./analytics.top.posts', () => ({}));
jest.mock('./analytics.views', () => ({}));
jest.mock('./analytics.insights', () => ({}));
jest.mock('./analytics.reports', () => ({}));
jest.mock('./analytics.trends', () => ({
  ChannelHistory: ({ days }: { days: number }) => `History for ${days} days`,
}));
jest.mock('./analytics.ui', () => ({
  RANGES: [7, 30, 90],
  useCsvDownload: () => mockCsv,
}));

import { AnalyticsV2 } from '../features/analytics-v2/analytics.v2';
import { RenderAnalytics } from './render.analytics';

const mockCsv = jest.fn();

const mockFetch = jest.fn();
const integration = {
  id: 'synthetic-id',
  identifier: 'instagram-standalone',
} as any;
let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  mockFetch.mockReset();
  mockCsv.mockReset();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

async function render(channel = integration) {
  await act(async () => {
    root.render(
      React.createElement(
        SWRConfig,
        {
          value: {
            provider: () => new Map(),
            shouldRetryOnError: false,
            dedupingInterval: 0,
          },
        },
        React.createElement(RenderAnalytics, { integration: channel, date: 7 })
      )
    );
  });
}

it.each(['http', 'network', 'malformed', 'json'])(
  'shows a curated unavailable state for %s failure, never empty-data or raw text',
  async (failure) => {
    if (failure === 'network')
      mockFetch.mockRejectedValue(new Error('SYNTHETIC_SECRET'));
    else
      mockFetch.mockResolvedValue({
        ok: failure !== 'http',
        json: async () => {
          if (failure === 'json') throw new Error('SYNTHETIC_SECRET');
          return { message: 'SYNTHETIC_SECRET' };
        },
      });
    await render();
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(
      'Analytics are temporarily unavailable. Try again later.'
    );
    expect(container.textContent).not.toContain('SYNTHETIC_SECRET');
    expect(container.textContent).not.toContain('Refresh Channel');
    expect(container.textContent).not.toContain('Loading');
  }
);

it('shows a finite insights total on the card and keeps a real zero', async () => {
  mockFetch.mockResolvedValue({
    ok: true,
    json: async () => [
      { label: 'Reach', data: [{ total: 12, date: '2026-11-09' }] },
      { label: 'Likes', data: [{ total: 0, date: '2026-11-09' }] },
      {
        label: 'Views',
        data: [
          { total: '4', date: '2026-11-08' },
          { total: '8', date: '2026-11-09' },
        ],
      },
    ],
  });
  await render();
  const card = (label: string) =>
    [...container.querySelectorAll('.group')].find((node) =>
      node.textContent?.includes(label)
    )?.textContent;
  expect(card('Reach')).toContain('12');
  expect(card('Likes')).toContain('0');
  expect(card('Likes')).not.toContain('12');
  expect(card('Views')).toContain('12');
  expect(card('Views')).not.toContain('48');
  expect(container.textContent).not.toContain('SYNTHETIC_TOKEN');
  expect(container.querySelector('[role="alert"]')).toBeNull();
});

it('renders successful partial metric data', async () => {
  mockFetch.mockResolvedValue({
    ok: true,
    json: async () => [
      { label: 'Likes', data: [{ total: 2, date: '2026-11-09' }] },
    ],
  });
  await render();
  expect(container.textContent).toContain('Likes');
  expect(container.textContent).toContain('2');
  expect(container.querySelector('[role="alert"]')).toBeNull();
});

it.each([
  { data: [] },
  { data: [{ label: 'Missing', average: true }] },
  { data: [{ label: 'Missing', data: [{ total: null }] }] },
])('renders missing measurements without a zero or reconnect prompt', async ({ data }) => {
  mockFetch.mockResolvedValue({ ok: true, json: async () => data });
  await render();
  expect(container.textContent).toContain('No measurements for the last 7 days');
  expect(container.textContent).not.toContain('Refresh Channel');
  expect(container.querySelector('[role="alert"]')).toBeNull();
});

it('shows weighted averages with their units and dates lifetime snapshots', async () => {
  mockFetch.mockResolvedValue({
    ok: true,
    json: async () => [
      { label: 'Duration', average: true, unit: 'seconds', rangeAverage: 90,
        data: [{ total: 100 }, { total: 50 }] },
      { label: 'Percentage', average: true, unit: 'percent', rangeAverage: 45,
        data: [{ total: 50 }, { total: 25 }] },
      { label: 'Views', snapshot: { date: '2026-12-11', posts: 2 },
        data: [{ total: 123 }] },
    ],
  });
  await render();
  expect(container.textContent).toContain('1:30');
  expect(container.textContent).toContain('45%');
  expect(container.textContent).toContain('Lifetime total for the latest 2 public videos as of 2026-12-11');
});

it('offers a refresh when the channel explicitly requires it', async () => {
  mockFetch.mockResolvedValue({ ok: true, json: async () => [] });
  await render({ ...integration, refreshNeeded: true });
  expect(container.textContent).toContain('Refresh Channel');
  expect(container.querySelector('[role="alert"]')).toBeNull();
});

async function showChannels(identifier: string) {
  mockFetch.mockImplementation(async (url: string) => ({
    ok: true,
    json: async () => url === '/integrations/list'
      ? { integrations: [{ ...integration, identifier, name: 'Example' }] }
      : [],
  }));
  await act(async () => {
    root.render(React.createElement(
      SWRConfig,
      { value: { provider: () => new Map(), dedupingInterval: 0 } },
      React.createElement(AnalyticsV2)
    ));
  });
  await waitFor(() =>
    expect(mockFetch).toHaveBeenCalledWith('/analytics/synthetic-id?date=30')
  );
}

const clickButton = async (text: string) => {
  const button = [...container.querySelectorAll('button')].find((b) => b.textContent === text);
  await act(async () => { button!.click(); });
};

it('keeps the dashboard heading, history, channel and CSV on one range', async () => {
  await showChannels('youtube');
  expect(container.textContent).not.toContain('Standalone selector');
  expect(mockFetch).toHaveBeenCalledWith('/analytics/synthetic-id?date=30');
  for (const days of [7, 30, 90]) {
    await clickButton(`${days} days`);
    expect(container.textContent).toContain(`last ${days} days`);
    expect(container.textContent).toContain(`History for ${days} days`);
    await waitFor(() =>
      expect(container.textContent).toContain(`No measurements for the last ${days} days`)
    );
    await waitFor(() =>
      expect(mockFetch).toHaveBeenCalledWith(`/analytics/synthetic-id?date=${days}`)
    );
    await clickButton('Export CSV');
    expect(mockCsv).toHaveBeenLastCalledWith(
      `/analytics/export/daily?days=${days}`, `daily-metrics-${days}d.csv`
    );
  }
});

it('explains unsupported periods instead of substituting a seven-day report', async () => {
  await showChannels('instagram-standalone');
  mockFetch.mockClear();
  await clickButton('90 days');
  expect(container.textContent).toContain('7 Days, 30 Days');
  expect(container.textContent).toContain('History for 90 days');
  expect(mockFetch).not.toHaveBeenCalledWith('/analytics/synthetic-id?date=7');
  expect(mockFetch).not.toHaveBeenCalledWith('/analytics/synthetic-id?date=90');
});
