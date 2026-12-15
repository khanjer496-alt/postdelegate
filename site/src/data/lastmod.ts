// Use dates of substantive edits. Omit unknown dates rather than guessing
// that an English edit also updated every translation or every template.
const LASTMOD: Record<string, string> = {
  '/docs/privacy': '2026-12-15',
  '/docs/mcp': '2026-12-12',
  '/docs/mcp/clients': '2026-12-12',
  '/login': '2026-12-02',
  '/about': '2026-11-30',
  '/support': '2026-11-30',
  '/press': '2026-11-30',
  '/docs': '2026-12-02',
  '/docs/getting-started': '2026-12-12',
  '/docs/channels': '2026-11-30',
  '/docs/api/channels': '2026-12-12',
  '/tools': '2026-12-12',
  '/demo': '2026-12-12',
  '/tools/social-media-scheduler-pricing': '2026-12-12',
  '/free-trial': '2026-12-12',
  '/bluesky-scheduler': '2026-12-12',
  '/compare': '2026-12-12',
  '/compare/buffer': '2026-12-12',
  '/compare/metricool': '2026-12-12',
  '/compare/publer-vs-buffer': '2026-12-12',
  '/compare/postiz-vs-buffer': '2026-12-12',
  '/google-business-scheduler': '2026-12-12',
  '/discord-scheduler': '2026-12-11',
  '/slack-scheduler': '2026-12-12',
};

const auditRelease = '2026-12-12';
for (const lang of ['', '/ar', '/de', '/es', '/fr', '/it', '/pt']) {
  LASTMOD[lang || '/'] = auditRelease;
  LASTMOD[lang + '/pricing'] = auditRelease;
  LASTMOD[lang + '/mcp'] = auditRelease;
  LASTMOD[lang + '/agents'] = auditRelease;
  LASTMOD[lang + '/grok-bot'] = auditRelease;
  LASTMOD[lang + '/muse'] = auditRelease;
  LASTMOD[lang + '/openbot'] = auditRelease;
}

for (const path of [
  '/docs/billing', '/docs/analytics', '/docs/channels/tiktok', '/docs/studio', '/tiktok-scheduler',
  '/tools/tiktok-character-counter', '/tools/tiktok-slideshow-maker', '/tools/image-resizer',
  '/tools/instagram-image-resizer', '/tools/bluesky-image-resizer', '/tools/linkedin-image-resizer',
  '/tools/pinterest-image-resizer', '/tools/twitch-image-resizer', '/tools/x-image-resizer',
  '/tools/youtube-image-resizer',
]) LASTMOD[path] = auditRelease;

export const lastmodFor = (pathname: string): string | undefined =>
  LASTMOD[pathname.replace(/\/+$/, '') || '/'];
