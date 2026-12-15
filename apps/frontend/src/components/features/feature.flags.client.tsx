'use client';

import { createContext, FC, ReactNode, useContext } from 'react';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import type { FeatureFlags, FeatureKey } from './feature.flags';

const FeatureFlagsContext = createContext<FeatureFlags>({});

export const FeatureFlagsProvider: FC<{
  flags: FeatureFlags;
  children: ReactNode;
}> = ({ flags, children }) => (
  <FeatureFlagsContext.Provider value={flags}>
    {children}
  </FeatureFlagsContext.Provider>
);

// true when the parity feature is on for this request
export const useFeature = (key: FeatureKey) =>
  !!useContext(FeatureFlagsContext)[key];

// The same controls as the Messages page and its admin-only API. The
// classic layout doesn't provide V2 flags, so it has no inbox entry point.
export const useCanOpenMessages = () => {
  const enabled = useFeature('messages');
  const user = useUser();
  return enabled && (user?.role === 'ADMIN' || user?.role === 'SUPERADMIN');
};
