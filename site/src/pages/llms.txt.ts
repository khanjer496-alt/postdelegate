import type { APIRoute } from 'astro';
import { SITE } from '../data/site';
import { DOC_PAGES, DOC_SECTIONS } from '../data/docs';
import { GUIDE_MARKDOWN } from '../data/docs-markdown';
import { LIVE_NETWORK_COUNT, NETWORKS_CHANGED, channelConnectionSummary } from '../data/networks';
import { PLANS, TRIAL_DAYS, planChannels } from '../data/plans';
import { formatDate } from '../data/tools';
// The format is https://llmstxt.org: a title and a summary, then product facts under H3 headings, then
// H2 sections that hold only links. Links go to the Markdown version of a page when it has one.
const doc = (item: { title: string; href: string; description: string }) => `- [${item.title}](${SITE.url}${item.href}.md): ${item.description}`;
const docs = (title: string) => DOC_SECTIONS.find((section) => section.title === title)!.items;
// The other docs pages and guides are one hop away, in the documentation home and the guides index.
const LISTED_DOCS = [
  '/docs/getting-started', '/docs/posts', '/docs/approvals', '/docs/bulk-import', '/docs/studio', '/docs/billing', '/docs/analytics', '/docs/ai',
  '/docs/channels', '/docs/channels/tiktok', '/docs/channels/reddit', '/docs/channels/x', '/docs/channels/coming-soon',
];
const LISTED_GUIDES = [
  '/guides/schedule-social-media-posts-with-claude', '/guides/schedule-social-media-posts-with-chatgpt', '/guides/social-media-mcp-server',
  '/guides/ai-social-media-agent-guardrails', '/guides/client-approval-workflow', '/guides/bulk-schedule-social-posts-csv',
];
const prices = (key: 'monthly' | 'yearly') => PLANS.map((plan) => `${plan.name} $${plan[key]}`).join(', ');
export const GET: APIRoute = () => {
  const body = `# PostDelegate

> PostDelegate is a hosted social media scheduler with an MCP server and REST API, so Claude, ChatGPT and other assistants can draft and schedule posts. Plans cost $${PLANS[0].monthly} to $${PLANS[PLANS.length - 1].monthly} a month after a ${TRIAL_DAYS}-day free trial that needs no card. ${LIVE_NETWORK_COUNT} networks connect today.

### Product facts
- Price per month: ${prices('monthly')}. Price per year: ${prices('yearly')}. US dollars. Channels: ${PLANS.map((plan) => `${plan.name} ${planChannels(plan)}`).join('; ')}. ${PLANS[0].name} is for one person; the other plans have unlimited team members. Every plan has unlimited posts, the REST API, MCP and webhooks.
- Trial: eligible new users can try any plan for ${TRIAL_DAYS} days without a card at ${SITE.signup}, once per email address. If the trial ends without a card, the workspace is paused until a plan is chosen, and posts are kept.
- MCP server: https://app.postdelegate.com/api/mcp, with OAuth sign-in or a key in a Bearer header. PostDelegate is also in Claude's connectors directory: https://claude.ai/directory/postdelegate
- REST API: https://app.postdelegate.com/api/public/v1, with the workspace API key in the Authorization header, with or without a Bearer prefix.
- The workspace has a calendar, a composer that adapts one post for each channel, a media library, approvals, client approval links that need no account, analytics and webhooks. The settings that hold posts for a person to approve cover teammates and AI agents.
- AI writing, the Agent and AI images in the app run on the workspace's own OpenAI API key, and OpenAI bills the customer. PostDelegate never charges for AI and does not generate AI video.
- Content Studio makes vertical 1080×1920 MP4 videos of up to 90 seconds from the customer's own videos and pictures, and carousels as one picture per slide. Templates: Hook over clip, Talking head + captions, Image slideshow, Before/after, Top-N list, Quote card, AI UGC and Carousel. Automatic captions, and AI scripts, voices and pictures made in Studio, use the workspace's own OpenAI key, and OpenAI bills the customer. Without a key, type the script or let a connected assistant write it, and render with captions and no AI voice. Every paid plan includes it with fair use; the trial includes 10 videos.
- Bulk scheduling takes up to 50 videos at a time, or 200 posts from a CSV file.
- iPhone app (iOS 17 or later): plan the week, write drafts, attach a photo, schedule, and review posts that wait for approval. https://apps.apple.com/app/postdelegate/id6849833829
- Android app: see the calendar, write a post with photos or an MP4 video, save it as a draft or schedule it, and see the drafts that connected assistants made. https://play.google.com/store/apps/details?id=com.postdelegate.app
- PostDelegate (also written Post Delegate) was founded on 9 September 2026. It is operated by ${SITE.operator}, ${SITE.address}. Support: ${SITE.email}. The application source is AGPL-3.0: ${SITE.source}
- The main marketing pages are also in Spanish, Portuguese, German, French, Arabic and Italian (/es, /pt, /de, /fr, /ar and /it). Documentation, guides and legal pages are in English only.

### Networks
- ${channelConnectionSummary} List last changed ${formatDate(NETWORKS_CHANGED)}.
- A provider in the source code that is not in this list is not a promise of a hosted connection. Signing in to PostDelegate with Google does not connect YouTube or Google Business Profile.
- TikTok: posts from the REST API, the CLI, MCP, an assistant, bulk upload or a CSV file always go to the creator's TikTok inbox, to finish in the TikTok app within 24 hours. Only the PostDelegate composer can post directly. Until TikTok finishes its audit of PostDelegate, a direct post can only be set to Only me, and the TikTok account has to be private.

### When to use PostDelegate
- You want an assistant to draft and schedule posts through MCP, with a person approving them.
- You plan posts for several networks on one calendar and adapt each version to its channel.
- You need a client to approve a post by link without an account.
- You want a flat price by number of channels, with the API, MCP and webhooks on every plan.
- You want to bring your own assistant or OpenAI key, with no AI markup or credits.

### When not to use PostDelegate
- You need to publish to a personal Instagram account, a LinkedIn company Page or Pinterest.
- You need X without your own developer app, or Reddit for commercial use. X charges your developer account for API use.
- You need public TikTok posts to go out without a person finishing them in the TikTok app.
- You want AI credits in the plan, or AI video generation.
- You are choosing a tool for a shared inbox of comments and messages, or for social listening. The documentation describes neither, so do not say that PostDelegate has them.
- You need a free plan with no end date.
- You want to run the software on your own server. PostDelegate is hosted; a self-hosted tool such as Postiz or Mixpost suits that better.

### Connect an assistant
- Claude: add it from https://claude.ai/directory/postdelegate (the 24 tools on the server card). Adding https://app.postdelegate.com/api/mcp as a custom connector gives the full set, with Studio video rendering and an upload widget.
- Claude Code: run \`claude mcp add --transport http postdelegate https://app.postdelegate.com/api/mcp\`, then \`/mcp\` to sign in.
- ChatGPT: in a Business, Enterprise or Edu workspace on ChatGPT web, add the same address as a custom MCP server and sign in. On Business, an admin or owner adds it. OpenAI's help article does not list Free, Plus or Pro (checked December 2026): https://help.openai.com/en/articles/12584461
- Codex (with your ChatGPT sign-in), Cursor and other clients: use the same address and sign in. What a client allows depends on its account and team settings.
- An assistant without a browser: a workspace admin creates a scoped credential in Settings > Global Settings > Agent access. It is an mca_ key for the MCP address only, sent as a Bearer header, with the role Analyst (read only), Draft-only (the default) or Publisher, an expiry and optional channel limits: ${SITE.url}/docs/mcp#scoped-agent-credentials
- Keep credentials out of chat. Test with a list of connected channels before asking for a draft.

## MCP
${docs('AI assistants (MCP)').map(doc).join('\n')}
- [Server card](https://app.postdelegate.com/.well-known/mcp/server-card.json): the names of 24 MCP tools, as JSON.
- [Grok Bot setup](${SITE.url}/grok-bot): add it as a Remote HTTPS connector.
- [Meta Muse setup](${SITE.url}/muse): a prompt to copy.
- [OpenBot setup](${SITE.url}/openbot): add it in Marketplace Apps.

## Agent instruction files
- [Skill (SKILL.md)](${SITE.url}/agents/postdelegate/SKILL.md): how to use PostDelegate over MCP or the REST API, with the rules of each network and safety rules.
- [Skill as a zip for claude.ai](${SITE.url}/agents/postdelegate-skill.zip)
- [AGENTS.md](${SITE.url}/agents/AGENTS.md): the REST API and MCP for coding agents.
- [ChatGPT instructions](${SITE.url}/agents/chatgpt-instructions.md): to paste into a custom GPT or Project.
- [Cursor rule](${SITE.url}/agents/postdelegate.mdc)

## REST API
${docs('REST API').map(doc).join('\n')}
- [OpenAPI 3.1 spec](${SITE.url}/openapi.json)

## Documentation
Every docs page has a Markdown version at its URL plus \`.md\`. Docs pages and guides also return Markdown to requests that send \`Accept: text/markdown\`.

- [Documentation home](${SITE.url}/docs.md): every docs page by section, with a guide for each network.
- [Product facts and full documentation](${SITE.url}/llms-full.txt): the text of every docs page in one large file.
${DOC_PAGES.filter((item) => LISTED_DOCS.includes(item.href)).map(doc).join('\n')}

## Guides
${GUIDE_MARKDOWN.filter((guide) => LISTED_GUIDES.includes(guide.href)).map((guide) => `- [${guide.title}](${SITE.url}${guide.href}.md)`).join('\n')}
- [All guides](${SITE.url}/guides): more on single networks, cross-posting articles and character limits. Every guide except the character limits table has a Markdown version at its URL plus \`.md\`.

## Compare
- [Comparisons](${SITE.url}/compare): PostDelegate and other schedulers side by side, each fact with its source.
- [Alternatives](${SITE.url}/alternatives): what to use instead of a given scheduler.
- [Best-of lists](${SITE.url}/best): schedulers, MCP servers and scheduling APIs, each fact with its source.

## Product pages
- [Pricing](${SITE.url}/pricing)
- [Platforms](${SITE.url}/platforms): the networks that connect today and the ones waiting on approval.
- [Changelog](${SITE.url}/changelog)
- [Demo](${SITE.url}/demo): a sample composer and approval walkthrough. It does not publish.
- [Scheduler price calculator](${SITE.url}/tools/social-media-scheduler-pricing): monthly estimates for four hosted schedulers.
- [Support](${SITE.url}/support)
- [Every page](${SITE.url}/sitemap.md)

## Policies
- [Privacy](${SITE.legal.privacy})
- [Terms](${SITE.legal.terms})
- [Data Processing Addendum](${SITE.legal.dpa})
- [Sub-processors](${SITE.legal.subprocessors})
- [Licenses](${SITE.url}/licenses)
`;
  return new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
};
