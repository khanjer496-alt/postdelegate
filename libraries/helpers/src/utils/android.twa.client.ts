'use client';

import {
  ANDROID_TWA_COOKIE,
  ANDROID_TWA_STORAGE_KEY,
  isAndroidTwaCookieHeader,
  isAndroidTwaQuery,
  isAndroidTwaReferrer,
} from './android.twa';

const cookieValue = () =>
  typeof document === 'undefined'
    ? false
    : isAndroidTwaCookieHeader(document.cookie);

const storageValue = () => {
  if (typeof window === 'undefined') {
    return false;
  }
  try {
    return window.localStorage.getItem(ANDROID_TWA_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
};

export const isAndroidTwaClient = () => {
  if (typeof window === 'undefined') {
    return false;
  }
  if (cookieValue() || storageValue()) {
    return true;
  }
  if (window.document?.documentElement?.dataset?.androidTwa === '1') {
    return true;
  }
  return (
    isAndroidTwaQuery(window.location.search) ||
    isAndroidTwaReferrer(document.referrer)
  );
};

export const persistAndroidTwa = () => {
  if (typeof window === 'undefined') {
    return false;
  }
  const detected = isAndroidTwaClient();
  if (!detected) {
    return false;
  }
  const secure = window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${ANDROID_TWA_COOKIE}=1; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
  try {
    window.localStorage.setItem(ANDROID_TWA_STORAGE_KEY, '1');
  } catch {
    // storage blocked; the cookie is enough for later requests
  }
  document.documentElement.dataset.androidTwa = '1';
  return true;
};

