import {
  ANDROID_TWA_HEADER,
  ANDROID_TWA_HEADER_VALUE,
  isAndroidTwaQuery,
  isAndroidTwaReferrer,
} from './android.twa';

const storageKey = 'pd_android_twa';
const androidDocuments = new WeakSet<Document>();

export const isAndroidTwaClient = () => {
  if (typeof window === 'undefined') {
    return false;
  }
  if (
    androidDocuments.has(window.document) ||
    isAndroidTwaQuery(window.location.search) ||
    isAndroidTwaReferrer(window.document.referrer)
  ) {
    return true;
  }

  try {
    return window.sessionStorage.getItem(storageKey) === '1';
  } catch {
    return false;
  }
};

export const persistAndroidTwa = () => {
  if (typeof window === 'undefined') {
    return false;
  }

  const androidTwa = isAndroidTwaClient();

  // Remove markers written by earlier builds. The TWA and regular Chrome
  // share cookies and localStorage, but sessionStorage stays in this tab.
  if (
    window.document.cookie
      .split(';')
      .some((cookie) => cookie.trim().startsWith(`${storageKey}=`))
  ) {
    window.document.cookie = `${storageKey}=; Path=/; Max-Age=0`;
  }
  try {
    window.localStorage.removeItem(storageKey);
  } catch {
    // Storage can be disabled.
  }

  if (androidTwa) {
    androidDocuments.add(window.document);
    try {
      window.sessionStorage.setItem(storageKey, '1');
    } catch {
      // The launch URL and Android referrer still identify the opening page.
    }
  }

  return androidTwa;
};

export const androidTwaRequestHeaders = (): Record<string, string> =>
  isAndroidTwaClient() ? { [ANDROID_TWA_HEADER]: ANDROID_TWA_HEADER_VALUE } : {};
