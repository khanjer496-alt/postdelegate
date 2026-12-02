'use client';

import { useRef, useState } from 'react';
import {
  ANDROID_CALLBACK_PATH,
  isAndroidSignInValue,
} from '@gitroom/frontend/components/auth/android.sign-in.params';

const primaryAction =
  'flex min-h-[44px] items-center justify-center rounded-[8px] bg-btnCta px-4 py-2 text-center font-semibold text-btnCtaText hover:bg-btnCtaHover focus-visible:ring-2 focus-visible:ring-btnPrimary disabled:opacity-50';

export function AndroidSignInApproval({
  challenge,
  state,
  account,
  accountId,
}: {
  challenge: string;
  state: string;
  account: string;
  accountId: string;
}) {
  const inFlight = useRef(false);
  const [pending, setPending] = useState(false);
  const [cancelled, setCancelled] = useState(false);
  const [error, setError] = useState<'approval' | 'account' | null>(null);
  const [callback, setCallback] = useState('');

  async function approve() {
    if (
      inFlight.current ||
      cancelled ||
      callback ||
      error === 'account' ||
      !accountId.trim()
    )
      return;
    inFlight.current = true;
    setPending(true);
    setError(null);
    try {
      const response = await fetch('/api/auth/android/authorize', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ challenge, state, accountId }),
      });
      if (response.status === 409) {
        setError('account');
        return;
      }
      const result = response.ok ? await response.json() : null;
      if (!isAndroidSignInValue(result?.code)) {
        setError('approval');
        return;
      }

      setCallback(
        ANDROID_CALLBACK_PATH +
          '#' +
          new URLSearchParams({ code: result.code, state }).toString()
      );
    } catch {
      setError('approval');
    } finally {
      setPending(false);
      inFlight.current = false;
    }
  }

  if (cancelled) {
    return (
      <>
        <h1 className="text-2xl font-semibold">Sign-in cancelled</h1>
        <p className="text-textItemBlur">
          You can close this tab and return to PostDelegate.
        </p>
      </>
    );
  }

  if (callback) {
    return (
      <>
        <h1 className="text-2xl font-semibold">Continue on Android</h1>
        <p role="status" className="text-textItemBlur">
          You approved this sign-in. Open the Android app to finish.
        </p>
        <a
          className={primaryAction}
          href={callback}
          referrerPolicy="no-referrer"
        >
          Open PostDelegate
        </a>
      </>
    );
  }

  return (
    <>
      <div className="flex flex-col gap-3">
        <h1 className="text-2xl font-semibold">
          Sign in to PostDelegate on Android
        </h1>
        <p className="text-textItemBlur">
          The Android app will use this account.
        </p>
        <p className="rounded-[8px] bg-newBgLineColor p-3 [overflow-wrap:anywhere]">
          {account}
        </p>
      </div>
      {error && (
        <p role="alert" className="text-textItemBlur">
          {error === 'account'
            ? 'Your browser account changed. Reload to confirm the account you want to use.'
            : 'Couldn’t approve this sign-in. Try again or start a fresh request in the Android app.'}
        </p>
      )}
      <div className="flex flex-col gap-2">
        {error === 'account' ? (
          <button
            type="button"
            className={primaryAction}
            onClick={() => window.location.reload()}
          >
            Reload account
          </button>
        ) : (
          <button
            type="button"
            className={primaryAction}
            disabled={pending}
            onClick={() => void approve()}
          >
            {pending ? 'Approving…' : 'Approve sign-in'}
          </button>
        )}
        <button
          type="button"
          className="min-h-[44px] rounded-[8px] px-4 py-2 text-center font-medium text-textItemBlur hover:bg-boxHover focus-visible:ring-2 focus-visible:ring-btnPrimary disabled:opacity-50"
          disabled={pending}
          onClick={() => setCancelled(true)}
        >
          Cancel
        </button>
      </div>
    </>
  );
}
