import '../../../../../../../test/dom';
import React, { act } from 'react';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { WhatsappProvider } from './whatsapp.provider';

jest.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => (_key: string, fallback: string) => fallback,
}));

const launch = { state: 'sample-state', appId: 'example', configId: 'example-config', version: 'v1' };
const signup = (onComplete = jest.fn()) =>
  render(React.createElement(WhatsappProvider, { nonce: JSON.stringify(launch), onComplete }));

const sdk = () => document.querySelector<HTMLScriptElement>('script[src*="connect.facebook.net"]')!;
const completed = () => {
  window.dispatchEvent(new window.MessageEvent('message', {
    origin: 'https://www.facebook.com',
    data: {
      type: 'WA_EMBEDDED_SIGNUP', event: 'FINISH',
      data: { waba_id: '111', phone_number_id: '222' },
    },
  }));
};

afterEach(() => {
  cleanup();
  jest.useRealTimers();
  delete window.FB;
  sdk()?.remove();
});

it('retries a blocked SDK without enabling automatic events or opening a login until clicked', async () => {
  const ui = signup();
  const failed = sdk();
  expect(failed).toBeTruthy();
  await act(async () => { fireEvent.error(failed); });
  expect(ui.getByRole('alert').textContent).toMatch(/could not be opened/);
  fireEvent.click(ui.getByText('Try again'));
  expect(sdk()).not.toBe(failed);
  window.FB = { init: jest.fn(), login: jest.fn() };
  await act(async () => { fireEvent.load(sdk()); });
  expect(window.FB.init).toHaveBeenCalledWith(expect.objectContaining({ autoLogAppEvents: false }));
  expect(window.FB.login).not.toHaveBeenCalled();
  fireEvent.click(ui.getByText('Continue with Meta'));
  expect(window.FB.login).toHaveBeenCalledTimes(1);
});

it('unlocks signup when the browser refuses to store the completed handoff', async () => {
  window.FB = { init: jest.fn(), login: jest.fn() };
  const handoff = jest.fn(() => false);
  const ui = signup(handoff);
  await act(async () => {});
  fireEvent.click(ui.getByText('Continue with Meta'));
  completed();
  act(() => { window.FB.login.mock.calls[0][0]({ authResponse: { code: 'sample-code' } }); });
  expect(handoff).toHaveBeenCalledTimes(1);
  expect(ui.getByRole('alert')).toBeTruthy();
  expect((ui.getByRole('button') as HTMLButtonElement).disabled).toBe(false);
});

it('ignores a late callback when the user closed signup', async () => {
  window.FB = { init: jest.fn(), login: jest.fn() };
  const handoff = jest.fn();
  const ui = signup(handoff);
  await act(async () => {});
  fireEvent.click(ui.getByText('Continue with Meta'));
  const callback = window.FB.login.mock.calls[0][0];
  completed();
  ui.unmount();
  callback({ authResponse: { code: 'sample-code' } });
  expect(handoff).not.toHaveBeenCalled();
});

it('recovers if the popup never answers and ignores that attempt on retry', async () => {
  jest.useFakeTimers();
  window.FB = { init: jest.fn(), login: jest.fn() };
  const handoff = jest.fn();
  const ui = signup(handoff);
  await act(async () => {});
  fireEvent.click(ui.getByText('Continue with Meta'));
  act(() => { jest.advanceTimersByTime(120000); });
  fireEvent.click(ui.getByText('Continue with Meta'));
  completed();
  act(() => { window.FB.login.mock.calls[0][0]({ authResponse: { code: 'stale' } }); });
  expect(handoff).not.toHaveBeenCalled();
  act(() => { window.FB.login.mock.calls[1][0]({ authResponse: { code: 'current' } }); });
  expect(handoff).toHaveBeenCalledTimes(1);
  expect(handoff.mock.calls[0][1]).toBe('sample-state');
});
