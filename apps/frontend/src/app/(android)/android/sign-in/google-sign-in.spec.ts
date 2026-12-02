import { googleAuthorizationDestination } from './google-sign-in';

it('accepts only the configured Google HTTPS authorization destination', () => {
  const expected = 'https://accounts.google.com/o/oauth2/v2/auth?response_type=code';
  expect(googleAuthorizationDestination(expected)).toBe(expected);
  for (const value of [
    'http://accounts.google.com/o/oauth2/v2/auth',
    'https://accounts.google.com.example.invalid/o/oauth2/v2/auth',
    'https://accounts.google.com@other.example.invalid/o/oauth2/v2/auth',
    'https://user@accounts.google.com/o/oauth2/v2/auth',
    'https://accounts.google.com/o/oauth2/v2/token',
    'https://accounts.google.com/o/oauth2/v2/auth#fragment',
    'Backend error',
  ]) {
    expect(googleAuthorizationDestination(value)).toBeNull();
  }
});
