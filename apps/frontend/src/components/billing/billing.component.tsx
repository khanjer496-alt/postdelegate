'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useCallback } from 'react';
import useSWR from 'swr';
import { LoadingComponent } from '@gitroom/frontend/components/layout/loading';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { MainBillingComponent } from './main.billing.component';
import {
  AndroidTwaManagePlanNotice,
  useAndroidTwa,
} from '@gitroom/frontend/components/layout/android.twa';
export const BillingComponent = () => {
  const androidTwa = useAndroidTwa();
  if (androidTwa === null) {
    return <LoadingComponent />;
  }
  return <BillingContent androidTwa={androidTwa} />;
};

const BillingContent = ({ androidTwa }: { androidTwa: boolean }) => {
  const t = useT();
  const from = useSearchParams().get('from');
  return (
    <>
      {from === 'slideshow-maker' && (
        <Link
          href="/studio/import-slideshow"
          className="w-fit text-sm text-textItemBlur underline underline-offset-4"
        >
          {t('slideshow_billing_return', 'Back to your slideshow')}
        </Link>
      )}
      {androidTwa ? <AndroidTwaManagePlanNotice /> : <WebBilling />}
    </>
  );
};

const useBillingResource = (path: string) => {
  const fetch = useFetch();
  const load = useCallback(
    async (key: string) => (await fetch(key)).json(),
    [fetch]
  );
  return useSWR(path, load);
};

const WebBilling = () => {
  const { isLoading: isLoadingTier } = useBillingResource(
    '/user/subscription/tiers'
  );
  const { isLoading: isLoadingSubscription, data: subscription } =
    useBillingResource('/user/subscription');
  if (isLoadingSubscription || isLoadingTier) {
    return <LoadingComponent />;
  }
  return <MainBillingComponent sub={subscription?.subscription} />;
};
