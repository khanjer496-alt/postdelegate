'use client';

import { permittedAcquisition } from '@gitroom/helpers/consent/acquisition.consent';

import { FormProvider, SubmitHandler, useForm } from 'react-hook-form';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import Link from 'next/link';
import { Button } from '@gitroom/react/form/button';
import { Input } from '@gitroom/react/form/input';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { classValidatorResolver } from '@hookform/resolvers/class-validator';
import { billingChoice } from '@gitroom/nestjs-libraries/database/prisma/subscriptions/pricing';
import { readBillingChoice } from '@gitroom/frontend/app/(app)/auth/return.url.component';
import { CreateOrgUserDto, PASSWORD_COMMON, PASSWORD_LENGTH } from '@gitroom/nestjs-libraries/dtos/auth/create.org.user.dto';
import { GithubProvider } from '@gitroom/frontend/components/auth/providers/github.provider';
import { useRouter, useSearchParams } from 'next/navigation';
import { LoadingComponent } from '@gitroom/frontend/components/layout/loading';
import { useAndroidTwa } from '@gitroom/frontend/components/layout/android.twa';
import { GoogleProvider } from '@gitroom/frontend/components/auth/providers/google.provider';
import { AppleProvider } from '@gitroom/frontend/components/auth/providers/apple.provider';
import { OauthProvider } from '@gitroom/frontend/components/auth/providers/oauth.provider';
import { useFireEvents } from '@gitroom/helpers/utils/use.fire.events';
import { useVariables } from '@gitroom/react/helpers/variable.context';
import { useTrack } from '@gitroom/react/helpers/use.track';
import { TrackEnum } from '@gitroom/nestjs-libraries/user/track.enum';
import { FarcasterProvider } from '@gitroom/frontend/components/auth/providers/farcaster.provider';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import useCookie from 'react-use-cookie';
import { parseReferralCode } from '@gitroom/helpers/affiliate/affiliate.cookie';
type Inputs = {
  email: string;
  password: string;
  company: string;
  providerToken: string;
  provider: string;
};
export function Register() {
  const t = useT();
  const getQuery = useSearchParams();
  const fetch = useFetch();
  const [provider] = useState(getQuery?.get('provider')?.toUpperCase());
  const [code, setCode] = useState(getQuery?.get('code') || '');
  const [state] = useState(getQuery?.get('state') || '');
  const [acquisition, setAcquisition] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (provider && code) {
      load().catch(() => setError(t('activation_network_error', 'We couldn’t connect. Try again.')));
    }
  }, []);
  const load = useCallback(async () => {
    const response = await fetch(
      `/auth/oauth/${provider?.toUpperCase() || 'LOCAL'}/exists`,
      {
        method: 'POST',
        body: JSON.stringify({
          code,
          state,
        }),
      }
    );
    const body = await response.json().catch(() => ({}));
    if (response.ok && body?.token) {
      setCode(body.token);
      setAcquisition(
        typeof body.acquisition === 'string' ? body.acquisition : ''
      );
      setShow(true);
      return;
    }
    // a signed in account reloads the page from the response headers
    if (response.ok && body?.login) {
      return;
    }
    // only a 400 carries a message meant for people
    const message =
      response.status !== 400
        ? undefined
        : Array.isArray(body?.message)
        ? body.message[0]
        : body?.message;
    setError(
      typeof message === 'string' && message
        ? message
        : t(
            'oauth_sign_in_failed',
            'We could not sign you in with this provider. Try again, or sign in with your email.'
          )
    );
  }, [provider, code, state, t]);
  // a provider without a code is not a sign-in callback, e.g. an old link
  if (!code || !provider) {
    return <RegisterAfter token="" provider="LOCAL" />;
  }
  if (error) {
    return (
      <div className="flex flex-col gap-[16px]">
        <h1 className="text-[40px] font-[500] -tracking-[0.8px] text-start">
          {t('sign_in_failed_title', 'Sign in failed')}
        </h1>
        <p role="alert" className="text-[14px] text-red-400">
          {error}
        </p>
        <Link
          href="/auth/login"
          className="underline hover:font-bold text-[14px]"
        >
          {t('back_to_sign_in', 'Back to sign in')}
        </Link>
      </div>
    );
  }
  if (!show) {
    return <LoadingComponent />;
  }
  return (
    <RegisterAfter
      token={code}
      provider={provider?.toUpperCase() || 'LOCAL'}
      acquisition={acquisition}
    />
  );
}
export function RegisterAfter({
  token,
  provider,
  acquisition,
}: {
  acquisition?: string;
  token: string;
  provider: string;
}) {
  const t = useT();
  const androidTwa = useAndroidTwa();
  const {
    isGeneral,
    genericOauth,
    neynarClientId,
    farcasterLoginEnabled,
    appleClientId,
    billingEnabled,
    language,
  } = useVariables();
  const [loading, setLoading] = useState(false);
  const [failure, setFailure] = useState('');
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);
  const router = useRouter();
  const fireEvents = useFireEvents();
  const track = useTrack();
  const [datafast_visitor_id] = useCookie('datafast_visitor_id');
  // the affiliate code of the link, used when the referral cookie was declined
  const searchParams = useSearchParams();
  const paying = billingChoice(searchParams?.get('returnUrl'))?.pay ||
    (hydrated && !!token && readBillingChoice()?.pay);
  const ref =
    androidTwa === false ? parseReferralCode(searchParams?.get('ref')) : undefined;
  const isAfterProvider = useMemo(() => {
    return !!token && !!provider;
  }, [token, provider]);
  const resolver = useMemo(() => {
    return classValidatorResolver(CreateOrgUserDto);
  }, []);
  const form = useForm<Inputs>({
    resolver,
    defaultValues: {
      providerToken: token,
      provider: provider,
    },
  });
  const fetchData = useFetch();
  const onSubmit: SubmitHandler<Inputs> = async (data) => {
    setFailure('');
    setLoading(true);
    try {
      const response = await fetchData('/auth/register', {
        method: 'POST',
        // older Safari and plain-HTTP origins have no randomUUID; the server falls back
        ...(typeof crypto !== 'undefined' &&
        typeof crypto.randomUUID === 'function'
          ? { headers: { 'x-measurement-event': crypto.randomUUID() } }
          : {}),
        body: JSON.stringify({
          ...data,
          billingReturn: readBillingChoice()?.path,
          language,
          datafast_visitor_id,
          acquisition: permittedAcquisition(
            acquisition || searchParams?.get('pd_touch')
          ),
          ...(ref ? { ref } : {}),
        }),
      });
      if (response.status === 200) {
        fireEvents('register');
        await track(TrackEnum.CompleteRegistration).catch(() => {});
        if (response.headers.get('activate') === 'true') {
          router.push('/auth/activate');
        } else if (!response.headers.get('onboarding')) {
          // The shared response handler already navigates on onboarding.
          router.push('/auth/login');
        }
        return;
      }
      const duplicate = response.status === 400 && (await response.text()) === 'Email already exists';
      setFailure(
        duplicate
          ? t('email_already_exists', 'Email already exists')
          : response.status === 429
          ? t('too_many_attempts', 'Too many attempts. Please wait a few minutes and try again.')
          : t('error_occurred', 'An error occurred. Please try again.')
      );
    } catch {
      setFailure(t('activation_network_error', 'We couldn’t connect. Try again.'));
    } finally {
      setLoading(false);
    }
  };
  return (
    <FormProvider {...form}>
      <form
        method="post"
        action="/auth"
        className="flex-1 flex"
        onSubmit={form.handleSubmit(onSubmit)}
      >
        <div className="flex flex-col flex-1">
          <div>
            <h1 className="text-[40px] font-[500] -tracking-[0.8px] text-start cursor-pointer">
              {t('sign_up', 'Sign Up')}
            </h1>
            {billingEnabled && androidTwa === false && (
              <div className="text-[14px] text-textItemBlur mt-[8px]">
                {paying
                  ? t('auth_review_plan', 'Review your plan and price before checkout.')
                  : t('sign_up_trial_pause_note', '7 days free · no card · workspace pauses if no plan is chosen')}
              </div>
            )}
          </div>
          <div className="flex flex-col text-[14px] mt-[20px]">
            {!isAfterProvider &&
              (!isGeneral ? (
                <GithubProvider />
              ) : (
                <div className="gap-[8px] flex flex-wrap">
                  {genericOauth && isGeneral ? (
                    <OauthProvider />
                  ) : (
                    <GoogleProvider />
                  )}
                  {!!appleClientId && <AppleProvider />}
                  {farcasterLoginEnabled && !!neynarClientId && <FarcasterProvider />}
                </div>
              ))}
            {!isAfterProvider && (
              <div className="h-[20px] mb-[24px] mt-[24px] relative">
                <div className="absolute w-full h-[1px] bg-fifth top-[50%] -translate-y-[50%]" />
                <div
                  className={`absolute z-[1] justify-center items-center w-full start-0 -top-[4px] flex`}
                >
                  <div className="px-[16px]">{t('or', 'or')}</div>
                </div>
              </div>
            )}
            <div className="flex flex-col gap-[12px]">
              <div className="text-textColor">
                {!isAfterProvider && (
                  <>
                    <Input
                      label="Email"
                      translationKey="label_email"
                      {...form.register('email')}
                      type="email"
                      autoComplete="email"
                      placeholder={t('email_address', 'Email Address')}
                    />
                    <Input
                      id="signup-password"
                      error={form.formState.errors.password
                        ? form.formState.errors.password.message === PASSWORD_COMMON
                          ? t('password_too_common', PASSWORD_COMMON)
                          : t('signup_password_rules', PASSWORD_LENGTH)
                        : undefined}
                      aria-describedby="signup-password-help signup-password-error"
                      label="Password"
                      translationKey="label_password"
                      {...form.register('password')}
                      autoComplete="new-password"
                      type="password"
                      placeholder={t('label_password', 'Password')}
                    />
                    <p
                      id="signup-password-help"
                      hidden={!!form.formState.errors.password}
                      className="text-[13px] leading-[20px] text-[#CBD0DB] mb-[12px]"
                    >
                      {t('signup_password_rules', PASSWORD_LENGTH)}
                    </p>
                  </>
                )}
                <Input
                  id="signup-company"
                  aria-describedby="signup-company-help signup-company-error"
                  label="Workspace name"
                  translationKey="label_workspace_name"
                  error={form.formState.errors.company
                    ? t('signup_company_help', 'Use your name or brand (3–128 characters).')
                    : undefined}
                  {...form.register('company')}
                  autoComplete="organization"
                  type="text"
                  placeholder={t('label_workspace_name', 'Workspace name')}
                />
                <p
                  id="signup-company-help"
                  hidden={!!form.formState.errors.company}
                  className="text-[13px] leading-[20px] text-[#CBD0DB]"
                >
                  {t(
                    'signup_company_help',
                    'Use your name or brand (3–128 characters).'
                  )}
                </p>
              </div>
              <div className="text-[14px] leading-[24px] text-[#D5DAE5]">
                {t(
                  'by_registering_you_agree_to_our',
                  'By registering you agree to our'
                )}
                &nbsp;
                <a
                  href="/legal/terms/"
                  className="inline-flex items-center min-h-[44px] px-[4px] underline underline-offset-4 hover:text-white focus-visible:outline focus-visible:outline-2"
                  rel="nofollow"
                >
                  {t('terms_of_service', 'Terms of Service')}
                </a>
                &nbsp;
                {t('and', 'and')}&nbsp;
                <a
                  href="/legal/privacy/"
                  rel="nofollow"
                  className="inline-flex items-center min-h-[44px] px-[4px] underline underline-offset-4 hover:text-white focus-visible:outline focus-visible:outline-2"
                >
                  {t('privacy_policy', 'Privacy Policy')}
                </a>
                &nbsp;
              </div>
              <p className="text-[13px] leading-[20px] text-[#CBD0DB]">
                {t(
                  'signup_next_step',
                  'Next: activate your account if prompted, then connect a channel.'
                )}
              </p>
              {failure && <p role="alert" className="text-[14px] text-red-400">{failure}</p>}
              <div className="text-center mt-6">
                <div className="w-full flex">
                  <Button
                    type="submit"
                    disabled={!hydrated || loading}
                    data-primary-cta=""
                    className="flex-1 rounded-[10px] !h-[52px]"
                    loading={loading}
                  >
                    {t('create_account', 'Create Account')}
                  </Button>
                </div>
                <p className="mt-4 text-sm">
                  {t('already_have_an_account', 'Already Have An Account?')}
                  &nbsp;
                  <Link
                    href="/auth/login"
                    className="underline  cursor-pointer"
                  >
                    {t('sign_in', 'Sign In')}
                  </Link>
                </p>
              </div>
            </div>
          </div>
        </div>
      </form>
    </FormProvider>
  );
}
