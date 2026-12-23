import { internalFetch } from '@gitroom/helpers/utils/internal.fetch';
import {
  androidSignInReturnPath,
  isAndroidSignInValue,
} from '@gitroom/frontend/components/auth/android.sign-in.params';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { NativeSignInApproval } from '@gitroom/frontend/components/auth/native.sign-in.approval';
import { AndroidGoogleSignIn } from './google-sign-in';

export const dynamic = 'force-dynamic';

export default async function AndroidSignInPage({
  searchParams,
}: {
  searchParams: Promise<{
    challenge?: string | string[];
    state?: string | string[];
    provider?: string | string[];
  }>;
}) {
  const { challenge, state, provider } = await searchParams;
  if (!isAndroidSignInValue(challenge) || !isAndroidSignInValue(state)) {
    return (
      <>
        <h1 className="text-2xl font-semibold">Start sign-in on Android</h1>
        <p className="text-textItemBlur">
          Open the PostDelegate Android app and start a fresh sign-in request.
        </p>
      </>
    );
  }

  if (provider === 'google') {
    return (
      <AndroidGoogleSignIn
        returnPath={androidSignInReturnPath(challenge, state)}
        hasBrowserSession={(await cookies()).has('auth')}
      />
    );
  }

  const response = await internalFetch('/user/self').catch(() => null);
  if (response?.status === 401) {
    const returnUrl = androidSignInReturnPath(challenge, state);
    const cookie = (await cookies()).get('auth')?.value;
    const path = cookie ? '/auth/logout' : '/auth/login';
    redirect(path + '?' + new URLSearchParams({ returnUrl }).toString());
  }
  const user = response?.ok ? await response.json().catch((): null => null) : null;
  const account =
    typeof user?.email === 'string' && user.email.trim()
      ? user.email
      : typeof user?.name === 'string' && user.name.trim()
      ? user.name
      : '';

  if (!account || typeof user?.id !== 'string' || !user.id.trim()) {
    return (
      <>
        <h1 className="text-2xl font-semibold">
          Couldn’t confirm your account
        </h1>
        <p className="text-textItemBlur">
          Reload this page or start a fresh sign-in request from the Android
          app.
        </p>
      </>
    );
  }

  return (
    <NativeSignInApproval
      platform="android"
      challenge={challenge}
      state={state}
      account={account}
      accountId={user.id}
    />
  );
}
