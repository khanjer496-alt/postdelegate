function authorizationDestination(value: string, endpoint: string) {
  try {
    const url = new URL(value);
    if (
      url.origin + url.pathname === endpoint &&
      !url.username &&
      !url.password &&
      !url.hash
    ) {
      return url.href;
    }
  } catch {
    // A backend error body is not an OAuth destination.
  }
  return null;
}

export const googleAuthorizationDestination = (value: string) =>
  authorizationDestination(
    value,
    'https://accounts.google.com/o/oauth2/v2/auth'
  );

export const appleAuthorizationDestination = (value: string) =>
  authorizationDestination(value, 'https://appleid.apple.com/auth/authorize');
