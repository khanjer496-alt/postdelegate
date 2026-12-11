// lastmod values for the XML sitemap. Cornerstone pages we edited on a known date get that
// date; everything else uses a conservative site-wide floor so we do not stamp today on
// every generated URL. Paths are English (no /{lang} prefix).
const DEFAULT_LASTMOD = '2026-11-26';

const LASTMOD: Record<string, string> = {
  '/': '2026-12-02',
  '/agents': '2026-12-02',
  '/free-trial': '2026-12-02',
  '/login': '2026-12-02',
  '/about': '2026-11-30',
  '/support': '2026-11-30',
  '/press': '2026-11-30',
  '/pricing': '2026-11-30',
  '/docs': '2026-12-02',
  '/docs/getting-started': '2026-12-02',
  '/docs/channels': '2026-11-30',
  '/docs/api/channels': '2026-11-30',
  '/tools': '2026-12-01',
  '/tools/tiktok-slideshow-maker': '2026-12-01',
  '/guides/bring-your-own-openai-key': '2026-12-11',
  '/alternatives/postiz': '2026-12-11',
  '/compare/postiz': '2026-12-11',
};

const LANGS = new Set(['ar', 'de', 'es', 'fr', 'it', 'pt']);

export const lastmodFor = (pathname: string): string => {
  const path = pathname.replace(/\/+$/, '') || '/';
  const parts = path.split('/').filter(Boolean);
  const bare = parts[0] && LANGS.has(parts[0]) ? (parts.slice(1).length ? `/${parts.slice(1).join('/')}` : '/') : path;
  return LASTMOD[bare] ?? LASTMOD[path] ?? DEFAULT_LASTMOD;
};
