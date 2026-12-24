import type { Lang } from '../i18n';
import { agentGuideNoindexPaths } from './agent-guides';

export const SITE = {
 name:'PostDelegate',url:'https://postdelegate.com',app:'https://app.postdelegate.com',
 signup:'https://app.postdelegate.com/auth',login:'https://app.postdelegate.com/auth/login',
 email:'support@postdelegate.com',source:'https://github.com/khanjer496-alt/postdelegate-app',
 tagline:'Your social media. All in one clear calendar.',
 legal:{terms:'https://app.postdelegate.com/legal/terms/',privacy:'https://app.postdelegate.com/legal/privacy/',
 dataDeletion:'https://app.postdelegate.com/legal/data-deletion',licenses:'/licenses',
 dpa:'https://app.postdelegate.com/legal/dpa/',subprocessors:'https://app.postdelegate.com/legal/subprocessors/',
 security:'/about#security'},operator:'Nasida Apps LLC',address:'30 N Gould St, Ste R, Sheridan, WY 82801, USA',
 foundingDate:'2026-09-09',
 postal:{streetAddress:'30 N Gould St, Ste R',addressLocality:'Sheridan',addressRegion:'WY',postalCode:'82801',addressCountry:'US'},
} as const;
// Sign-up calls to action. Every plan starts with a 7-day free trial that needs no card.
export const CTA_LABEL='Start your 7-day free trial';
export const CTA_SHORT='Start free trial';
export const CTA_NOTE='No credit card required';
// A billing choice preselects the app's review screen. A link never starts a trial or checkout.
export const authHref = (lang: Lang, action: 'login' | 'trial' | 'pay', plan?: string, period?: 'monthly' | 'yearly') => {
  const url = new URL(action === 'login' ? SITE.login : SITE.signup);
  url.searchParams.set('lang', lang);
  if (action === 'pay' || (action === 'trial' && plan)) {
    const choice = new URLSearchParams({ intent: action });
    if (plan && period) {
      choice.set('plan', plan);
      choice.set('period', period);
    }
    url.searchParams.set('returnUrl', '/billing?' + choice);
  }
  return url.href;
};
export const PAY_HREF = authHref('en', 'pay');
export const CTA_PAY='Pay now';
// Official PostDelegate profiles: Organization `sameAs` on every page and the footer links.
// The Telegram bot is a product integration, not a social profile, so it is not listed.
export const SOCIAL_PROFILES = [
  { name: 'DEV', href: 'https://dev.to/postdelegate' },
  { name: 'Hashnode', href: 'https://hashnode.com/@postdelegate' },
  { name: 'Medium', href: 'https://medium.com/@postdelegate_app' },
  { name: 'Bluesky', href: 'https://bsky.app/profile/postdelegate.com' },
  { name: 'YouTube', href: 'https://www.youtube.com/@postdelegate' },
  { name: 'LinkedIn', href: 'https://www.linkedin.com/company/postdelegate' },
  { name: 'GitHub', href: 'https://github.com/khanjer496-alt/postdelegate-app' },
] as const;
// Template pages Google never showed (0 impressions in Search Console, 12 Sep–11 Dec 2026): network
// pages in other languages, competitor-vs-competitor comparisons and per-network tools. They stay
// published and linked, but are noindexed and left out of the sitemap so search engines judge the site
// on its stronger pages. Take a path out of this list when its page gets real, specific content.
export const SEARCH_PRUNED_PATHS: string[] = [
  '/ar/bluesky-scheduler', '/ar/devto-scheduler', '/ar/discord-scheduler', '/ar/dribbble-scheduler',
  '/ar/hashnode-scheduler', '/ar/kick-scheduler', '/ar/lemmy-scheduler', '/ar/listmonk-scheduler',
  '/ar/mastodon-scheduler', '/ar/nostr-scheduler', '/ar/slack-scheduler', '/ar/telegram-scheduler',
  '/ar/tumblr-scheduler', '/ar/twitch-scheduler', '/compare/blotato-vs-mixpost',
  '/compare/blotato-vs-post-bridge', '/compare/blotato-vs-publer', '/compare/mixpost-vs-publer',
  '/compare/post-bridge-vs-publer', '/compare/postiz-vs-post-bridge', '/compare/postiz-vs-publer',
  '/compare/publer-vs-metricool', '/de/bluesky-scheduler', '/de/devto-scheduler', '/de/discord-scheduler',
  '/de/dribbble-scheduler', '/de/hashnode-scheduler', '/de/mastodon-scheduler', '/de/medium-scheduler',
  '/de/nostr-scheduler', '/de/twitch-scheduler', '/de/wordpress-scheduler', '/de/youtube-scheduler',
  '/es/bluesky-scheduler', '/es/devto-scheduler', '/es/dribbble-scheduler', '/es/google-business-scheduler',
  '/es/hashnode-scheduler', '/es/lemmy-scheduler', '/es/medium-scheduler', '/es/nostr-scheduler',
  '/es/telegram-scheduler', '/fr/bluesky-scheduler', '/fr/devto-scheduler', '/fr/dribbble-scheduler',
  '/fr/google-business-scheduler', '/fr/hashnode-scheduler', '/fr/listmonk-scheduler',
  '/fr/medium-scheduler', '/fr/nostr-scheduler', '/fr/telegram-scheduler', '/fr/twitch-scheduler',
  '/fr/wordpress-scheduler', '/it/bluesky-scheduler', '/it/google-business-scheduler',
  '/it/mastodon-scheduler', '/it/medium-scheduler', '/it/wordpress-scheduler', '/it/youtube-scheduler',
  '/pt/bluesky-scheduler', '/pt/devto-scheduler', '/pt/dribbble-scheduler', '/pt/google-business-scheduler',
  '/pt/hashnode-scheduler', '/pt/kick-scheduler', '/pt/lemmy-scheduler', '/pt/listmonk-scheduler',
  '/pt/medium-scheduler', '/pt/nostr-scheduler', '/pt/telegram-scheduler', '/pt/tumblr-scheduler',
  '/tools/bluesky-character-counter', '/tools/dribbble-image-resizer', '/tools/facebook-character-counter',
  '/tools/google-business-character-counter', '/tools/kick-character-counter',
  '/tools/linkedin-character-counter', '/tools/mastodon-image-resizer', '/tools/pinterest-character-counter',
  '/tools/youtube-character-counter',
];
// Pages kept out of search and the sitemap. A scheduler page for a network that is not switched on
// yet is added to this array, and comes out when its network goes live. Agent×network templates (see
// agentGuideNoindexPaths) and SEARCH_PRUNED_PATHS stay published but are noindexed and omitted from
// the sitemap.
export const NOINDEX_PATHS: string[] = [...agentGuideNoindexPaths(), ...SEARCH_PRUNED_PATHS];

// The page's own path, from Astro.url.pathname, as the site writes URLs:
// no .html, no trailing slash, "/" for the home page.
//
// Built with build.format 'file', so every page is a file: /pricing.html, and
// the home page is /index.html. Astro 5 reported the home page's pathname as
// "/", Astro 7 reports "/index.html" - which turned the home page's canonical
// and og:url into https://postdelegate.com/index and dropped its hreflang
// alternates, because the path no longer matched TRANSLATED_PATHS. Hence the
// /index step, and hence one helper rather than the copy in each layout.
export const pagePath = (url: URL): string =>
  url.pathname.replace(/\.html$/, '').replace(/\/index$/, '/').replace(/\/+$/, '') || '/';
