import {
  CLIENT_HEADER,
  IOSProvider,
  isIOSOAuthState,
  isNativeProof,
  NATIVE_CLIENT,
} from '@gitroom/helpers/utils/native.auth';
import {
  appleAuthorizationDestination,
  googleAuthorizationDestination,
} from './provider.destination';

const proofKey = 'postdelegate.ios.sign-in';
const lifetime = 10 * 60 * 1000;
type Proof = { challenge: string; state: string };

export type IOSSignIn =
  | { step: 'redirect'; destination: string }
  | { step: 'signup'; proof: Proof; provider: IOSProvider; token: string }
  | { step: 'approve'; proof: Proof; account: string; accountId: string };

export class SignInError extends Error {}

// This flow intentionally ignores the web app's onboarding and reload headers.
function request(
  path: string,
  body?: object,
  credentials: RequestCredentials = 'same-origin'
) {
  return fetch('/api' + path, {
    method: body ? 'POST' : 'GET',
    headers: {
      [CLIENT_HEADER]: NATIVE_CLIENT.ios,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    credentials,
    cache: 'no-store',
    referrerPolicy: 'no-referrer',
    redirect: 'error',
  });
}

async function read(response: Response) {
  if (response.ok) return response.json();
  if (response.status === 429) {
    throw new SignInError(
      'Too many attempts. Wait a few minutes and try again.'
    );
  }
  if (response.status === 400) {
    const error = await response.text();
    if (error.includes('already has a PostDelegate account')) {
      throw new SignInError(
        'This email already has a PostDelegate account. Sign in with your email and password in the app.'
      );
    }
    if (error.includes('Registration is disabled')) {
      throw new SignInError('New accounts are unavailable right now.');
    }
  }
  throw new Error();
}

async function loadAccount(proof: Proof): Promise<IOSSignIn> {
  const user = await read(await request('/user/self'));
  const account = [user?.email, user?.name].find(
    (value) => typeof value === 'string' && value.trim()
  );
  if (!account || typeof user?.id !== 'string' || !user.id.trim())
    throw new Error();
  return { step: 'approve', proof, account, accountId: user.id };
}

export async function iosSignIn(params: URLSearchParams): Promise<IOSSignIn> {
  const provider = params.get('provider');
  const state = params.get('state');
  const challenge = params.get('challenge');
  if (provider !== 'apple' && provider !== 'google') throw new Error();

  if (params.size === 3 && isNativeProof(state) && isNativeProof(challenge)) {
    const response = await request('/auth/oauth/' + provider.toUpperCase());
    if (!response.ok) throw new Error();
    const destination = (
      provider === 'apple'
        ? appleAuthorizationDestination
        : googleAuthorizationDestination
    )(await response.text());
    if (!destination) throw new Error();
    const query = new URL(destination).searchParams;
    const oauthState = query.get('state');
    const callback =
      provider === 'apple'
        ? '/api/auth/oauth/apple/redirect'
        : '/integrations/social/youtube';
    if (
      !isIOSOAuthState(provider, oauthState) ||
      query.getAll('state').length !== 1 ||
      query.getAll('redirect_uri').length !== 1 ||
      query.get('redirect_uri') !== window.location.origin + callback
    )
      throw new Error();

    // Only this tab can resume this request. The provider receives neither
    // the native state nor its challenge. The verifier stays on the phone.
    window.sessionStorage.setItem(
      proofKey,
      JSON.stringify({
        state,
        challenge,
        oauthState,
        expires: Date.now() + lifetime,
      })
    );
    return { step: 'redirect', destination };
  }

  if (!isIOSOAuthState(provider, state)) throw new Error();
  const pending = JSON.parse(window.sessionStorage.getItem(proofKey) || 'null');
  if (pending?.oauthState !== state) throw new Error();
  window.sessionStorage.removeItem(proofKey);
  if (
    !isNativeProof(pending.state) ||
    !isNativeProof(pending.challenge) ||
    !Number.isFinite(pending.expires) ||
    Date.now() >= pending.expires
  )
    throw new Error();

  const code = params.get('code');
  if (!code)
    throw new SignInError(
      'Sign-in cancelled. Return to PostDelegate to try again.'
    );
  if (params.size !== 3) throw new Error();
  const proof = { state: pending.state, challenge: pending.challenge };
  const result = await read(
    await request(`/auth/oauth/${provider.toUpperCase()}/exists`, {
      code,
      state,
    })
  );
  if (result?.login === true) return loadAccount(proof);
  if (typeof result?.token !== 'string' || !result.token) throw new Error();
  return { step: 'signup', proof, provider, token: result.token };
}

export async function iosRegister(
  signup: Extract<IOSSignIn, { step: 'signup' }>,
  company: string
): Promise<IOSSignIn> {
  const result = await read(
    await request('/auth/register', {
      provider: signup.provider.toUpperCase(),
      providerToken: signup.token,
      company: company.trim(),
    })
  );
  if (result?.register !== true) throw new Error();
  return loadAccount(signup.proof);
}

export async function iosActivate(code: string) {
  const result = await read(await request('/auth/activate', { code }, 'omit'));
  return result?.can === true || result?.reason === 'activated';
}
