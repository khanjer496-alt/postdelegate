import i18next from './i18next';
import { fallbackLng } from './i18n.config';
export async function getT(ns?: string, options?: any) {
  if (options?.lng && !i18next.hasResourceBundle(options.lng, ns || 'translation')) {
    await i18next.loadLanguages(options.lng);
  }
  if (ns && !i18next.hasLoadedNamespace(ns)) {
    await i18next.loadNamespaces(ns);
  }
  return i18next.getFixedT(
    options?.lng || i18next.resolvedLanguage || fallbackLng,
    Array.isArray(ns) ? ns[0] : ns,
    options?.keyPrefix
  );
}
