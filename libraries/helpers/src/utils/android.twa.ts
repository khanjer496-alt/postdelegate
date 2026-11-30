export const ANDROID_TWA_QUERY = 'source';
export const ANDROID_TWA_QUERY_VALUE = 'android-twa';
export const ANDROID_TWA_COOKIE = 'pd_android_twa';
export const ANDROID_TWA_STORAGE_KEY = 'pd_android_twa';
export const ANDROID_TWA_HEADER = 'x-postdelegate-client';
export const ANDROID_TWA_HEADER_VALUE = 'android-twa';
export const ANDROID_TWA_PACKAGE = 'com.postdelegate.app';
export const ANDROID_TWA_REFERRER_PREFIX = `android-app://${ANDROID_TWA_PACKAGE}`;
export const ANDROID_TWA_MANAGE_PLAN_MESSAGE =
  'Manage your plan on postdelegate.com';

export const isAndroidTwaQuery = (
  search: string | Pick<URLSearchParams, 'get'>
) => {
  const params =
    typeof search === 'string'
      ? new URLSearchParams(search.startsWith('?') ? search.slice(1) : search)
      : search;
  return params.get(ANDROID_TWA_QUERY) === ANDROID_TWA_QUERY_VALUE;
};

export const isAndroidTwaReferrer = (referrer: string | undefined | null) =>
  !!referrer &&
  referrer.toLowerCase().startsWith(ANDROID_TWA_REFERRER_PREFIX.toLowerCase());

export const isAndroidTwaCookieHeader = (cookieHeader: string | undefined) => {
  if (!cookieHeader) {
    return false;
  }
  return cookieHeader.split(';').some((part) => {
    const trimmed = part.trim();
    const eq = trimmed.indexOf('=');
    if (eq < 0) {
      return false;
    }
    return (
      trimmed.slice(0, eq) === ANDROID_TWA_COOKIE &&
      trimmed.slice(eq + 1) === '1'
    );
  });
};

export const isAndroidTwaRequest = (req: {
  cookies?: Record<string, string | undefined>;
  headers?: Record<string, unknown>;
}) => {
  if (req.cookies?.[ANDROID_TWA_COOKIE] === '1') {
    return true;
  }
  const headers = req.headers || {};
  const raw =
    headers[ANDROID_TWA_HEADER] ??
    headers[ANDROID_TWA_HEADER.toLowerCase()] ??
    headers['X-PostDelegate-Client'];
  const value = Array.isArray(raw) ? raw[0] : raw;
  return String(value || '').toLowerCase() === ANDROID_TWA_HEADER_VALUE;
};

export const androidTwaRequestHeaders = (): Record<string, string> => {
  if (typeof document === 'undefined') {
    return {};
  }
  let fromStorage = false;
  try {
    fromStorage =
      typeof localStorage !== 'undefined' &&
      localStorage.getItem(ANDROID_TWA_STORAGE_KEY) === '1';
  } catch {
    fromStorage = false;
  }
  if (!isAndroidTwaCookieHeader(document.cookie) && !fromStorage) {
    return {};
  }
  return { [ANDROID_TWA_HEADER]: ANDROID_TWA_HEADER_VALUE };
};
