'use client';

import { createContext, ReactNode, useContext, useEffect, useState } from 'react';
import { ANDROID_TWA_MANAGE_PLAN_MESSAGE } from '@gitroom/helpers/utils/android.twa';
import { persistAndroidTwa } from '@gitroom/helpers/utils/android.twa.client';

const AndroidTwaContext = createContext<boolean | null>(false);

export const AndroidTwaProvider = ({ children }: { children: ReactNode }) => {
  const [androidTwa, setAndroidTwa] = useState<boolean | null>(null);
  useEffect(() => {
    setAndroidTwa(persistAndroidTwa());
  }, []);

  return (
    <AndroidTwaContext.Provider value={androidTwa}>
      {children}
    </AndroidTwaContext.Provider>
  );
};

export const useAndroidTwa = () => useContext(AndroidTwaContext);

export const AndroidTwaManagePlanNotice = () => (
  <div
    role="status"
    className="rounded-[12px] border border-pdLine bg-pdSurface p-[16px] text-[14px] font-[600] text-newTextColor"
  >
    {ANDROID_TWA_MANAGE_PLAN_MESSAGE}
  </div>
);
