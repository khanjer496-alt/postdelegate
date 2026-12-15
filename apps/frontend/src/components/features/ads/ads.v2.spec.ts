import '../../../../../../test/dom';
import React, { act } from 'react';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { AdsV2 } from './ads.v2';

const mockFetch = jest.fn();
const mockConfirm = jest.fn();
const mockMutate = jest.fn();
const mockData: Record<string, any> = {};
let mockErrorPath = '';

jest.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams('post=p1') }));
jest.mock('swr', () => ({
  __esModule: true,
  default: (path: string) => ({
    data: mockData[path], mutate: mockMutate,
    error: mockErrorPath === path ? new Error('Offline') : undefined,
  }),
}));
jest.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => mockFetch }));
jest.mock('@gitroom/react/toaster/toaster', () => ({ useToaster: () => ({ show: jest.fn() }) }));
jest.mock('@gitroom/react/helpers/delete.dialog', () => ({ deleteDialog: (...args: any[]) => mockConfirm(...args) }));
jest.mock('@gitroom/frontend/components/layout/user.context', () => ({ useUser: () => ({ role: 'ADMIN' }) }));
jest.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => (_key: string, fallback: string, options: Record<string, string> = {}) =>
    fallback.replace(/{{(\w+)}}/g, (_, key) => options[key]),
}));

const version = '2026-12-15T00:00:00.000Z';
beforeEach(() => {
  jest.clearAllMocks();
  mockErrorPath = '';
  mockData['/ads/channels'] = [{
    id: 'ch', name: 'Shop', objectives: ['engagement'],
    adAccount: {
      adAccountId: 'act_42', adsIntegrationId: 'fb1', linkVersion: 'a'.repeat(64),
      currency: 'USD', name: 'Account', owner: 'Shop LLC', payor: 'Payer', beneficiary: 'Brand',
    },
  }];
  mockData['/ads/ch/accounts'] = [{
    id: 'act_42', adsIntegrationId: 'fb1', connection: 'Page', name: 'Account',
    currency: 'USD', owner: 'Shop LLC', active: true, minDailyBudget: 100, maxDailyBudget: 50000,
  }];
  mockData['/ads/ch/posts'] = [{
    id: 'p1', releaseId: '1001_555', updatedAt: version, publishDate: version,
    content: 'A new post', objectives: ['engagement'],
  }];
  mockData['/ads/ch/boosts'] = { boosts: [] };
});
afterEach(cleanup);

const review = () => {
  const ui = render(React.createElement(AdsV2));
  const daily = ui.getByPlaceholderText('10.00');
  fireEvent.click(ui.getByLabelText('None of these'));
  fireEvent.change(daily, { target: { value: '1,000' } });
  expect((ui.getByText('Review boost') as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(daily, { target: { value: '10.00' } });
  fireEvent.click(ui.getByText('Review boost'));
  return ui;
};

it('binds the confirmation to the reviewed channel, account and post', async () => {
  const ui = review();
  expect(ui.getByText('Payer')).toBeTruthy();
  expect(ui.getByText('Brand')).toBeTruthy();
  const button = ui.getByRole('button', { name: /Confirm and boost/ });
  expect((button as HTMLButtonElement).disabled).toBe(true);
  expect(mockFetch).not.toHaveBeenCalled();
  fireEvent.click(ui.getByRole('checkbox'));
  mockFetch.mockResolvedValueOnce(Response.json({ id: 'saved' }));
  await act(async () => { fireEvent.click(button); });
  expect(mockFetch).toHaveBeenCalledTimes(1);
  expect(JSON.parse(mockFetch.mock.calls[0][1].body)).toMatchObject({
    confirmed: true, adAccountId: 'act_42', adsIntegrationId: 'fb1', linkVersion: 'a'.repeat(64),
    postId: 'p1', releaseId: '1001_555', postVersion: version, totalBudget: 7000, currency: 'USD',
  });
});

it('invalidates the confirmation when the link changes during review', () => {
  const ui = review();
  fireEvent.click(ui.getByRole('checkbox'));
  mockData['/ads/channels'][0].adAccount.linkVersion = 'b'.repeat(64);
  ui.rerender(React.createElement(AdsV2));
  expect(ui.queryByRole('button', { name: /Confirm and boost/ })).toBeNull();
  expect(mockFetch).not.toHaveBeenCalled();
});

it('shows and confirms the original account and amount, even after relinking', async () => {
  mockData['/ads/ch/boosts'] = { boosts: [{
    id: 'b1', postId: 'p1', adAccountId: 'act_9', adsIntegrationId: 'fb0',
    status: 'paused', canResume: true, maxTotal: 4000, dailyBudget: 1000,
    days: 4, countries: ['US'], endTime: '2099-01-04T00:00:00Z', version,
    currency: 'USD', spend: null,
  }] };
  const ui = render(React.createElement(AdsV2));
  expect(ui.getByText('act_9')).toBeTruthy();
  mockConfirm.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  await act(async () => { fireEvent.click(ui.getByRole('button', { name: 'Resume' })); });
  expect(mockConfirm.mock.calls[0][0]).toContain('act_9');
  expect(mockConfirm.mock.calls[0][0]).toContain('$40.00');
  expect(mockFetch).not.toHaveBeenCalled();
  mockFetch.mockResolvedValueOnce(Response.json({ active: true }));
  await act(async () => { fireEvent.click(ui.getByRole('button', { name: 'Resume' })); });
  expect(JSON.parse(mockFetch.mock.calls[0][1].body)).toEqual({
    active: true, confirmed: true, adAccountId: 'act_9', adsIntegrationId: 'fb0',
    maxTotal: 4000, currency: 'USD', version,
  });
});


it.each(['/ads/ch/boosts', '/ads/channels'])(
  'keeps Pause available on cached results when %s fails to refresh',
  async (path) => {
    mockErrorPath = path;
    mockData['/ads/ch/boosts'] = { boosts: [{
      id: 'b1', postId: 'p1', adAccountId: 'act_9', adsIntegrationId: 'fb0',
      status: 'active', canPause: true, maxTotal: 4000, dailyBudget: 1000,
      days: 4, countries: ['US'], endTime: '2099-01-04T00:00:00Z', version,
      currency: 'USD', spend: null,
    }] };
    const ui = render(React.createElement(AdsV2));
    expect(ui.getByText(/last known/i)).toBeTruthy();
    mockFetch.mockResolvedValueOnce(Response.json({ active: false }));
    await act(async () => { fireEvent.click(ui.getByRole('button', { name: 'Pause' })); });
    expect(mockFetch).toHaveBeenCalledWith('/ads/boosts/b1/status', {
      method: 'PUT', body: JSON.stringify({ active: false }),
    });
    expect(mockConfirm).not.toHaveBeenCalled();
  }
);
