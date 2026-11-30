'use client';

import { FC, ReactNode, useEffect, useState } from 'react';
import {
  ANDROID_TWA_MANAGE_PLAN_MESSAGE,
} from '@gitroom/helpers/utils/android.twa';
import {
  isAndroidTwaClient,
  persistAndroidTwa,
} from '@gitroom/helpers/utils/android.twa.client';

export const AndroidTwaSaver: FC = () => {
  useEffect(() => {
    persistAndroidTwa();
  }, []);
  return null;
};

export const useAndroidTwa = (serverHint = false) => {
  const [twa, setTwa] = useState(serverHint);
  useEffect(() => {
    setTwa(serverHint || persistAndroidTwa() || isAndroidTwaClient());
  }, [serverHint]);
  return twa;
};

export const AndroidTwaManagePlanNotice: FC<{ className?: string }> = ({
  className,
}) => (
  <div
    role="status"
    className={
      className ||
      'rounded-[12px] border border-pdLine bg-pdSurface p-[16px] text-[14px] font-[600] text-newTextColor'
    }
  >
    {ANDROID_TWA_MANAGE_PLAN_MESSAGE}
  </div>
);

// Hide a purchase CTA in the Android TWA. Children render on the web.
export const HideInAndroidTwa: FC<{
  children: ReactNode;
  serverHint?: boolean;
}> = ({ children, serverHint = false }) => {
  const twa = useAndroidTwa(serverHint);
  if (twa) {
    return null;
  }
  return <>{children}</>;
};
