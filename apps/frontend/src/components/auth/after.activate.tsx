'use client';

import { useAuthPlan } from '@gitroom/frontend/app/(app)/auth/return.url.component';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { LoadingComponent } from '@gitroom/frontend/components/layout/loading';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import useCookie from 'react-use-cookie';
export const AfterActivate = () => {
  const fetch = useFetch();
  const params = useParams();
  const [showLoader, setShowLoader] = useState(true);
  const [reason, setReason] = useState<string>();
  const [signedInElsewhere, setSignedInElsewhere] = useState(false);
  const run = useRef(false);
  const t = useT();
  const { authLink } = useAuthPlan();
  const [datafast_visitor_id] = useCookie('datafast_visitor_id');

  useEffect(() => {
    if (!run.current) {
      run.current = true;
      loadCode();
    }
  }, []);
  const loadCode = useCallback(async () => {
    setShowLoader(true);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch('/auth/activate', {
        method: 'POST',
        body: JSON.stringify({ code: params.code, datafast_visitor_id }),
        signal: controller.signal,
      });
      if (response.headers.get('onboarding')) {
        // The shared fetch handler is already taking us to the app.
        return;
      }
      if (!response.ok) {
        setReason(response.status === 429 ? 'limited' : 'network');
      } else {
        const result = await response.json();
        if (result?.can && result.signedInElsewhere) {
          setSignedInElsewhere(true);
        } else {
          setReason(result?.can === false ? result.reason || 'invalid' : 'network');
        }
      }
    } catch {
      setReason('network');
    } finally {
      clearTimeout(timeout);
    }
    setShowLoader(false);
  }, [fetch, params.code, datafast_visitor_id]);
  return (
    <>
      {showLoader ? (
        <LoadingComponent />
      ) : (
        <>
          {signedInElsewhere ? (
            <>
              {t(
                'activated_signed_in_elsewhere',
                'Your account is activated, but this browser is signed in to a different account. Sign out, then sign in with your new account.'
              )}{' '}
              <a href={authLink('/auth/logout')} className="underline">
                {t('logout', 'Sign out')}
              </a>
            </>
          ) : reason === 'network' || reason === 'limited' ? (
            <div className="flex flex-col gap-[12px]">
              <p role="alert">
                {reason === 'limited'
                  ? t('too_many_attempts', 'Too many attempts. Please wait a few minutes and try again.')
                  : t('activation_network_error', 'We couldn’t connect. Try again.')}
              </p>
              <button type="button" className="min-h-[44px] underline" onClick={loadCode}>
                {t('try_again', 'Try again')}
              </button>
            </div>
          ) : reason === 'activated' ? (
            t('user_already_activated', 'This user is already activated.')
          ) : reason === 'expired' ? (
            <>
              {t(
                'activation_link_expired',
                'This activation link has expired.'
              )}{' '}
              <Link href={authLink('/auth/activate')} className="underline">
                {t('resend_activation_email', 'Resend Activation Email')}
              </Link>
            </>
          ) : (
            <>
              {t(
                'activation_link_invalid',
                'This activation link is not valid.'
              )}{' '}
              <Link href={authLink('/auth/activate')} className="underline">
                {t('resend_activation_email', 'Resend Activation Email')}
              </Link>
            </>
          )}
          <br />
          <Link href={authLink('/auth/login')} className="underline">
            {t(
              'click_here_to_go_back_to_login',
              'Click here to go back to login'
            )}
          </Link>
        </>
      )}
    </>
  );
};
