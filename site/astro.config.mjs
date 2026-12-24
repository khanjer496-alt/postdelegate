import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';
import { NOINDEX_PATHS } from './src/data/site.ts';
import { lastmodFor } from './src/data/lastmod.ts';
import { expandNetworkCopy } from './src/data/networks.ts';

function expandNetworkCopyPlugin() {
  return {
    name: 'expand-network-copy',
    enforce: 'pre',
    transform(code, id) {
      const path = id.split('?')[0];
      if (!path.endsWith('.md') || !path.includes('/pages/docs/')) return;
      const next = expandNetworkCopy(code);
      if (next !== code) return next;
    },
  };
}


export default defineConfig({
  site: 'https://postdelegate.com',
  output: 'static',
  trailingSlash: 'never',
  // Astro 7 changed this default from true to 'jsx', which stops collapsing
  // whitespace between elements. On this site that rewrote 1,271 inline runs -
  // </a> <a>, </span> <span> - and none of them showed, because every one sits
  // in a flex container where a whitespace-only text node renders as nothing.
  // The first such run written outside a flex container would lose its space
  // silently, with no error and no visible diff anywhere else. Pinned to the
  // behaviour the pages were written against; 'jsx' is a deliberate choice to
  // make, not one to inherit. Measured across the 477 pages: astro 5 emitted
  // 103,968 whitespace runs between tags, 'jsx' emits 5,403, true emits 97,393.
  compressHTML: true,
  build: { format: 'file', inlineStylesheets: 'auto' },
  // English at the root URLs, the other languages under /{lang}/ (src/i18n); the sitemap
  // groups each page with its translations for hreflang.
  integrations: [sitemap({
    filter: (page) => !NOINDEX_PATHS.includes(new URL(page).pathname.replace(/\/+$/, '')),
    i18n: { defaultLocale: 'en', locales: { en: 'en', es: 'es', pt: 'pt', de: 'de', fr: 'fr', ar: 'ar', it: 'it' } },
    serialize(item) {
      const pathname = new URL(item.url).pathname.replace(/\/+$/, '') || '/';
      const lastmod = lastmodFor(pathname);
      return lastmod ? { ...item, lastmod } : item;
    },
  })],
  vite: {
    plugins: [expandNetworkCopyPlugin(), tailwindcss()],
    // Bundle Astro's own dependencies into the prerender build. Vite leaves a package external
    // when it can be found from this folder, and from here that lookup reaches the application's
    // node_modules at the repository root: its older CommonJS `cookie` was loaded in place of
    // Astro's and the build stopped.
    environments: { prerender: { resolve: { noExternal: ['cookie', 'clsx', 'html-escaper', 'zod'] } } },
  },
});
