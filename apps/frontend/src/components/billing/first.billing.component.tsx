'use client';

import React, { FC, useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import useSWR, { useSWRConfig } from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useVariables } from '@gitroom/react/helpers/variable.context';
import type { Stripe } from '@stripe/stripe-js';
import { loadStripe } from '@stripe/stripe-js/pure';
import { OrganizationSelector } from '@gitroom/frontend/components/layout/organization.selector';
import { LanguageComponent } from '@gitroom/frontend/components/layout/language.component';
import { AttachToFeedbackIcon } from '@gitroom/frontend/components/new-layout/sentry.feedback.component';
import dynamic from 'next/dynamic';
import { LogoTextComponent } from '@gitroom/frontend/components/ui/logo-text.component';
import {
  allowsExtraChannels,
  billingChoice,
  MAX_EXTRA_CHANNELS,
  pricing,
} from '@gitroom/nestjs-libraries/database/prisma/subscriptions/pricing';
import { capitalize } from 'lodash';
import clsx from 'clsx';
import { LoadingComponent } from '@gitroom/frontend/components/layout/loading';
import { FAQComponent } from '@gitroom/frontend/components/billing/faq.component';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useAndroidTwa, AndroidTwaManagePlanNotice } from '@gitroom/frontend/components/layout/android.twa';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { useDubClickId } from '@gitroom/frontend/components/layout/dubAnalytics';
import useCookie from 'react-use-cookie';
import { LogoutComponent } from '@gitroom/frontend/components/layout/logout.component';
import { DeveloperIconComponent } from '@gitroom/frontend/components/developer/developer.icon.component';
import { InvoicesComponent } from '@gitroom/frontend/components/layout/invoices.component';
import { Button } from '@gitroom/react/form/button';
import { deleteDialog } from '@gitroom/react/helpers/delete.dialog';
import { usePulseVisitor, useUtmUrl } from '@gitroom/helpers/utils/utm.saver';
import { hasConsent } from '@gitroom/helpers/consent/consent.cookie';

const ModeComponent = dynamic(
  () => import('@gitroom/frontend/components/layout/mode.component'),
  {
    ssr: false,
  }
);

const EmbeddedBilling = dynamic(
  () =>
    import('@gitroom/frontend/components/billing/embedded.billing').then(
      (mod) => mod.EmbeddedBilling
    ),
  {
    ssr: false,
  }
);

// Starts the free trial without a card, then waits for it on the calendar
// like a finished checkout does
export const useStartTrial = () => {
  const fetch = useFetch();
  const { mutate } = useSWRConfig();
  const t = useT();
  const dub = useDubClickId();
  const utm = useUtmUrl();
  const pulse_vid = usePulseVisitor();
  const [datafast_visitor_id] = useCookie('datafast_visitor_id', '');
  const [datafast_session_id] = useCookie('datafast_session_id', '');
  const [fbc] = useCookie('_fbc', '');
  const [fbp] = useCookie('_fbp', '');

  return useCallback(
    async (billing: string, period: string) => {
      const { id, blocked, trialUsed, subscribed } = await (
        await fetch('/billing/start-trial', {
          method: 'POST',
          body: JSON.stringify({
            billing,
            period,
            ...(utm ? { utm } : {}),
            ...(datafast_visitor_id && datafast_session_id
              ? { datafast_visitor_id, datafast_session_id }
              : {}),
            ...(dub ? { dub } : {}),
            ...(fbc && hasConsent('analytics') ? { fbc } : {}),
            ...(fbp && hasConsent('analytics') ? { fbp } : {}),
            ...(pulse_vid ? { pulse_vid } : {}),
          }),
        })
      ).json();

      if (id) {
        window.location.href = `/launches?onboarding=true&trialStart=true&check=${id}${
          utm ? `&utm_source=${encodeURIComponent(utm)}` : ''
        }`;
        return true;
      }

      await deleteDialog(
        blocked
          ? t(
              'billing_other_account_subscribed',
              'Another account with this email already has an active subscription. Please log off and sign in to that account to manage your subscription.'
            )
          : trialUsed
          ? t(
              'billing_trial_already_used',
              'This email already had a free trial. Choose a plan to continue.'
            )
          : subscribed
          ? t(
              'billing_workspace_already_subscribed',
              'This workspace already has a plan.'
            )
          : t('billing_trial_failed', 'We could not start your free trial'),
        t('ok', 'OK'),
        t('trial', 'Trial')
      );
      mutate('/user/self');
      return false;
    },
    [utm, pulse_vid, dub, fbc, fbp, datafast_visitor_id, datafast_session_id]
  );
};

const StartTrial: FC<{
  tier: string;
  period: string;
  pending: boolean;
  setPending: (value: boolean) => void;
}> = ({ tier, period, pending, setPending }) => {
  const t = useT();
  const startTrial = useStartTrial();
  const [failed, setFailed] = useState(false);
  const start = async () => {
    if (pending) return;
    setFailed(false);
    setPending(true);
    try {
      if (await startTrial(tier, period)) return;
    } catch {
      setFailed(true);
    }
    setPending(false);
  };

  return (
    <>
      {failed && <p role="alert">{t('billing_trial_failed', 'We could not start your free trial')}</p>}
      <Button
        loading={pending}
        disabled={pending}
        onClick={start}
        className="min-h-[52px] !h-auto py-[12px] rounded-[12px] text-[16px] font-[600]"
      >
        {t('billing_start_free_trial', 'Start free trial')}
      </Button>
    </>
  );
};

// Checkout is a user action. Visiting a billing link or switching plans
// must not create a Stripe session or consume the trial.
const useEmbeddedCheckout = (
  key: string | null,
  load: () => Promise<{ client_secret?: string; auto_apply_coupon?: string; blocked?: boolean }>
) => useSWR(key, load, {
  revalidateOnFocus: false,
  revalidateOnReconnect: false,
  revalidateIfStale: false,
  shouldRetryOnError: false,
});

export const FirstPayment: FC<{ trial: boolean }> = ({ trial }) => {
  const t = useT();
  const { language } = useVariables();
  return (
    <p className="text-[14px] text-textItemBlur">
      {trial
        ? t('billing_trial_first_payment', 'First payment on {{date}} only if you add a card.', {
            date: new Date(Date.now() + 7 * 86400000).toLocaleDateString(language || 'en', {
              day: 'numeric', month: 'short', year: 'numeric',
            }),
          })
        : t('billing_first_payment', 'First payment today. Check the final amount at checkout.')}
    </p>
  );
};

const FirstBillingInner = () => {
  const { stripeClient } = useVariables();
  const user = useUser();
  const dub = useDubClickId();
  const pulse_vid = usePulseVisitor();
  const [stripe, setStripe] = useState<Stripe | null>(null);
  const [stripeFailed, setStripeFailed] = useState(false);
  const params = useSearchParams();
  const choice = billingChoice('/billing?' + params.toString());
  const [tier, setTier] = useState(choice?.tier || 'STANDARD');
  const [period, setPeriod] = useState(choice?.yearly ? 'YEARLY' : 'MONTHLY');
  const [skipTrial, setSkipTrial] = useState(!!choice?.pay);
  const [confirmed, setConfirmed] = useState(false);
  // A trial request or Stripe confirmation must finish before any control
  // can change the price or unmount the active payment form.
  const [pending, setPending] = useState(false);
  const trial = !!user?.allowTrial && !skipTrial;
  const fetch = useFetch();
  const { mutate } = useSWRConfig();
  const t = useT();
  const [datafast_visitor_id] = useCookie('datafast_visitor_id', '');
  const [datafast_session_id] = useCookie('datafast_session_id', '');
  const [fbc] = useCookie('_fbc', '');
  const [fbp] = useCookie('_fbp', '');

  const openCheckout = async () => {
    setConfirmed(true);
    if (stripe) return;
    setStripeFailed(false);
    // Only request a session if the visitor can actually load the form.
    try {
      const instance = await loadStripe(stripeClient);
      if (instance) setStripe(instance);
      else setStripeFailed(true);
    } catch {
      setStripeFailed(true);
    }
  };

  const loadCheckout = useCallback(async () => {
    const response = await fetch('/billing/embedded', {
      method: 'POST',
      body: JSON.stringify({
        billing: tier,
        period,
        skipTrial: true,
        ...(datafast_visitor_id && datafast_session_id
          ? { datafast_visitor_id, datafast_session_id }
          : {}),
        ...(dub ? { dub } : {}),
        ...(fbc && hasConsent('analytics') ? { fbc } : {}),
        ...(fbp && hasConsent('analytics') ? { fbp } : {}),
        ...(pulse_vid ? { pulse_vid } : {}),
      }),
    });
    if (!response.ok) throw new Error('Checkout unavailable');
    const result = await response.json();
    if (!result?.blocked && !result?.client_secret) throw new Error('Checkout unavailable');
    return result;
  }, [fetch, tier, period, pulse_vid, dub, fbc, fbp, datafast_visitor_id, datafast_session_id]);

  const { data, isLoading, error, mutate: retry } = useEmbeddedCheckout(
    confirmed && !trial && stripe ? `/billing/embedded/${user?.orgId}/${tier}/${period}` : null,
    loadCheckout
  );

  useEffect(() => {
    if (data?.blocked) {
      mutate('/user/self');
    }
  }, [data?.blocked, mutate]);

  const price = useMemo(
    () => Object.entries(pricing).filter(([key, value]) => key !== 'FREE'),
    []
  );

  const paidHeading = (
    <h1 className="text-[46px] font-[600] leading-[110%] tablet:text-[36px] mobile:!text-[30px] text-balance">
      {t('billing_postiz_grow_social', 'Grow your social presence with PostDelegate')}
    </h1>
  );

  return (
    <div className="blurMe flex flex-1 flex-col bg-newBgColorInner pb-[60px] mobile:pb-[100px]">
      <div className="min-h-[92px] px-[80px] tablet:px-[32px] mobile:!px-[16px] py-[20px] mobile:py-[12px] flex flex-wrap items-center gap-[8px] border-b border-newColColor">
        <div className="flex-1 flex items-center text-textColor">
          <LogoTextComponent />
        </div>
        <div inert={pending} className="flex min-w-0 items-center">
          <div className="flex flex-wrap items-center gap-[20px] mobile:gap-[6px] text-textItemBlur">
            <OrganizationSelector />
            <InvoicesComponent />
            <div className="hover:text-newTextColor">
              <ModeComponent />
            </div>
            <div className="w-[1px] h-[20px] bg-blockSeparator" />
            <LanguageComponent />
            <div className="w-[1px] h-[20px] bg-blockSeparator" />
            <AttachToFeedbackIcon />
            <DeveloperIconComponent />
            <div className="hover:text-newTextColor">
              {user?.tier.current === 'FREE' && (
                <LogoutComponent isIcon={true} />
              )}
            </div>
          </div>
        </div>
      </div>
      <div className={clsx(
        'flex px-[80px] tablet:px-[32px] mobile:!px-[16px] flex-1 flex-row tablet:flex-none',
        // Keep the review and opt-out together when switching to paid checkout.
        user?.allowTrial ? 'tablet:flex-col' : 'tablet:flex-col-reverse'
      )}>
        <div className={clsx(
          'flex-1 min-w-0 py-[40px] flex flex-col pe-[40px] tablet:pe-0',
          user?.allowTrial ? 'tablet:py-[24px] mobile:!py-[16px]' : 'tablet:pt-[80px]'
        )}>
          {!trial && <div className={clsx(!user?.allowTrial && 'tablet:hidden')}>{paidHeading}</div>}
          <div className={clsx(
            'flex flex-col gap-[16px]',
            trial
              ? 'p-[24px] mobile:px-[14px] mobile:py-[12px] mobile:gap-[12px] rounded-[20px] border border-newColColor'
              : 'mt-[20px]'
          )}>
            {trial && (
              <div>
                <h1 className="text-[30px] mobile:text-[24px] xs:!text-[22px] leading-tight font-[700] text-balance">
                  {t('billing_start_free_trial_title', 'Start your 7-day free trial')}
                </h1>
                <p className="mt-[8px] text-[16px] mobile:text-[15px] text-textItemBlur">
                  {t('billing_trial_next_step', 'Next, connect a channel and schedule your first post.')}
                </p>
              </div>
            )}
            <div aria-live="polite" className="flex flex-col gap-[6px]">
              <div className="flex flex-wrap items-center justify-between gap-x-[12px]">
                <bdi className="text-[18px] font-[600]">
                  {pricing[tier].label} · ${period === 'YEARLY'
                    ? pricing[tier].year_price
                    : pricing[tier].month_price}{' '}
                  {period === 'YEARLY' ? t('billing_per_year', '/ year') : t('billing_per_month', '/ month')}
                </bdi>
                {user?.allowTrial && !pending && (
                  <a href="#first-billing-plans" className="hidden tablet:inline-flex items-center min-h-[44px] underline underline-offset-4 text-[14px]">
                    {t('billing_change_plan', 'Change plan')}
                  </a>
                )}
              </div>
              {trial && (
                <p className="text-[14px]">
                  {t('billing_trial_card_terms', 'No card needed. Your workspace pauses after the trial unless you add one.')}
                </p>
              )}
              <FirstPayment trial={trial} />
            </div>
            {trial && (
              <StartTrial
                tier={tier}
                period={period}
                pending={pending}
                setPending={setPending}
              />
            )}
            {user?.allowTrial && (
              <label className="flex items-center gap-[10px] min-h-[44px] text-[14px] cursor-pointer">
                <input
                  type="checkbox"
                  className="w-[18px] h-[18px] shrink-0 accent-btnCta"
                  checked={skipTrial}
                  disabled={pending}
                  onChange={(event) => {
                    if (pending) return;
                    setConfirmed(false);
                    setSkipTrial(event.target.checked);
                  }}
                />
                {t('billing_skip_trial', 'Start paying today instead of the 7-day free trial')}
              </label>
            )}
          </div>
          {!trial && (!confirmed ? (
            <Button disabled={pending} onClick={openCheckout} className="mt-[16px] min-h-[48px] rounded-[12px]">
              {t('billing_continue_checkout', 'Continue to checkout')}
            </Button>
          ) : error ? (
            <div role="alert" className="mt-[16px]">
              {t('error_occurred', 'An error occurred. Please try again.')}
              <Button disabled={pending} onClick={() => retry()} className="mt-[12px] rounded-[12px]">
                {t('try_again', 'Try again')}
              </Button>
            </div>
          ) : data?.blocked ? (
            <div className="mt-[24px] p-[24px] rounded-[20px] border-[1.5px] border-newColColor text-[16px] font-[500]">
              {t(
                'billing_other_account_subscribed',
                'Another account with this email already has an active subscription. Please log off and sign in to that account to manage your subscription.'
              )}
            </div>
          ) : stripeFailed ? (
            <div role="alert" className="mt-[24px] p-[24px] rounded-[20px] border-[1.5px] border-newColColor text-[16px] font-[500]">
              {t(
                'billing_stripe_load_failed',
                'The payment form could not be loaded. Please disable ad blockers or privacy extensions for this page and reload.'
              )}
            </div>
          ) : !isLoading && data?.client_secret && stripe ? (
            <EmbeddedBilling
              key={data.client_secret}
              stripe={stripe}
              secret={data.client_secret}
              pending={pending}
              setPending={setPending}
              showCoupon={period === 'MONTHLY'}
              autoApplyCoupon={data.auto_apply_coupon}
            />
          ) : (
            <LoadingComponent />
          ))}
        </div>
        <div id="first-billing-plans" aria-busy={pending} tabIndex={-1} className="flex flex-col ps-[40px] tablet:!ps-[0] border-s border-newColColor py-[40px] mobile:!pt-[24px] tablet:border-none tablet:pb-0">
          <div className="top-[20px] sticky tablet:static">
            {!user?.allowTrial && <div className="hidden tablet:block">{paidHeading}</div>}
            <div className="flex mb-[24px] mobile:flex-col">
              <h2 className="flex-1 text-[24px] font-[700]">
                {t('billing_choose_plan', 'Choose a Plan')}
              </h2>
              <div className="h-[44px] px-[6px] mobile:px-0 flex items-center justify-center mobile:justify-start gap-[12px] border border-newColColor rounded-[12px] select-none">
                <button
                  type="button"
                  disabled={pending}
                  aria-pressed={period === 'MONTHLY'}
                  className={clsx(
                    'h-[32px] mobile:flex-1 rounded-[6px] text-[16px] px-[12px] flex justify-center items-center',
                    period === 'MONTHLY'
                      ? 'bg-boxFocused text-textItemFocused'
                      : 'cursor-pointer'
                  )}
                  onClick={() => {
                    setConfirmed(false);
                    setPeriod('MONTHLY');
                  }}
                >
                  {t('billing_monthly', 'Monthly')}
                </button>
                <button
                  type="button"
                  disabled={pending}
                  aria-pressed={period === 'YEARLY'}
                  className={clsx(
                    'gap-[10px] h-[32px] mobile:flex-1 rounded-[6px] text-[16px] px-[12px] flex justify-center items-center',
                    period === 'YEARLY'
                      ? 'bg-boxFocused text-textItemFocused'
                      : 'cursor-pointer'
                  )}
                  onClick={() => {
                    setConfirmed(false);
                    setPeriod('YEARLY');
                  }}
                >
                  <div>{t('billing_yearly', 'Yearly')}</div>
                  <div className="bg-[#AA0FA4] text-[white] px-[8px] rounded-[4px] mobile:hidden">
                    {t('billing_20_percent_off', '20% Off')}
                  </div>
                </button>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-[8px] mobile:!grid-cols-2 tablet:grid-cols-4">
              {price.map(
                ([key, value]) => (
                  <button
                    type="button"
                    disabled={pending}
                    aria-pressed={key === tier}
                    onClick={() => {
                      setConfirmed(false);
                      setTier(key);
                    }}
                    key={key}
                    className={clsx(
                      'cursor-pointer select-none text-start w-[266px] h-[138px] tablet:w-full tablet:h-auto tablet:min-h-[124px] p-[24px] tablet:p-[15px] rounded-[20px] flex flex-col',
                      key === tier
                        ? 'border-[1.5px] border-[#618DFF]'
                        : 'border-[1.5px] border-newColColor'
                    )}
                  >
                    <div className="text-[20px] mobile:text-[18px] font-[500]">
                      {pricing[key]?.label || capitalize(key)}
                    </div>
                    <div className="text-[24px] mobile:text-[18px] font-[400]">
                      <span className="text-[44px] mobile:text-[30px] font-[600]">
                        $
                        {
                          value[
                            period === 'MONTHLY' ? 'month_price' : 'year_price'
                          ]
                        }
                      </span>{' '}
                      {period === 'MONTHLY'
                        ? t('billing_per_month', '/ month')
                        : t('billing_per_year', '/ year')}
                    </div>
                  </button>
                ),
                []
              )}
            </div>
            <div className="flex flex-col mt-[54px] gap-[24px] tablet:mt-[40px]">
              <div className="text-[24px] font-[700]">
                {t('billing_features', 'Features')}
              </div>
              <BillingFeatures tier={tier} yearly={period === 'YEARLY'} />
            </div>
            <div className="flex flex-col mobile:hidden tablet:hidden">
              {/*<div>asd</div>*/}
              <FAQComponent />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

type FeatureItem = {
  key: string;
  defaultValue: string;
  prefix?: string | number;
  values?: Record<string, string | number>;
};

export const useBillingFeatures = (tier: string, yearly = false) => {
  const t = useT();
  const features = useMemo(() => {
    const currentPricing = pricing[tier];
    const channelsOr = currentPricing.channel;
    const list: FeatureItem[] = [];

    // the plan that sells extra channels says what they cost, like the
    // pricing page of the site
    if (allowsExtraChannels(tier)) {
      list.push({
        key: yearly
          ? 'billing_channels_then_extra_yearly'
          : 'billing_channels_then_extra_monthly',
        defaultValue: yearly
          ? '{{channels}} channels, then ${{price}}/year per extra channel, up to {{max}}'
          : '{{channels}} channels, then ${{price}}/month per extra channel, up to {{max}}',
        values: {
          channels: channelsOr!,
          price: yearly
            ? currentPricing.extra_channel_year_price!.toFixed(2)
            : currentPricing.extra_channel_month_price!,
          max: (channelsOr! + MAX_EXTRA_CHANNELS).toLocaleString('en-US'),
        },
      });
    } else {
      list.push({
        key: channelsOr === 1 ? 'billing_channel' : 'billing_channels',
        defaultValue: channelsOr === 1 ? 'channel' : 'channels',
        prefix: channelsOr,
      });
    }

    list.push({
      key: 'billing_posts_per_month',
      defaultValue: 'posts per month',
      prefix:
        currentPricing.posts_per_month > 10000
          ? 'unlimited'
          : currentPricing.posts_per_month,
    });

    if (currentPricing.team_members) {
      list.push({
        key: 'billing_unlimited_team_members',
        defaultValue: 'Unlimited team members',
      });
    }
    if (currentPricing?.ai) {
      list.push({
        key: 'billing_ai_auto_complete',
        defaultValue: 'AI auto-complete',
      });
      list.push({ key: 'billing_ai_copilots', defaultValue: 'AI copilots' });
      list.push({
        key: 'billing_ai_autocomplete',
        defaultValue: 'AI Autocomplete',
      });
    }
    list.push({
      key: 'billing_advanced_picture_editor',
      defaultValue: 'Advanced Picture Editor',
    });
    if (currentPricing?.image_generator) {
      list.push({
        key: 'billing_ai_images_per_month',
        defaultValue: 'AI Images per month',
        prefix: currentPricing?.image_generation_count,
      });
    }
    if (currentPricing?.generate_videos) {
      list.push({
        key: 'billing_ai_videos_per_month',
        defaultValue: 'AI Videos per month',
        prefix: currentPricing?.generate_videos,
      });
    }
    if (currentPricing?.clipping_minutes) {
      list.push({
        key: 'billing_clipping_minutes_per_month',
        defaultValue: 'minutes of AI video clipping per month',
        prefix: currentPricing?.clipping_minutes,
      });
    }
    return list;
  }, [tier, yearly]);

  const renderFeature = (feature: FeatureItem) => {
    const translatedText = feature.values
      ? t(feature.key, feature.defaultValue, feature.values)
      : t(feature.key, feature.defaultValue);
    if (feature.prefix === 'unlimited') {
      return `${t('billing_unlimited', 'Unlimited')} ${translatedText}`;
    }
    if (feature.prefix !== undefined) {
      return `${feature.prefix} ${translatedText}`;
    }
    return translatedText;
  };

  return features.map((feature) => ({
    key: feature.key,
    label: renderFeature(feature),
  }));
};

export const BillingFeatures: FC<{ tier: string; yearly?: boolean }> = ({
  tier,
  yearly,
}) => {
  const features = useBillingFeatures(tier, yearly);

  return (
    <div className="grid grid-cols-2 mobile:grid-cols-1 gap-y-[8px] gap-x-[32px]">
      {features.map((feature) => (
        <div key={feature.key} className="flex items-center gap-[8px]">
          <div>
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="17"
              height="17"
              viewBox="0 0 17 17"
              fill="none"
            >
              <path
                d="M11.825 0H4.84167C1.80833 0 0 1.80833 0 4.84167V11.8167C0 14.8583 1.80833 16.6667 4.84167 16.6667H11.8167C14.85 16.6667 16.6583 14.8583 16.6583 11.825V4.84167C16.6667 1.80833 14.8583 0 11.825 0ZM12.3167 6.41667L7.59167 11.1417C7.475 11.2583 7.31667 11.325 7.15 11.325C6.98333 11.325 6.825 11.2583 6.70833 11.1417L4.35 8.78333C4.10833 8.54167 4.10833 8.14167 4.35 7.9C4.59167 7.65833 4.99167 7.65833 5.23333 7.9L7.15 9.81667L11.4333 5.53333C11.675 5.29167 12.075 5.29167 12.3167 5.53333C12.5583 5.775 12.5583 6.16667 12.3167 6.41667Z"
                fill="currentColor"
              />
            </svg>
          </div>
          <div>{feature.label}</div>
        </div>
      ))}
    </div>
  );
};

export const FirstBillingComponent = () => {
  const androidTwa = useAndroidTwa();
  if (androidTwa) {
    return <AndroidTwaManagePlanNotice />;
  }
  return androidTwa === false ? <FirstBillingInner /> : null;
};
