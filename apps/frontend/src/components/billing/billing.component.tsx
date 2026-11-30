'use client';

import { useCallback, useEffect } from 'react';
import useSWR from 'swr';
import { LoadingComponent } from '@gitroom/frontend/components/layout/loading';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { MainBillingComponent } from './main.billing.component';
import { useAndroidTwa, AndroidTwaManagePlanNotice } from '@gitroom/frontend/components/layout/android.twa';
export const BillingComponent = ({ androidTwa: androidTwaHint = false }: { androidTwa?: boolean } = {}) => {
  const androidTwa = useAndroidTwa(androidTwaHint);
  const fetch = useFetch();
  const load = useCallback(async (path: string) => {
    return await (await fetch(path)).json();
  }, []);
  const { isLoading: isLoadingTier, data: tiers } = useSWR(
    '/user/subscription/tiers',
    load
  );
  const { isLoading: isLoadingSubscription, data: subscription } = useSWR(
    '/user/subscription',
    load
  );
  if (androidTwa) {
    return <AndroidTwaManagePlanNotice />;
  }
  if (isLoadingSubscription || isLoadingTier) {
    return <LoadingComponent />;
  }
  return <MainBillingComponent sub={subscription?.subscription} />;
};
