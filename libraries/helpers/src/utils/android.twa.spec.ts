import {
  ANDROID_TWA_MANAGE_PLAN_MESSAGE,
  isAndroidTwaCookieHeader,
  isAndroidTwaQuery,
  isAndroidTwaReferrer,
  isAndroidTwaRequest,
} from './android.twa';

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
    expect(isAndroidTwaReferrer('')).toBe(false);
  });

  it('reads the persistence cookie', () => {
    expect(isAndroidTwaCookieHeader('pd_android_twa=1')).toBe(true);
    expect(isAndroidTwaCookieHeader('foo=bar; pd_android_twa=1; baz=1')).toBe(
      true
    );
    expect(isAndroidTwaCookieHeader('pd_android_twa=0')).toBe(false);
    expect(isAndroidTwaCookieHeader('')).toBe(false);
  });

  it('reads the cookie or client header on a request', () => {
    expect(isAndroidTwaRequest({ cookies: { pd_android_twa: '1' } })).toBe(
      true
    );
    expect(
      isAndroidTwaRequest({
        headers: { 'x-postdelegate-client': 'android-twa' },
      })
    ).toBe(true);
    expect(isAndroidTwaRequest({ cookies: {}, headers: {} })).toBe(false);
  });

  it('uses the approved manage-plan copy', () => {
    expect(ANDROID_TWA_MANAGE_PLAN_MESSAGE).toBe(
      'Manage your plan on postdelegate.com'
    );
  });
});
