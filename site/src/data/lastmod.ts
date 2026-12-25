// Use dates of substantive edits. Omit unknown dates rather than guessing
// that an English edit also updated every translation or every template.
const LASTMOD: Record<string, string> = {
  '/docs/privacy': '2026-12-15',
  '/login': '2026-12-02',
  '/support': '2026-11-30',
  '/press': '2026-11-30',
  '/tools': '2026-12-12',
  '/demo': '2026-12-12',
  '/tools/social-media-scheduler-pricing': '2026-12-12',
  '/free-trial': '2026-12-12',
  '/bluesky-scheduler': '2026-12-12',
  '/google-business-scheduler': '2026-12-12',
  '/discord-scheduler': '2026-12-11',
  '/slack-scheduler': '2026-12-12',
};

const metaRelease = '2026-12-16';
const auditRelease = '2026-12-12';
// Rival plans, limits and licenses re-read, and PostDelegate's listing in Claude's directory.
const factsRelease = '2026-12-23';
// The Claude plugin, and what Medium and TikTok posts need.
const pluginRelease = '2026-12-24';
const visibilityRelease = '2026-12-24';
// The home page rewritten around approving what an assistant drafts, and client reports on the plan cards.
const homeRelease = '2026-12-25';
for (const lang of ['', '/ar', '/de', '/es', '/fr', '/it', '/pt']) {
  LASTMOD[lang || '/'] = metaRelease;
  LASTMOD[lang + '/pricing'] = metaRelease;
  LASTMOD[lang + '/about'] = metaRelease;
  LASTMOD[lang + '/alternatives'] = metaRelease;
  LASTMOD[lang + '/platforms'] = metaRelease;
  LASTMOD[lang + '/instagram-scheduler'] = metaRelease;
  LASTMOD[lang + '/threads-scheduler'] = metaRelease;
  LASTMOD[lang + '/mcp'] = factsRelease;
  LASTMOD[lang + '/agents'] = factsRelease;
  LASTMOD[lang + '/claude-cowork'] = factsRelease;
  LASTMOD[lang + '/compare'] = factsRelease;
  LASTMOD[lang + '/medium-scheduler'] = pluginRelease;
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
  '/roadmap', '/facebook-scheduler',
  '/docs/getting-started', '/docs/channels', '/docs/api/channels', '/docs/analytics',
  '/docs/posts', '/docs/channels/instagram', '/docs/channels/threads', '/docs/channels/facebook',
  '/docs/channels/coming-soon',
  '/tools/instagram-character-counter', '/tools/instagram-image-resizer', '/tools/threads-character-counter',
  '/tools/post-preview', '/tools/thread-splitter',
  '/guides/schedule-social-media-posts-with-chatgpt',
  '/guides/social-media-character-limits', '/guides/social-media-mcp-server',
  '/alternatives/coschedule', '/alternatives/post-planner',
  '/alternatives/recurpost', '/alternatives/rella',
  '/compare/agorapulse', '/compare/buffer', '/compare/coschedule', '/compare/hootsuite',
  '/compare/later', '/compare/loomly', '/compare/metricool', '/compare/planable', '/compare/publer',
  '/compare/publer-vs-buffer', '/compare/publer-vs-metricool', '/compare/sendible',
  '/compare/socialbee', '/compare/sprout-social', '/compare/typefully', '/compare/vista-social',
  '/compare/zoho-social',
]) LASTMOD[path] = metaRelease;

for (const path of [
  '/docs', '/docs/mcp/tools', '/docs/api/studio', '/status',
  '/guides', '/guides/schedule-social-media-posts-with-claude',
  '/alternatives/postiz', '/best/bluesky-schedulers', '/best/mastodon-schedulers', '/best/social-media-mcp-servers',
  '/best/social-media-scheduling-apis', '/best/social-media-schedulers-for-multiple-accounts',
  '/best/social-media-schedulers-free-trial-no-credit-card',
  '/compare/blotato-vs-buffer', '/compare/blotato-vs-metricool', '/compare/blotato-vs-zernio',
  '/compare/buffer-vs-mixpost', '/compare/buffer-vs-post-bridge', '/compare/buffer-vs-zernio',
  '/compare/metricool-vs-mixpost', '/compare/metricool-vs-post-bridge', '/compare/metricool-vs-postiz',
  '/compare/metricool-vs-zernio', '/compare/mixpost-vs-post-bridge', '/compare/mixpost-vs-zernio',
  '/compare/post-bridge', '/compare/post-bridge-vs-zernio', '/compare/postiz', '/compare/postiz-vs-blotato',
  '/compare/postiz-vs-buffer', '/compare/postiz-vs-mixpost', '/compare/postiz-vs-post-bridge',
  '/compare/postiz-vs-zernio', '/compare/publer-vs-zernio',
]) LASTMOD[path] = factsRelease;

for (const path of [
  '/changelog', '/docs/mcp', '/docs/mcp/claude', '/docs/mcp/clients', '/docs/mcp/agent-files', '/docs/channels/medium',
  '/guides/bulk-schedule-social-posts-csv', '/guides/cross-post-blog-articles', '/guides/cross-post-to-medium-and-hashnode',
]) LASTMOD[path] = pluginRelease;

// Guides with no release above: the day of each guide's last real edit in git. Site-wide one-line
// fixes are not counted.
for (const path of [
  '/guides/ai-social-media-agent-guardrails', '/guides/discord-announcement-scheduling', '/guides/nostr-scheduling',
  '/guides/schedule-dev-to-articles', '/guides/schedule-wordpress-posts', '/guides/slack-scheduled-announcements',
  '/guides/telegram-channel-scheduling',
]) LASTMOD[path] = '2026-11-01';
for (const path of ['/guides/client-approval-workflow', '/guides/schedule-bluesky-posts']) LASTMOD[path] = '2026-11-07';
for (const path of ['/guides/schedule-youtube-videos', '/guides/twitch-and-kick-chat-announcements']) LASTMOD[path] = '2026-11-14';
// The day its Buffer and Metricool facts were last re-read.
LASTMOD['/compare/buffer-vs-metricool'] = auditRelease;

// Facts re-read against the code and vendor pages, a Claude and Instagram guide, and a Blotato page.
for (const lang of ['', '/ar', '/de', '/es', '/fr', '/it', '/pt']) {
  LASTMOD[lang || '/'] = homeRelease;
  for (const page of [
    '/agents', '/alternatives', '/api', '/claude-cowork', '/codex', '/compare', '/mcp', '/platforms',
  ]) LASTMOD[lang + page] = visibilityRelease;
  LASTMOD[lang + '/pricing'] = homeRelease;
}
for (const path of [
  '/best/bluesky-schedulers', '/best/mastodon-schedulers', '/best/social-media-schedulers-for-multiple-accounts',
  '/best/social-media-schedulers-free-trial-no-credit-card', '/bluesky-scheduler', '/linkedin-scheduler',
  '/pinterest-scheduler', '/threads-scheduler', '/tiktok-scheduler', '/tools/caption-checker', '/docs', '/docs/ai',
  '/docs/api', '/docs/api/channels', '/docs/api/posts', '/docs/approvals', '/docs/billing', '/docs/bulk-import',
  '/docs/channels/instagram', '/docs/channels/tiktok', '/docs/channels/x', '/docs/getting-started', '/docs/mcp',
  '/docs/mcp/agent-files', '/docs/mcp/chatgpt', '/docs/mcp/claude', '/docs/mcp/tools', '/docs/studio', '/guides',
  '/guides/bulk-schedule-social-posts-csv', '/guides/client-approval-workflow', '/guides/schedule-bluesky-posts',
  '/guides/schedule-instagram-posts-with-claude', '/guides/schedule-social-media-posts-with-chatgpt',
  '/guides/schedule-social-media-posts-with-claude', '/guides/social-media-mcp-server', '/alternatives/blotato',
  '/alternatives/coschedule', '/alternatives/postiz', '/best', '/best/social-media-mcp-servers',
  '/best/social-media-scheduling-apis', '/compare/agorapulse', '/compare/blotato-vs-buffer',
  '/compare/blotato-vs-metricool', '/compare/blotato-vs-mixpost', '/compare/blotato-vs-post-bridge',
  '/compare/blotato-vs-publer', '/compare/blotato-vs-zernio', '/compare/coschedule', '/compare/post-bridge',
  '/compare/postiz', '/compare/postiz-vs-blotato',
]) LASTMOD[path] = visibilityRelease;

// Three comparisons and the Buffer MCP page, with the pages that link to them.
for (const path of [
  '/compare', '/compare/ayrshare', '/compare/buffer', '/compare/post-bridge', '/compare/postgale', '/compare/trypost',
  '/alternatives', '/alternatives/buffer-with-mcp', '/guides/social-media-mcp-server',
]) LASTMOD[path] = '2026-12-25';

// The REST API takes the key with or without Bearer, and the date check tells when a date has passed.
for (const path of [
  '/api', '/ar/api', '/de/api', '/es/api', '/fr/api', '/it/api', '/pt/api', '/mcp', '/docs/api', '/docs/mcp', '/docs/mcp/tools',
  '/guides/schedule-social-media-posts-with-claude', '/guides/social-media-mcp-server',
]) LASTMOD[path] = '2026-12-25';

// AI on the visitor's own assistant first, with an OpenAI key as an option.
for (const lang of ['', '/ar', '/de', '/es', '/fr', '/it', '/pt']) {
  LASTMOD[lang + '/about'] = homeRelease;
  LASTMOD[lang + '/alternatives'] = homeRelease;
}
for (const path of [
  '/alternatives/blotato', '/alternatives/buffer-with-mcp', '/alternatives/postiz', '/compare/agorapulse',
  '/compare/ayrshare', '/compare/buffer', '/compare/coschedule', '/compare/hootsuite', '/compare/later',
  '/compare/loomly', '/compare/metricool', '/compare/planable', '/compare/post-bridge', '/compare/postiz',
  '/compare/postiz-vs-blotato', '/compare/publer', '/compare/sendible', '/compare/socialbee',
  '/compare/sprout-social', '/compare/trypost', '/compare/typefully', '/compare/vista-social',
  '/compare/zoho-social', '/docs/billing',
]) LASTMOD[path] = homeRelease;

export const lastmodFor = (pathname: string): string | undefined =>
  LASTMOD[pathname.replace(/\/+$/, '') || '/'];
