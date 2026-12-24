import { ANDROID_NATIVE_HEADER_VALUE, ANDROID_TWA_HEADER } from './android.twa';

export const NATIVE_CLIENT = {
  ios: 'ios-native',
  android: ANDROID_NATIVE_HEADER_VALUE,
} as const;
export type NativePlatform = keyof typeof NATIVE_CLIENT;
export const CLIENT_HEADER = ANDROID_TWA_HEADER;
export const isIOSAppRequest = (req?: { headers?: Record<string, unknown> }) =>
  req?.headers?.[CLIENT_HEADER] === NATIVE_CLIENT.ios;

export const NATIVE_PROOF = /^[A-Za-z0-9_-]{43}$/;
export const isNativeProof = (value: unknown): value is string =>
  typeof value === 'string' && NATIVE_PROOF.test(value);
export const IOS_SIGN_IN_PATH = '/ios/sign-in';
export const IOS_ACTIVATE_PATH = '/ios/activate';
export type IOSProvider = 'google' | 'apple';

export const isIOSOAuthState = (
  provider: IOSProvider,
  state: unknown
): state is string =>
  typeof state === 'string' &&
  state.startsWith(`login-ios-${provider}-`) &&
  /^login-ios-(google|apple)-[a-zA-Z0-9]{16}$/.test(state);

// Only the provider code and state cross the existing website callback.
// Never forward return URLs, acquisition data or other query parameters.
export function iosOAuthCallback(
  provider: IOSProvider,
  state: string,
  code?: string | null
) {
  const params = new URLSearchParams({ provider, state });
  if (code && typeof code === 'string') params.set('code', code);
  return `${IOS_SIGN_IN_PATH}?${params}`;
}
