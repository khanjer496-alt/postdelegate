'use client';

import { useVariables } from '../helpers/variable.context';
import i18next from './i18next';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { UseTranslationOptions } from 'react-i18next/index';

export function useT(ns?: string, options?: UseTranslationOptions<any>) {
  // Bind only this render on the server. Changing the shared i18next
  // instance here would leak one request's locale into another one.
  const { language } = useVariables();
  const { t } = useTranslation(
    ns,
    typeof window === 'undefined' && language ? { lng: language, ...options } : options
  );
  return t;
}

export function useTranslationSettings() {
  const [savedI18next, setSavedI18next] = useState(i18next);

  return savedI18next;
}
