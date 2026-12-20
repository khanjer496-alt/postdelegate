'use client';

import { useEffect, useRef, useState } from 'react';
import { IOS_ACTIVATE_PATH } from '@gitroom/helpers/utils/native.auth';
import {
  iosActivate,
  SignInError,
} from '@gitroom/frontend/components/auth/ios.sign-in';
import { primaryAction } from '@gitroom/frontend/components/auth/native.sign-in.approval';

export default function IOSActivatePage() {
  const token = useRef('');
  const [step, setStep] = useState<
    'loading' | 'ready' | 'pending' | 'done' | 'invalid'
  >('loading');
  const [error, setError] = useState('');
  useEffect(() => {
    if (token.current) return;
    const fragment = new URLSearchParams(window.location.hash.slice(1));
    window.history.replaceState(null, '', IOS_ACTIVATE_PATH);
    token.current = fragment.size === 1 ? fragment.get('code') || '' : '';
    setStep(token.current ? 'ready' : 'invalid');
  }, []);

  async function activate() {
    if (step !== 'ready') return;
    setStep('pending');
    setError('');
    try {
      const active = await iosActivate(token.current);
      token.current = '';
      setStep(active ? 'done' : 'invalid');
    } catch (reason) {
      setError(
        reason instanceof SignInError
          ? reason.message
          : 'Couldn’t confirm your email. Please try again.'
      );
      setStep('ready');
    }
  }

  if (step === 'done')
    return (
      <>
        <h1 className="text-2xl font-semibold">Email confirmed</h1>
        <p>
          Return to the PostDelegate app on your iPhone and sign in with your
          email and password.
        </p>
      </>
    );
  if (step === 'invalid')
    return (
      <p role="alert">
        This confirmation link is invalid or expired. Request another email in
        the PostDelegate app.
      </p>
    );
  return (
    <>
      <h1 className="text-2xl font-semibold">Confirm your email</h1>
      <p>Activate the account you created in PostDelegate for iPhone.</p>
      {error && <p role="alert">{error}</p>}
      <button
        type="button"
        className={primaryAction}
        disabled={step !== 'ready'}
        onClick={activate}
      >
        {step === 'pending' ? 'Confirming…' : 'Confirm email'}
      </button>
    </>
  );
}
