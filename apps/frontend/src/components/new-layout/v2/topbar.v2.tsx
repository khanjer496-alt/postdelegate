'use client';

import { FC } from 'react';
import Link from 'next/link';
import { useVariables } from '@gitroom/react/helpers/variable.context';
import { useRenewal, trialDaysLeft } from '@gitroom/frontend/components/billing/trial.banner';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { Icon } from './icons.v2';
import { useAndroidTwa } from '@gitroom/frontend/components/layout/android.twa';

// the top bar's trial reminder, a quiet pill instead of a banner
export const TrialPillV2: FC<{ compact?: boolean }> = ({ compact }) => {
  const t = useT();
  const androidTwa = useAndroidTwa();
  const { billingEnabled } = useVariables();
  const { data: renewal } = useRenewal();
  if (!billingEnabled || !renewal?.trialing || !renewal.renewsAt) {
    return null;
  }
  const days = trialDaysLeft(renewal.renewsAt);
  const full =
    days === 0
      ? t('trial_countdown_today', 'Your trial ends today')
      : t('trial_days_left_short', 'Trial · {{days}} days left', { days });
  if (androidTwa !== false) {
    return (
      <span
        aria-label={full}
        title={full}
        className="flex items-center h-[44px] px-[2px] shrink-0"
      >
        <span className="flex items-center gap-[4px] h-[28px] px-[8px] rounded-full bg-pdSurface border border-pdLine text-[12px] font-[600] text-newTextColor whitespace-nowrap">
          <Icon name="hourglass" size={13} className="text-[#b39aff]" />
          {compact ? t('pd_trial_days_compact', '{{days}}d', { days }) : full}
        </span>
      </span>
    );
  }
  if (compact) {
    // phones: a short pill with a full-size tap area
    return (
      <Link
        href="/billing"
        aria-label={full}
        title={full}
        className="flex items-center h-[44px] px-[2px] shrink-0"
      >
        <span className="flex items-center gap-[4px] h-[28px] px-[8px] rounded-full bg-pdSurface border border-pdLine text-[12px] font-[600] text-newTextColor whitespace-nowrap">
          <Icon name="hourglass" size={13} className="text-[#b39aff]" />
          {t('pd_trial_days_compact', '{{days}}d', { days })}
        </span>
      </Link>
    );
  }
  return (
    <Link
      href="/billing"
      className="flex items-center gap-[6px] h-[32px] px-[10px] rounded-[8px] bg-pdSurface border border-pdLine text-[12px] font-[600] text-newTextColor whitespace-nowrap hover:border-pdLine2"
    >
      <Icon name="hourglass" size={14} className="text-[#b39aff]" />
      {full}
    </Link>
  );
};
