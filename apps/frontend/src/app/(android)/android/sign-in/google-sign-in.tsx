'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

const buttonClassName =
  'min-h-[44px] rounded-[8px] bg-btnCta px-4 py-2 text-center font-semibold text-btnCtaText hover:bg-btnCtaHover focus-visible:ring-2 focus-visible:ring-btnPrimary disabled:opacity-50';

export function googleAuthorizationDestination(value: string) {
  try {
    const url = new URL(value);
    if (
      url.origin === 'https://accounts.google.com' &&
      url.pathname === '/o/oauth2/v2/auth' &&
      !url.username &&
      !url.password &&
      !url.hash
    ) {
      return url.href;
    }
  } catch {
    // A backend error body is not an OAuth destination.
  }
  return null;
}

export function AndroidGoogleSignIn({
  returnPath,
  hasBrowserSession,
}: {
  returnPath: string;
  hasBrowserSession: boolean;
}) {
  const inFlight = useRef(false);
  const started = useRef(false);
  const [needsSignOut, setNeedsSignOut] = useState(hasBrowserSession);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  const begin = useCallback(async (signOut: boolean) => {
    if (inFlight.current) return;
    inFlight.current = true;
    started.current = true;
    setPending(true);
    setFailed(false);

    try {
      if (signOut) {
        // The existing Google callback accepts a sign-in only without an auth
        // cookie. Clear it only after the browser user explicitly opts in.
        const logout = await fetch('/auth/logout', {
          credentials: 'same-origin',
          cache: 'no-store',
          referrerPolicy: 'no-referrer',
        });
        const next = new URL(logout.url);
        if (
          !logout.ok ||
          next.origin !== window.location.origin ||
          next.pathname !== '/auth/login'
        ) {
          throw new Error('Browser sign-out failed');
        }
        setNeedsSignOut(false);
      }

      const response = await fetch('/api/auth/oauth/GOOGLE', {
        credentials: 'same-origin',
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
      });
      const destination = response.ok
        ? googleAuthorizationDestination(await response.text())
        : null;
      if (!destination) throw new Error('Google sign-in is unavailable');

      // The existing sign-in callback consumes this same-origin return path.
      // It contains only the validated Android PKCE challenge and state.
      window.localStorage.setItem(
        'returnUrl',
        new URL(returnPath, window.location.origin).href
      );
      window.location.assign(destination);
    } catch {
      setFailed(true);
      setPending(false);
      inFlight.current = false;
    }
  }, [returnPath]);

  useEffect(() => {
    if (!hasBrowserSession && !started.current) {
      void begin(false);
    }
  }, [begin, hasBrowserSession]);

  return (
    <>
      <h1 className="text-2xl font-semibold">Sign in with Google</h1>
      {needsSignOut && (
        <p className="text-textItemBlur">
          This browser is already signed in to PostDelegate. Sign out here
          before continuing with Google.
        </p>
      )}
      {!needsSignOut && !failed && (
        <p role="status" className="text-textItemBlur">Opening Google…</p>
      )}
      {failed && (
        <p role="alert" className="text-textItemBlur">
          Couldn’t open Google sign-in. Try again.
        </p>
      )}
      {(needsSignOut || failed) && (
        <button
          type="button"
          className={buttonClassName}
          disabled={pending}
          onClick={() => void begin(needsSignOut)}
        >
          {pending ? 'Opening Google…' : needsSignOut ? 'Sign out and continue with Google' : 'Try again'}
        </button>
      )}
    </>
  );
}
