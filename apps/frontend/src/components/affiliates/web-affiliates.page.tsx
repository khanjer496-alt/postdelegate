'use client';

import { ReactNode, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAndroidTwa } from '@gitroom/frontend/components/layout/android.twa';

export function WebAffiliatesPage({ children }: { children: ReactNode }) {
  const androidTwa = useAndroidTwa();
  const router = useRouter();

  useEffect(() => {
    if (androidTwa) {
      router.replace('/settings');
    }
  }, [androidTwa, router]);

  return androidTwa === false ? children : null;
}
