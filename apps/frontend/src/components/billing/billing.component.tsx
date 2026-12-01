'use client';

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
  if (androidTwa) {
    return <AndroidTwaManagePlanNotice />;
  }
  return <WebBilling />;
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
