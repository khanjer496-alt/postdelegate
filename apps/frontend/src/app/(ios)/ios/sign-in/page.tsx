'use client';

import { useEffect, useRef, useState } from 'react';
import { IOS_SIGN_IN_PATH } from '@gitroom/helpers/utils/native.auth';
import {
  IOSSignIn,
  iosSignIn,
  iosRegister,
  SignInError,
} from '@gitroom/frontend/components/auth/ios.sign-in';
import {
  NativeSignInApproval,
  primaryAction,
} from '@gitroom/frontend/components/auth/native.sign-in.approval';

export default function IOSSignInPage() {
  const started = useRef(false);
  const [flow, setFlow] = useState<IOSSignIn>();
  const [error, setError] = useState('');
  const [company, setCompany] = useState('');
  const [pending, setPending] = useState(false);

  function failed(reason: unknown) {
    setFlow(undefined);
    setError(
      reason instanceof SignInError
        ? reason.message
        : 'Close this window and start sign-in again in the PostDelegate app.'
    );
  }

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const params = new URLSearchParams(window.location.search);
    window.history.replaceState(null, '', IOS_SIGN_IN_PATH);
    iosSignIn(params)
      .then((result) => {
        if (result.step === 'redirect')
          window.location.replace(result.destination);
        else setFlow(result);
      })
      .catch(failed);
  }, []);

  if (error) return <p role="alert">{error}</p>;
  if (!flow) return <p role="status">Checking your sign-in…</p>;
  if (flow.step === 'approve') {
    return (
      <NativeSignInApproval
        platform="ios"
        {...flow.proof}
        account={flow.account}
        accountId={flow.accountId}
      />
    );
  }
  if (flow.step !== 'signup') return null;
  const valid = Array.from(company.trim()).length >= 3;
  return (
    <form
      method="post"
      action={IOS_SIGN_IN_PATH}
      className="flex flex-col gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        if (pending || !valid) return;
        setPending(true);
        iosRegister(flow, company).then(setFlow).catch(failed);
      }}
    >
      <h1 className="text-2xl font-semibold">
        Create your PostDelegate account
      </h1>
      <label className="flex flex-col gap-2">
        Workspace name
        <input
          className="min-h-[48px] rounded-lg border border-newBorder bg-newBgLineColor p-3 text-base"
          type="text"
          required
          minLength={3}
          maxLength={128}
          autoComplete="organization"
          placeholder="Your name or company"
          value={company}
          onChange={(event) => setCompany(event.target.value)}
        />
        <span className="text-sm text-textItemBlur">
          Use at least 3 characters.
        </span>
      </label>
      <p className="text-sm text-textItemBlur">
        By creating an account, you agree to the{' '}
        <a
          className="underline"
          href="/legal/terms/"
          target="_blank"
          rel="noopener noreferrer"
        >
          Terms of Service
        </a>{' '}
        and acknowledge the{' '}
        <a
          className="underline"
          href="/legal/privacy/"
          target="_blank"
          rel="noopener noreferrer"
        >
          Privacy Policy
        </a>
        .
      </p>
      <button
        className={primaryAction}
        disabled={!valid || pending}
        type="submit"
      >
        {pending ? 'Creating account…' : 'Create account'}
      </button>
    </form>
  );
}
