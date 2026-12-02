export const ANDROID_TWA_QUERY = 'source';
export const ANDROID_TWA_QUERY_VALUE = 'android-twa';
export const ANDROID_TWA_HEADER = 'x-postdelegate-client';
export const ANDROID_TWA_HEADER_VALUE = 'android-twa';
export const ANDROID_NATIVE_HEADER_VALUE = 'android-native';
export const ANDROID_TWA_PACKAGE = 'com.postdelegate.app';
export const ANDROID_TWA_MANAGE_PLAN_MESSAGE =
  'Manage your plan on postdelegate.com';

export const isAndroidTwaQuery = (
  search: string | Pick<URLSearchParams, 'get'>
) => {
  const params =
    typeof search === 'string' ? new URLSearchParams(search) : search;
  return params.get(ANDROID_TWA_QUERY) === ANDROID_TWA_QUERY_VALUE;
};

export const isAndroidTwaReferrer = (referrer: string | undefined | null) => {
  if (!referrer) {
    return false;
  }
  try {
    const url = new URL(referrer);
    return (
      url.protocol === 'android-app:' &&
      url.host.toLowerCase() === ANDROID_TWA_PACKAGE &&
      !url.username &&
      !url.password
    );
  } catch {
    return false;
  }
};

type AndroidClientRequest = { headers?: Record<string, unknown> };

export const isAndroidTwaRequest = (req: AndroidClientRequest) =>
  req.headers?.[ANDROID_TWA_HEADER] === ANDROID_TWA_HEADER_VALUE;

export const isAndroidAppRequest = (req: AndroidClientRequest) =>
  isAndroidTwaRequest(req) ||
  req.headers?.[ANDROID_TWA_HEADER] === ANDROID_NATIVE_HEADER_VALUE;
