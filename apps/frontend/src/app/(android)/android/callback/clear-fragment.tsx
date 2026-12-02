'use client';

import { useEffect } from 'react';

export function ClearAndroidCallbackFragment(): null {
  useEffect(() => {
    if (window.location.hash) {
      window.history.replaceState(
        window.history.state,
        '',
        window.location.pathname
      );
    }
  }, []);
  return null;
}
