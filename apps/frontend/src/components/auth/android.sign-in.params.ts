export const ANDROID_SIGN_IN_PATH = '/android/sign-in';
export const ANDROID_CALLBACK_PATH = '/android/callback';

export const isAndroidSignInValue = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);

export const androidSignInReturnPath = (challenge: string, state: string) =>
  `${ANDROID_SIGN_IN_PATH}?${new URLSearchParams({
    challenge,
    state,
  }).toString()}`;

export function validatedAndroidSignInReturnPath(value: string | null) {
  if (!value?.startsWith(`${ANDROID_SIGN_IN_PATH}?`) || value.includes('#')) {
    return undefined;
  }
  const params = new URLSearchParams(
    value.slice(ANDROID_SIGN_IN_PATH.length + 1)
  );
  const challenge = params.get('challenge');
  const state = params.get('state');
  if (
    params.size !== 2 ||
    !isAndroidSignInValue(challenge) ||
    !isAndroidSignInValue(state)
  ) {
    return undefined;
  }
  return androidSignInReturnPath(challenge, state);
}
