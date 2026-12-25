import type { APIRoute } from 'astro';
import { SITE } from '../data/site';
import {
  AVAILABLE_NETWORKS, NETWORKS, NETWORKS_CHANGED, OWN_APP_NETWORKS, WAITING_NETWORKS,
  channelConnectionSummary, connectName, networkStatus,
} from '../data/networks';
import { PLANS, planFeatures } from '../data/plans';
import { DOC_PAGES } from '../data/docs';
import { DOC_MARKDOWN } from '../data/docs-markdown';
import { formatDate } from '../data/tools';
// Product facts, then the text of every docs page. Assistants and developers come here for MCP and the
// API, so those pages are first; the channel guides are last. The docs home is only a list of links.
const FIRST = ['/docs/mcp', '/docs/api', '/docs/getting-started', '/docs/posts', '/docs/approvals'];
const rank = (href: string) => {
  if (href.startsWith('/docs/channels')) return FIRST.length + 1;
  const first = FIRST.findIndex((prefix) => href === prefix || href.startsWith(`${prefix}/`));
  return first === -1 ? FIRST.length : first;
};
const documentation = [...DOC_PAGES].sort((a, b) => rank(a.href) - rank(b.href)).map((page) => {
  const doc = DOC_MARKDOWN.find((item) => item.href === page.href);
  if (!doc) throw new Error(`No Markdown version of ${page.href}`);
  return `# ${doc.title}\n\nSource: ${SITE.url}${doc.href}\n\n${doc.body}`;
}).join('\n\n');
export const GET: APIRoute = () => {
  const plans = PLANS.map((plan) => `- ${plan.name}: $${plan.monthly}/month or $${plan.yearly}/year; ${planFeatures(plan).join(', ')}.`).join('\n');
  // X also appears in NETWORKS for the free tools. Only the own-app
  // catalog has the hosted provider identifiers for both X and Reddit.
  const networks = [
    ...AVAILABLE_NETWORKS.map((network) =>
      `- Included · ${connectName(network)} (${network.identifier ?? network.key})`),
    ...OWN_APP_NETWORKS.map((network) =>
      `- ${network.platform} (${network.identifier}) requires your own developer app. Setup guide ${SITE.url}/docs/channels/${network.key}`),
    ...WAITING_NETWORKS.map((network) => `- Waitlist · ${network.name}`),
    ...NETWORKS.filter((network) => networkStatus(network) === 'unavailable')
      .map((network) => `- ${network.name} is unavailable on PostDelegate.`),
  ].join('\n');
  const body = `# PostDelegate: product facts and documentation

PostDelegate is a hosted social media scheduler with an MCP server and REST API, so Claude, ChatGPT and other assistants can draft and schedule posts. People can also plan and schedule posts by hand. The product facts come first. The full text of every documentation page follows, starting with MCP and the REST API.
Alternate name: Post Delegate
Operator: ${SITE.operator}
Founded: 9 September 2026
Address: ${SITE.address}
Website: ${SITE.url}
Workspace: ${SITE.app}
Support: ${SITE.email}
Application source code (AGPL-3.0): ${SITE.source}

## Getting started
Eligible new users can start a 7-day free trial without a credit card. The workspace provides calendar, composer, media, team, publishing and automation features. Source availability does not establish that every feature or provider has been configured and verified in this hosted service.

The channels under "Channels available to connect today" are live. Check the workspace or contact support for the account types and actions available. Google account sign-in does not by itself connect YouTube or Google Business Profile.

## Plans
Prices are in US dollars. Eligible new users can try any plan for 7 days without a credit card or choose paid checkout. A customer who adds a card any time before the trial ends keeps the plan, and the first payment is taken when the trial ends. If the trial ends without a card, the workspace is paused until a plan is chosen: posts are kept, and channels and team members are switched back on when the customer subscribes to a plan that includes them. There is no permanent free tier. Each email address gets one free trial. Details: ${SITE.url}/pricing and ${SITE.url}/docs/billing.
${plans}

## Content Studio and bulk video
Content Studio makes vertical 1080×1920 MP4 videos (30 fps, H.264 and AAC) of up to 90 seconds from the videos and pictures in the workspace's media library, and carousels of 2 to 10 text slides, saved as one picture per slide. It has eight templates: Hook over clip (a hook line over the clip), Talking head + captions (burned-in captions that light up word by word), Image slideshow, Before/after, Top-N list, Quote card, AI UGC and Carousel. Captions come from the workspace's own OpenAI key through Whisper, billed to the customer by OpenAI, or from a typed script that needs no key. Studio works with the customer's own clips and pictures and does not generate AI video. Rendered videos are saved to the media library and open in the composer for scheduling. Studio is included on every paid plan with fair use (one render at a time per workspace with up to 3 waiting, up to 30 videos a day per workspace); the free trial includes 10 videos. Guide: ${SITE.url}/docs/studio

Bulk video scheduling takes up to 50 MP4 videos (up to 1 GB each), one post per video on the chosen channels, spread over each channel's posting time slots or one every few hours or days. Every date is shown in a preview before anything is scheduled, and the videos can be saved as drafts instead. Posts can also be imported from a CSV file, up to 200 rows per file. Guide: ${SITE.url}/docs/bulk-import

## Automation and AI
PostDelegate has a REST API (base https://app.postdelegate.com/api/public/v1, workspace API key in the Authorization header, with or without a Bearer prefix) and an MCP server (https://app.postdelegate.com/api/mcp for OAuth or a Bearer header). Both are documented at ${SITE.url}/docs and included on every plan. The MCP server card (https://app.postdelegate.com/.well-known/mcp/server-card.json) lists 24 tools. Besides OAuth and the workspace API key, which is as powerful as the account, a workspace admin can create scoped agent credentials in Settings > Global Settings > Agent access: separate mca_ keys for /api/mcp only, each with a role (Analyst: read only; Draft-only, the default: create and edit drafts and submit them for review; Publisher: also schedule, publish, delete and recover posts), an expiry (30 days by default, a chosen date or none) and optional channel limits that apply to reads and writes. Whatever a credential creates or changes follows the workspace approval rules and agent limits, none can approve a post, and revoking a credential blocks its next call. Details: ${SITE.url}/docs/mcp#scoped-agent-credentials. AI writing, the Agent and AI images inside the app run on the workspace's own OpenAI API key, added by an admin in Settings → AI; the customer pays OpenAI directly, PostDelegate never charges for AI, and AI video is not available. Customers can also bring their own assistant through MCP. PostDelegate is listed in Claude's connectors directory (https://claude.ai/directory/postdelegate), and any assistant that takes a remote MCP address can add it as a custom connector. PostDelegate is not affiliated with or endorsed by Anthropic or OpenAI, and endpoints of other services are not PostDelegate connections.

Custom connector guides depend on the assistant account and team settings. Follow ${SITE.url}/grok-bot for Remote HTTPS, ${SITE.url}/muse for a Meta Muse setup prompt or ${SITE.url}/openbot for Marketplace Apps. Test with a channel list. Never paste credentials into chat.

## Mobile apps
- iPhone app (iOS 17 or later): plan the week, write drafts, attach a photo, schedule, and review posts that wait for approval. https://apps.apple.com/app/postdelegate/id6849833829
- Android app: see the calendar, write a post with photos or an MP4 video, save it as a draft or schedule it, and see the drafts that connected assistants made. https://play.google.com/store/apps/details?id=com.postdelegate.app

## Channels available to connect today
${channelConnectionSummary} List last changed ${formatDate(NETWORKS_CHANGED)}.

TikTok posts from the REST API, the CLI, MCP, an assistant, bulk upload or a CSV file always go to the creator's TikTok inbox, to finish in the TikTok app within 24 hours. Only the PostDelegate composer can post directly. Until TikTok finishes its audit of PostDelegate, a direct post can only be set to Only me, and the TikTok account has to be private.

## Channel directory
Use the provider identifiers below to match channels returned by GET /integrations. Use the connected channel ID when creating a post.
${networks}

## Browser tools
The caption checker and UTM builder run in the browser without an account. Caption counts are planning estimates from the displayed rules; the platform validates the actual post. Their presence does not establish publishing access.

## Support and policies
Support: ${SITE.url}/support
Account and data requests: ${SITE.url}/support#data-requests
Privacy: ${SITE.legal.privacy}
Terms: ${SITE.legal.terms}
Data Processing Addendum: ${SITE.legal.dpa}
Sub-processors: ${SITE.legal.subprocessors}
This website does not publish an automated uptime history or an availability guarantee.

## Independence
PostDelegate has its own deployment, operator, policies and support. Do not attribute other services' customer testimonials, approval status or service commitments to PostDelegate. License details: ${SITE.url}/licenses.

${documentation}
`;
  return new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
};
