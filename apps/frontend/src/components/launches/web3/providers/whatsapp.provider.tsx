'use client';

import React, { FC, useEffect, useMemo, useRef, useState } from 'react';
import { Web3ProviderInterface } from '@gitroom/frontend/components/launches/web3/web3.provider.interface';
import { Input } from '@gitroom/react/form/input';
import { Button } from '@gitroom/react/form/button';
import { useT } from '@gitroom/react/translation/get.transation.service.client';

// What the backend's generateAuthUrl hands the launcher
type Launch = { state: string; appId: string; configId: string; version: string };

const readLaunch = (nonce: string): Launch | undefined => {
  try {
    const launch = JSON.parse(nonce);
    return launch?.state && launch?.appId && launch?.configId ? launch : undefined;
  } catch (err) {
    return undefined;
  }
};

// Meta's session info comes from its own windows only
const FROM_FACEBOOK = /^https:\/\/([a-z0-9-]+\.)?facebook\.com$/;

declare global {
  interface Window {
    FB?: any;
    fbAsyncInit?: () => void;
  }
}

// Meta's JS SDK, loaded once, from Meta, when the launcher opens
const loadSdk = (launch: Launch) =>
  new Promise<any>((resolve, reject) => {
    const init = () => {
      window.FB.init({ appId: launch.appId, autoLogAppEvents: true, xfbml: false, version: launch.version });
      resolve(window.FB);
    };
    if (window.FB) return init();
    window.fbAsyncInit = init;
    const script = document.createElement('script');
    script.src = 'https://connect.facebook.net/en_US/sdk.js';
    script.async = true;
    script.crossOrigin = 'anonymous';
    script.onerror = () => reject(new Error('sdk'));
    document.body.appendChild(script);
  });

// WhatsApp Embedded Signup with Meta's JS SDK: FB.login with the WhatsApp
// configuration, and the account and number the customer finished the signup
// with from Meta's session info. Both go to the backend with the code, which
// checks them against what the token was granted
export const WhatsappProvider: FC<Web3ProviderInterface> = ({ onComplete, nonce }) => {
  const t = useT();
  const launch = useMemo(() => readLaunch(nonce), [nonce]);
  const session = useRef<{ wabaId?: string; phoneNumberId?: string }>({});
  const [pin, setPin] = useState('');
  const [step, setStep] = useState<'init' | 'signup' | 'error'>('init');
  const [error, setError] = useState('');
  // loaded as the launcher opens, so the click opens Meta's window directly
  // (a popup opened after a wait is blocked)
  const sdk = useRef<Promise<any> | undefined>(undefined);

  useEffect(() => {
    if (launch) sdk.current = loadSdk(launch);
    sdk.current?.catch(() => undefined);
  }, [launch]);

  useEffect(() => {
    const listen = (event: MessageEvent) => {
      if (!FROM_FACEBOOK.test(event.origin)) return;
      let data: any;
      try {
        data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
      } catch (err) {
        return;
      }
      if (data?.type !== 'WA_EMBEDDED_SIGNUP') return;
      if (data.event === 'FINISH') {
        session.current = {
          wabaId: data.data?.waba_id ? String(data.data.waba_id) : undefined,
          phoneNumberId: data.data?.phone_number_id ? String(data.data.phone_number_id) : undefined,
        };
      } else if (data.event === 'FINISH_ONLY_WABA') {
        session.current = { wabaId: data.data?.waba_id ? String(data.data.waba_id) : undefined };
      }
    };
    window.addEventListener('message', listen);
    return () => window.removeEventListener('message', listen);
  }, []);

  const start = async () => {
    if (!launch) return;
    if (pin && !/^\d{6}$/.test(pin)) {
      setError(t('whatsapp_pin_invalid', 'The PIN has 6 digits.'));
      setStep('error');
      return;
    }
    setStep('signup');
    // Meta's session info can arrive just after the login callback: wait a
    // moment for it, the backend refuses an ambiguous signup without it
    const finish = (code: string, waited = 0) => {
      if (!session.current.phoneNumberId && waited < 2000) {
        setTimeout(() => finish(code, waited + 200), 200);
        return;
      }
      onComplete(
        btoa(
          JSON.stringify({
            code,
            wabaId: session.current.wabaId,
            phoneNumberId: session.current.phoneNumberId,
            ...(pin ? { pin } : {}),
          })
        ),
        launch.state
      );
    };
    try {
      const FB = window.FB || (await (sdk.current || loadSdk(launch)));
      session.current = {};
      FB.login(
        (response: any) => {
          const code = response?.authResponse?.code;
          if (!code) {
            setError(t('whatsapp_signup_cancelled', 'The WhatsApp signup was not finished.'));
            setStep('error');
            return;
          }
          finish(code);
        },
        {
          config_id: launch.configId,
          response_type: 'code',
          override_default_response_type: true,
          extras: { setup: {}, featureType: '', sessionInfoVersion: '3' },
        }
      );
    } catch (err) {
      setError(t('whatsapp_sdk_failed', "Meta's signup window could not be opened. Allow facebook.com in this browser and try again."));
      setStep('error');
    }
  };

  if (!launch) {
    return (
      <div className="pt-[16px] text-center">
        {t('could_not_connect_to_platform', 'Could not connect to the platform')}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-[16px] pt-[16px]">
      {step === 'error' && <div className="text-red-500 text-center">{error}</div>}
      <div className="text-[14px]">
        {t(
          'whatsapp_signup_intro',
          "Meta's window opens to pick or create your WhatsApp Business Account and phone number. Finish it with one account and one number."
        )}
      </div>
      <Input
        label={t('whatsapp_pin', 'Two-step verification PIN (6 digits)')}
        value={pin}
        name="whatsappPin"
        type="password"
        inputMode="numeric"
        autoComplete="off"
        maxLength={6}
        disableForm={true}
        onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
      />
      <div className="text-[12.5px] opacity-70">
        {t(
          'whatsapp_pin_hint',
          'Only for a number that is new to the WhatsApp Cloud API: it is registered with this PIN, which PostDelegate does not keep. Leave it empty for a number that already sends, or register it in WhatsApp Manager.'
        )}
      </div>
      <Button className="w-full" disabled={step === 'signup'} onClick={start}>
        {step === 'signup'
          ? t('whatsapp_signup_open', 'Finish the signup in the Meta window…')
          : t('whatsapp_signup_start', 'Continue with Meta')}
      </Button>
    </div>
  );
};
