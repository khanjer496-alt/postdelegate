// "Post to <network> from <assistant>" pages: one per assistant and live network, at
// /<assistant>/<network>. English only, like the guides. The setup steps and snippets are the
// ones in /docs/mcp/claude, /docs/mcp/chatgpt and /docs/mcp/clients; the network facts come from
// schedulers.ts and networks.ts. Only the example asks below are written for these pages.
// Each assistant has its own route folder (src/pages/<slug>/[network].astro) rather than one
// [agent]/[network] route, which would compete with [lang]/[scheduler] on route priority.
import { AVAILABLE_NETWORKS, type Network } from './networks';

export interface Agent {
  slug: string; name: string;
  /** chat: an app you talk to; code: a coding agent that can read your project's files. */
  kind: 'chat' | 'code';
  /** One sentence on where you use it, for the intro. */
  where: string;
  setup: { steps: string[]; code: string; codeLabel: string; after?: string };
  /** The agent file that teaches it the posting rules, from /docs/mcp/agent-files. */
  teach: { text: string; href: string };
  docs: string;
}

// /api/mcp takes both sign in with PostDelegate and an API key; /mcp-oauth-dynamic keeps working too.
export const OAUTH_URL = 'https://app.postdelegate.com/api/mcp';

// Custom connectors only. These setup guides do not imply a marketplace listing.
// The Grok Bot symbol follows the app picker. Muse and OpenBot use their public favicons:
// https://muse.ai/images/favicon/app-squiggle.svg and https://openbot.run/favicon-32x32.png
export const BOT_GUIDES = [
  { slug: 'grok-bot', name: 'Grok Bot', setup: 'url', image: '/images/grok-bot.svg', help: 'https://docs.grok.com/grok-bot/computer-and-apps' },
  { slug: 'muse', name: 'Meta Muse', setup: 'prompt', image: '/images/muse.svg', help: 'https://www.meta.com/en-gb/help/superintelligence/1687253048996149/' },
  { slug: 'openbot', name: 'OpenBot', setup: 'url', image: '/images/openbot.png', help: 'https://openbot.run/changelog' },
] as const;

export const AGENTS: Agent[] = [
  {
    slug: 'claude', name: 'Claude', kind: 'chat', where: 'in the Claude app on the web, desktop or phone',
    setup: {
      steps: ['In Claude open Customize, then Connectors (Settings, then Connectors in older versions), then Add custom connector.', 'Name it PostDelegate and paste the server URL below.', 'Choose Add, then Connect, sign in to PostDelegate and click Authorize.'],
      code: OAUTH_URL, codeLabel: 'Server URL',
      after: 'PostDelegate is also in Claude’s connectors directory, so you can pick it there and choose Connect instead of pasting the URL. By address it works on Claude Free (one custom connector), Pro, Max, Team and Enterprise. On Team and Enterprise an owner adds the connector first under Organization settings, then Connectors.',
    },
    teach: { text: 'Add the PostDelegate plugin in Claude under Customize, then Plugins. It holds the connector and a skill with the posting rules. For the skill alone, download its zip and upload it under Customize, then Skills, with code execution turned on.', href: '/docs/mcp/agent-files#claude-ai' },
    docs: '/docs/mcp/claude',
  },
  {
    slug: 'chatgpt', name: 'ChatGPT', kind: 'chat', where: 'in a ChatGPT chat',
    setup: {
      steps: ['In ChatGPT on the web open Plugins, choose +, then Add custom MCP server.', 'Name it PostDelegate, paste the server URL below, choose OAuth and accept the warning.', 'Choose Create as a plugin, sign in to PostDelegate and click Authorize. Install the plugin, then type @ in a new chat and select PostDelegate.'],
      code: OAUTH_URL, codeLabel: 'Server URL',
      after: 'As of December 2026, OpenAI offers custom MCP servers in Business, Enterprise and Edu workspaces, on ChatGPT web. On Business, an admin or owner adds it. On Enterprise and Edu, an admin can also let chosen members add one.',
    },
    teach: { text: 'Paste the PostDelegate instructions into a custom GPT or a Project, with the connector enabled there, so ChatGPT follows the posting rules in every chat.', href: '/docs/mcp/agent-files#chatgpt' },
    docs: '/docs/mcp/chatgpt',
  },
  {
    slug: 'claude-code', name: 'Claude Code', kind: 'code', where: 'from your terminal, next to your code',
    setup: {
      steps: ['Add the PostDelegate MCP server with the command below.', 'Run /mcp inside Claude Code and authenticate the postdelegate server. Your browser opens to sign in.'],
      code: `claude mcp add --transport http postdelegate ${OAUTH_URL}`, codeLabel: 'Terminal',
    },
    teach: { text: 'Run claude plugin install postdelegate@anthropic-plugin-directory. The plugin holds the connection and a skill with the posting rules. For the skill alone, save it to ~/.claude/skills/postdelegate/SKILL.md.', href: '/docs/mcp/agent-files#claude-code' },
    docs: '/docs/mcp/clients#claude-code',
  },
  {
    slug: 'codex', name: 'Codex', kind: 'code', where: 'from the Codex CLI or IDE extension',
    setup: {
      steps: ['Add the server to ~/.codex/config.toml as below.', 'Run codex mcp login postdelegate and sign in in your browser.'],
      code: `[mcp_servers.postdelegate]\nurl = "${OAUTH_URL}"`, codeLabel: '~/.codex/config.toml',
    },
    teach: { text: 'Add PostDelegate’s AGENTS.md to your repository, so Codex knows the MCP tools, the REST API and the safety rules when it works there.', href: '/docs/mcp/agent-files#agents-md' },
    docs: '/docs/mcp/clients#codex',
  },
  {
    slug: 'cursor', name: 'Cursor', kind: 'code', where: 'from Cursor’s agent, inside your editor',
    setup: {
      steps: ['Use the one-click Cursor install link in the MCP docs, or add the server to .cursor/mcp.json in your project, as below.', 'Sign in with PostDelegate when Cursor prompts you.'],
      code: `{\n  "mcpServers": {\n    "postdelegate": {\n      "url": "https://app.postdelegate.com/mcp-oauth-dynamic"\n    }\n  }\n}`, codeLabel: '.cursor/mcp.json',
    },
    teach: { text: 'Save the PostDelegate rule to .cursor/rules/postdelegate.mdc. Cursor applies it whenever a request is about PostDelegate.', href: '/docs/mcp/agent-files#cursor' },
    docs: '/docs/mcp/clients#cursor',
  },
  {
    slug: 'gemini-cli', name: 'Gemini CLI', kind: 'code', where: 'from Google’s Gemini CLI in your terminal',
    setup: {
      steps: ['Add the server to ~/.gemini/settings.json as below. httpUrl is the streamable HTTP transport.', 'Start Gemini CLI, run /mcp auth postdelegate and sign in with PostDelegate.'],
      code: `{\n  "mcpServers": {\n    "postdelegate": {\n      "httpUrl": "${OAUTH_URL}"\n    }\n  }\n}`, codeLabel: '~/.gemini/settings.json',
    },
    teach: { text: 'Save PostDelegate’s AGENTS.md in your repository and point to it from your GEMINI.md, so Gemini CLI follows the posting rules there.', href: '/docs/mcp/agent-files#agents-md' },
    docs: '/docs/mcp/clients#gemini-cli',
  },
];

// Three asks per live network. The first two suit any assistant; the third reads a file in the
// project, so only coding agents get it. Every setting named here is one the network supports.
export const NETWORK_ASKS: Record<string, [string, string, string]> = {
  instagram: [
    'Use the espresso photo I selected to draft a post for our Instagram Business account. Mention Saturday’s tasting and show me a preview before scheduling.',
    'Compare the two Reels in my calendar for next week. Suggest a different opening line for each caption and leave the drafts unchanged.',
    'Read the product notes in launch.md and draft a Reel with the launch video from our media library. Ask me to pick the video if several match.',
  ],
  threads: [
    'Draft a short Threads post asking readers what they would like to see at our next event. Save it for review.',
    'Turn this announcement into two connected posts on Threads. Check the length of each and show me the preview.',
    'Pick one change from CHANGELOG.md, explain it in plain language and save a text-only Threads draft for Friday.',
  ],
  youtube: [
    'Draft a YouTube post for the video I uploaded to my media library today: title “How we cut our build time in half”, unlisted, not made for kids. Do not schedule it yet.',
    'What is scheduled on my YouTube channel this month, and are any of the videos missing a thumbnail?',
    'Write a YouTube description for our launch video from docs/launch.md, keep the tags under 500 characters, and save it as a draft for Friday at 17:00.',
  ],
  bluesky: [
    'Draft a Bluesky thread of three posts about our new pricing, each under 300 characters. Show me the preview link before scheduling.',
    'Schedule this as a Bluesky post for tomorrow at 9:00: “We just shipped dark mode.”',
    'Turn the top three entries in CHANGELOG.md into a short Bluesky thread and save it as a draft.',
  ],
  mastodon: [
    'Draft a Mastodon post about our open-source release, under 500 characters, with two relevant hashtags.',
    'Which Mastodon posts do I have scheduled next week? Move nothing, just list them.',
    'Summarise the README’s “Why” section as a Mastodon thread and save it as a draft.',
  ],
  google_business: [
    'Draft a Google Business Profile offer for our weekend sale: 20% off, Saturday to Sunday, with a Shop button linking to example.com/sale.',
    'Create an event post for our open day on the 14th from 10:00 to 16:00 and schedule it for Monday morning.',
    'Write a standard update from the opening hours in content/hours.md with a Learn More button linking to our website, as a draft.',
  ],
  telegram: [
    'Draft a Telegram announcement for our channel about tonight’s maintenance window, then show me the preview link.',
    'Schedule a reminder in our Telegram group for Friday at 18:00: “Live Q&A starts in one hour.”',
    'Post the release notes from CHANGELOG.md to our Telegram channel tomorrow at 10:00, as a draft first.',
  ],
  discord: [
    'Draft an announcement for our Discord #announcements channel about the new feature, under 1,980 characters, using a heading and a bullet list.',
    'Which Discord channels can PostDelegate post to? Schedule “Office hours start in 10 minutes” in the community one at 14:50.',
    'Announce v2.4 in #announcements with the top three changes from CHANGELOG.md, saved as a draft for me to approve.',
  ],
  slack: [
    'Draft a Slack message for #general about Friday’s all-hands and show me the preview link.',
    'Schedule a reminder in #team for Monday at 9:00: “Post your goals for the week.”',
    'Summarise the merged pull requests listed in RELEASES.md into a Slack update for #engineering, as a draft.',
  ],
  tumblr: [
    'Draft a Tumblr text post titled “Behind the scenes” about how we design our covers, with the tags design and process.',
    'Schedule this image post from my media library on my Tumblr blog for Sunday at 12:00, and credit the source URL.',
    'Turn posts/studio-tour.md into a Tumblr post with a title and tags, saved as a draft.',
  ],
  lemmy: [
    'Draft a Lemmy post for the selfhosted community with the title “We open-sourced our scheduler” and a link to the repository.',
    'Post the same announcement to two communities, each with its own title, as drafts.',
    'Write a Lemmy post from the project’s README introduction, link to the docs, and save it as a draft.',
  ],
  nostr: [
    'Draft a Nostr note about this week’s release and show me the preview before scheduling.',
    'Schedule a note for tomorrow at 8:00: “Good morning. New episode is out.”',
    'Summarise the changes in CHANGELOG.md as a short Nostr note, as a draft.',
  ],
  twitch: [
    'Schedule a Twitch announcement in purple for Friday at 19:55: “Stream starts in five minutes.”',
    'Draft three chat messages for tonight’s stream, each under 500 characters, one every half hour from 20:00.',
    'Turn the schedule in stream-plan.md into chat announcements for this week, as drafts.',
  ],
  kick: [
    'Schedule a Kick chat message for 20:00 tonight: “We are live. Today: viewer games.”',
    'Draft a reminder for my Kick chat about the giveaway rules, under 500 characters.',
    'Post the segments listed in stream-plan.md to my Kick chat at the start of each one, as drafts.',
  ],
  dribbble: [
    'Draft a Dribbble shot titled “Onboarding, take two” with the image I just added to my media library.',
    'What Dribbble shots do I have scheduled, and when?',
    'Write a short description for the shot from design-notes.md and save it as a draft.',
  ],
  devto: [
    'Draft a DEV.to article from this outline, with the tags javascript and webdev, and a canonical URL pointing to our blog.',
    'Schedule my DEV.to article for Tuesday at 15:00 under our organization, with the cover image from my media library.',
    'Turn docs/how-we-test.md into a DEV.to article with up to four tags, saved as a draft.',
  ],
  medium: [
    'Draft a Medium story from this outline, with a canonical URL to the original post.',
    'Schedule the story for Thursday at 8:00 in our publication, with up to four tags.',
    'Cross-post blog/2026-11-launch.md to Medium with the canonical URL set to our blog, as a draft.',
  ],
  wordpress: [
    'Draft a WordPress post in the News category with the tags launch and product, and the featured image from my media library.',
    'Schedule this as a WordPress page, status Publish, for Monday at 9:00.',
    'Turn content/case-study.md into a WordPress post as a Draft status, with categories loaded from my site.',
  ],
  hashnode: [
    'Draft a Hashnode article for my publication with a title, subtitle and the tags javascript and testing.',
    'Schedule the article for Wednesday at 11:00 with a canonical URL to our blog.',
    'Turn docs/architecture.md into a Hashnode article with a cover image from my media library, as a draft.',
  ],
  listmonk: [
    'Draft a Listmonk campaign for the newsletter list, subject “November update”, with a preview line.',
    'Schedule the campaign for Tuesday at 7:00 with the Default template.',
    'Write this month’s newsletter from CHANGELOG.md and docs/roadmap.md, as a draft campaign.',
  ],
};

/** The URL segment for a network: its scheduler page without "-scheduler" (google-business, devto, ...). */
export const networkSlug = (n: Network) => (n.scheduler ?? n.key).replace(/-scheduler$/, '');
export const GUIDE_NETWORKS = AVAILABLE_NETWORKS.filter((n) => NETWORK_ASKS[n.key]);
export const agentGuideHref = (agent: Agent, n: Network) => `/${agent.slug}/${networkSlug(n)}`;
export const agentGuidePaths = (agentSlug: string) => {
  const agent = AGENTS.find((a) => a.slug === agentSlug)!;
  return GUIDE_NETWORKS.map((network) => ({ params: { network: networkSlug(network) }, props: { agent, network } }));
};

/** Every agent×network template. They stay published for agents and visitors, but are all noindexed:
 * Search Console (Sep–Dec 2026) showed them about 150 times with no clicks, and Google's November 2026
 * core update demoted the site after they shipped. The hubs that link to them (/agents, /claude-cowork,
 * /codex) stay indexed. */
export const agentGuideNoindexPaths = (): string[] =>
  AGENTS.flatMap((agent) => GUIDE_NETWORKS.map((network) => agentGuideHref(agent, network)));
