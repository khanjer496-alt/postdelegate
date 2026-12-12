'use client';

import { billingChoice } from '@gitroom/nestjs-libraries/database/prisma/subscriptions/pricing';
import { useSearchParams } from 'next/navigation';
import { FC, useCallback, useEffect } from 'react';

// Only an address on this app, so signing in can never send someone to
// another site or run a javascript: URL
export const sameOriginUrl = (url: string | null) => {
  if (!url) {
    return null;
  }
  try {
    // a path (/launches?x=1) is read against this app
    const parsed = new URL(url, window.location.origin);
    return parsed.origin === window.location.origin &&
      parsed.protocol === window.location.protocol
      ? parsed.toString()
      : null;
  } catch {
    return null;
  }
};

// A callback from a provider has no query from the pricing page. Use the
// same safe return URL as sign-in, but only send billing choices in email.
export const readBillingChoice = () => {
  if (typeof window === 'undefined') return;
  const direct = new URLSearchParams(window.location.search).get('returnUrl');
  if (direct) return billingChoice(direct);
  try {
    const stored = sameOriginUrl(window.localStorage.getItem('returnUrl'));
    if (stored) {
      const url = new URL(stored);
      return billingChoice(url.pathname + url.search);
    }
  } catch {
    // Private browsers can disable storage.
  }
};

const ReturnUrlComponent: FC = () => {
  const params = useSearchParams();
  const url = params.get('returnUrl');
  const marketing = params.has('lang');
  useEffect(() => {
    const returnUrl = sameOriginUrl(url);
    try {
      if (returnUrl) {
        window.localStorage.setItem('returnUrl', returnUrl);
      } else if (marketing && readBillingChoice()) {
        // A subsequent general trial click replaces an abandoned paid choice.
        window.localStorage.removeItem('returnUrl');
      }
    } catch {
      // The active page can still use its own returnUrl.
    }
  }, [url, marketing]);
  return null;
};
export const useReturnUrl = () => {
  return {
    getAndClear: useCallback(() => {
      const direct = new URLSearchParams(window.location.search).get('returnUrl');
      let data: string | null = null;
      try {
        data = window.localStorage.getItem('returnUrl');
        window.localStorage.removeItem('returnUrl');
      } catch {
        // A storage failure must never stop sign-in.
      }
      return sameOriginUrl(billingChoice(direct)?.path || null) || sameOriginUrl(data);
    }, []),
  };
};
export default ReturnUrlComponent;
