'use client';

import { billingChoice } from '@gitroom/nestjs-libraries/database/prisma/subscriptions/pricing';
import { useSearchParams } from 'next/navigation';
import { FC, useCallback, useEffect, useSyncExternalStore } from 'react';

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
      parsed.protocol === window.location.protocol &&
      !parsed.username &&
      !parsed.password
      ? parsed.toString()
      : null;
  } catch {
    return null;
  }
};

// A price is selected per tab. Ordinary app links (including Android sign-in)
// keep using the existing cross-tab handoff. Discard legacy shared plan links
// so a different tab's abandoned checkout can never override this one.
const billingKey = 'billingReturn';
const appReturnUrl = (value: string | null) => {
  const safe = sameOriginUrl(value);
  if (!safe) return null;
  const url = new URL(safe);
  return url.pathname === '/billing' && url.searchParams.has('intent')
    ? null
    : safe;
};

const singleTarget = (params: URLSearchParams) =>
  params.getAll('returnUrl').length === 1 ? params.get('returnUrl') : null;

const providerCallback = (params: URLSearchParams) =>
  !params.has('returnUrl') && !!params.get('provider') && !!params.get('code');

const reviewPath = (params: URLSearchParams) => {
  if (!providerCallback(params)) return singleTarget(params);
  try {
    return window.sessionStorage.getItem(billingKey);
  } catch {
    // Private browsers can disable storage.
    return null;
  }
};

export const readBillingChoice = () => {
  if (typeof window === 'undefined') return;
  return billingChoice(reviewPath(new URLSearchParams(window.location.search)));
};

// Session storage is only a snapshot taken on return from the provider.
// Next's search params already update the hook when the route changes.
const noSubscription = () => () => {};

// Carry only a validated, rebuilt review path between forms. Never copy
// OAuth codes, activation tokens or arbitrary query parameters into links.
export const useAuthPlan = () => {
  const params = useSearchParams();
  const path = useSyncExternalStore(
    noSubscription,
    () => reviewPath(params),
    () => singleTarget(params)
  );
  const choice = billingChoice(path);
  const authLink = (
    path:
      | '/auth'
      | '/auth/login'
      | '/auth/logout'
      | '/auth/activate'
      | '/auth/forgot'
  ) =>
    choice
      ? path + '?' + new URLSearchParams({ returnUrl: choice.path })
      : path;

  return { choice, authLink };
};

const ReturnUrlComponent: FC = () => {
  const params = useSearchParams();
  const target = singleTarget(params);
  const callback = providerCallback(params);
  useEffect(() => {
    if (callback) return;
    const choice = billingChoice(target);
    try {
      if (choice) window.sessionStorage.setItem(billingKey, choice.path);
      else window.sessionStorage.removeItem(billingKey);
    } catch {
      // Email sign-in and activation still carry the choice in the URL.
    }
    const returnUrl = appReturnUrl(target);
    try {
      if (returnUrl) window.localStorage.setItem('returnUrl', returnUrl);
    } catch {
      // The active page can still use its own returnUrl.
    }
  }, [target, callback]);
  return null;
};
export const useReturnUrl = () => {
  return {
    getAndClear: useCallback(() => {
      const choice = readBillingChoice();
      try {
        window.sessionStorage.removeItem(billingKey);
      } catch {
        // A storage failure must never stop sign-in.
      }
      let data: string | null = null;
      try {
        data = window.localStorage.getItem('returnUrl');
        window.localStorage.removeItem('returnUrl');
      } catch {
        // Storage may be unavailable.
      }
      return choice ? sameOriginUrl(choice.path) : appReturnUrl(data);
    }, []),
  };
};
export default ReturnUrlComponent;
