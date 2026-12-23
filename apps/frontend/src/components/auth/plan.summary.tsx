'use client';

import {
  billingChoice,
  pricing,
} from '@gitroom/nestjs-libraries/database/prisma/subscriptions/pricing';
import { useAndroidTwa } from '@gitroom/frontend/components/layout/android.twa';
import { useVariables } from '@gitroom/react/helpers/variable.context';
import { useT } from '@gitroom/react/translation/get.transation.service.client';

export function AuthPlanSummary({
  choice,
  signup = false,
}: {
  choice: ReturnType<typeof billingChoice>;
  signup?: boolean;
}) {
  const { billingEnabled } = useVariables();
  const androidTwa = useAndroidTwa();
  const t = useT();

  if (!billingEnabled || androidTwa !== false || (!choice && !signup))
    return null;

  const plan = choice?.tier && pricing[choice.tier];
  const note =
    signup && !choice?.pay
      ? t(
          'sign_up_trial_pause_note',
          '7 days free · no card · workspace pauses if no plan is chosen'
        )
      : t('auth_review_plan', 'Review your plan and price before checkout.');

  if (!plan)
    return <p className="mt-[8px] text-[14px] text-[#CBD0DB]">{note}</p>;

  return (
    <div className="mt-[12px] rounded-[12px] bg-white/[0.04] border border-[#343B4B] px-[16px] py-[12px]">
      <div className="flex flex-wrap items-center justify-between gap-x-[12px] font-semibold">
        <span className="text-[#C8FF4D]">{plan.label}</span>
        <bdi>
          ${choice.yearly ? plan.year_price : plan.month_price}{' '}
          {choice.yearly
            ? t('billing_per_year', '/ year')
            : t('billing_per_month', '/ month')}
        </bdi>
      </div>
      <p className="mt-[4px] text-[14px] leading-[20px] text-[#CBD0DB]">
        {note}
      </p>
    </div>
  );
}
