import {
  ANDROID_TWA_MANAGE_PLAN_MESSAGE,
  isAndroidTwaQuery,
  isAndroidTwaReferrer,
  isAndroidTwaRequest,
} from './android.twa';

import { androidTwaRequestHeaders, persistAndroidTwa } from './android.twa.client';

describe('android TWA detection', () => {
  it('recognises the launch query', () => {
    expect(isAndroidTwaQuery('?source=android-twa')).toBe(true);
    expect(isAndroidTwaQuery('source=android-twa&x=1')).toBe(true);
    expect(isAndroidTwaQuery(new URLSearchParams('source=android-twa'))).toBe(
      true
    );
    expect(isAndroidTwaQuery('?source=web')).toBe(false);
    expect(isAndroidTwaQuery('')).toBe(false);
  });

  it('recognises the Android app referrer', () => {
    expect(
      isAndroidTwaReferrer('android-app://com.postdelegate.app')
    ).toBe(true);
    expect(
      isAndroidTwaReferrer('android-app://com.postdelegate.app/')
    ).toBe(true);
    expect(isAndroidTwaReferrer('https://app.postdelegate.com/')).toBe(false);
    expect(isAndroidTwaReferrer('android-app://com.postdelegate.app.other')).toBe(
      false
    );
    expect(isAndroidTwaReferrer('android-app://other@com.postdelegate.app')).toBe(
      false
    );
    expect(isAndroidTwaReferrer('')).toBe(false);
  });

  it('does not use the old shared cookie to identify Android API requests', () => {
    const regularChrome = { cookies: { pd_android_twa: '1' }, headers: {} };
    expect(isAndroidTwaRequest(regularChrome)).toBe(false);
    expect(
      isAndroidTwaRequest({
        headers: { 'x-postdelegate-client': 'android-twa' },
      })
    ).toBe(true);
  });

  it('retains the Android marker in the same tab and isolates a second tab', () => {
    const androidTab = new Map<string, string>();
    const chromeTab = new Map<string, string>();
    const clearLegacy = jest.fn();
    const open = (search: string, session: Map<string, string>) => {
      Object.defineProperty(globalThis, 'window', {
        configurable: true,
        value: {
          location: { search },
          document: { referrer: '', cookie: 'pd_android_twa=1' },
          localStorage: { getItem: () => '1', removeItem: clearLegacy },
          sessionStorage: {
            getItem: (key: string) => session.get(key),
            setItem: (key: string, value: string) => session.set(key, value),
          },
        },
      });
    };
    try {
      open('?source=android-twa', androidTab);
      expect(persistAndroidTwa()).toBe(true);
      expect(clearLegacy).toHaveBeenCalledWith('pd_android_twa');
      open('', androidTab);
      expect(androidTwaRequestHeaders()).toEqual({
        'x-postdelegate-client': 'android-twa',
      });
      open('', chromeTab);
      expect(persistAndroidTwa()).toBe(false);
      expect(androidTwaRequestHeaders()).toEqual({});
    } finally {
      Reflect.deleteProperty(globalThis, 'window');
    }
  });

  it('uses the approved manage-plan copy', () => {
    expect(ANDROID_TWA_MANAGE_PLAN_MESSAGE).toBe(
      'Manage your plan on postdelegate.com'
    );
  });
});
