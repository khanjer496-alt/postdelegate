// Use dates of substantive edits. Omit unknown dates rather than guessing
// that an English edit also updated every translation or every template.
const LASTMOD: Record<string, string> = {
  '/docs/privacy': '2026-12-15',
  '/docs/mcp': '2026-12-12',
  '/docs/mcp/clients': '2026-12-12',
  '/login': '2026-12-02',
  '/support': '2026-11-30',
  '/press': '2026-11-30',
  '/tools': '2026-12-12',
  '/demo': '2026-12-12',
  '/tools/social-media-scheduler-pricing': '2026-12-12',
  '/free-trial': '2026-12-12',
  '/bluesky-scheduler': '2026-12-12',
  '/compare': '2026-12-12',
  '/google-business-scheduler': '2026-12-12',
  '/discord-scheduler': '2026-12-11',
  '/slack-scheduler': '2026-12-12',
};

const metaRelease = '2026-12-16';
const auditRelease = '2026-12-12';
for (const lang of ['', '/ar', '/de', '/es', '/fr', '/it', '/pt']) {
  LASTMOD[lang || '/'] = metaRelease;
  LASTMOD[lang + '/pricing'] = metaRelease;
  LASTMOD[lang + '/about'] = metaRelease;
  LASTMOD[lang + '/alternatives'] = metaRelease;
  LASTMOD[lang + '/platforms'] = metaRelease;
  LASTMOD[lang + '/instagram-scheduler'] = metaRelease;
  LASTMOD[lang + '/threads-scheduler'] = metaRelease;
  LASTMOD[lang + '/mcp'] = auditRelease;
  LASTMOD[lang + '/agents'] = auditRelease;
  LASTMOD[lang + '/grok-bot'] = auditRelease;
  LASTMOD[lang + '/muse'] = auditRelease;
  LASTMOD[lang + '/openbot'] = auditRelease;
}

for (const path of [
  '/docs/billing', '/docs/channels/tiktok', '/docs/studio', '/tiktok-scheduler',
  '/tools/tiktok-character-counter', '/tools/tiktok-slideshow-maker', '/tools/image-resizer',
  '/tools/bluesky-image-resizer', '/tools/linkedin-image-resizer',
  '/tools/pinterest-image-resizer', '/tools/twitch-image-resizer', '/tools/x-image-resizer',
  '/tools/youtube-image-resizer',
]) LASTMOD[path] = auditRelease;

for (const path of [
  '/changelog', '/roadmap', '/facebook-scheduler',
  '/docs', '/docs/getting-started', '/docs/channels', '/docs/api/channels', '/docs/analytics',
  '/docs/posts', '/docs/channels/instagram', '/docs/channels/threads', '/docs/channels/facebook',
  '/docs/channels/coming-soon',
  '/tools/instagram-character-counter', '/tools/instagram-image-resizer', '/tools/threads-character-counter',
  '/tools/post-preview', '/tools/thread-splitter',
  '/guides/schedule-social-media-posts-with-chatgpt', '/guides/schedule-social-media-posts-with-claude',
  '/guides/social-media-character-limits', '/guides/social-media-mcp-server',
  '/alternatives/coschedule', '/alternatives/post-planner', '/alternatives/postiz',
  '/alternatives/recurpost', '/alternatives/rella',
  '/compare/agorapulse', '/compare/buffer', '/compare/coschedule', '/compare/hootsuite',
  '/compare/later', '/compare/loomly', '/compare/metricool', '/compare/planable', '/compare/postiz',
  '/compare/postiz-vs-blotato', '/compare/postiz-vs-buffer', '/compare/postiz-vs-mixpost',
  '/compare/postiz-vs-post-bridge', '/compare/postiz-vs-zernio', '/compare/publer',
  '/compare/publer-vs-buffer', '/compare/publer-vs-metricool', '/compare/sendible',
  '/compare/socialbee', '/compare/sprout-social', '/compare/typefully', '/compare/vista-social',
  '/compare/zoho-social',
]) LASTMOD[path] = metaRelease;

export const lastmodFor = (pathname: string): string | undefined =>
  LASTMOD[pathname.replace(/\/+$/, '') || '/'];
