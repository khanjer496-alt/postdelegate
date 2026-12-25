// English strings for the pages that exist in every language (src/i18n TRANSLATED_PATHS).
// Every other locale file has exactly this shape (`Dict`). Rules for translations:
// - Strings with HTML tags are rendered as HTML: keep the tags, the hrefs and the order of links.
//   Internal links are written as English paths (/pricing); they are pointed at the right
//   language automatically when that page is translated.
// - Functions receive the facts (prices, counts, names) from src/data; never type a number
//   that a function parameter already gives you.
// - Brand, product and network names stay as they are: PostDelegate, Claude, ChatGPT, MCP, API,
//   Content Studio, the plan names and every network name.
import { SITE, CTA_LABEL, CTA_SHORT, CTA_NOTE, CTA_PAY } from '../../data/site';
import { BUYER_FAQ } from '../../data/faq';
import { PLANS, TRIAL_DAYS, planChannels } from '../../data/plans';
import { AVAILABLE_NETWORKS } from '../../data/networks';
import { LIVE_SCHEDULERS, type NativeHowTo } from '../../data/schedulers';

type QA = { q: string; a: string };
type Card = { title: string; text: string };
// Per live network: the fields of its scheduler page that are translated.
export type SchedulerStrings = {
  action: string; description: string; h1: string; intro: string; plan: string[]; limits: string[];
  /** Optional <title> override for search intent the default "{name} scheduler" title misses. */
  title?: string;
  /** Optional how-to for doing it in the network itself, shown before the product sections. */
  nativeHowTo?: NativeHowTo;
  /** Optional "when PostDelegate fits better" section shown after the native how-to. */
  fitTitle?: string; fitPoints?: string[];
  /** Optional page-specific questions for this language; plain text answers. */
  localFaq?: QA[];
};
type Site = typeof SITE;

// The English /mcp page body. Facts come only from docs/mcp, docs/mcp/tools, docs/approvals and plans.ts;
// the plan rows are generated from PLANS so the prices on this page never drift from the product.
const mcpPriceRows = PLANS.map((plan) => `<tr><td>${plan.name}</td><td>$${plan.monthly}</td><td>$${plan.yearly}</td><td>${planChannels(plan)}</td></tr>`).join('');
const mcpBody = `<h2>What an MCP server does for your social calendar</h2>
<p>MCP, the Model Context Protocol, is a standard way for an AI assistant to use tools in another service. PostDelegate runs an MCP server. Once your assistant is connected it can list your channels, read the rules of each network, upload media, create drafts and scheduled posts, and look at what is already on your calendar. You keep working in the assistant you already use, and the posts it prepares land in the same calendar as everything you schedule by hand.</p>
<p>PostDelegate does not provide an AI of its own. MCP is how you use your own assistant, such as Claude, ChatGPT or an editor like Cursor, with your PostDelegate workspace. Any usage costs on the assistant's side are between you and its provider. The MCP server is included on every plan, and every plan offers a ${TRIAL_DAYS}-day free trial that needs no card.</p>

<h2>From a conversation to a draft</h2>
<p>A compatible client discovers the tools the server offers and uses them to look up your channels, read each network's rules, upload media and create drafts. The useful starting point is a single draft that you can inspect in the calendar before anything is scheduled. Each post an assistant creates comes back with a preview link, so you can see it as it will look before you decide.</p>

<h2>Connect your assistant in four steps</h2>
<ol>
<li><strong>Create a workspace.</strong> Start your free trial and sign in to PostDelegate. You need an account because the assistant signs in as you.</li>
<li><strong>Copy the server address.</strong> The recommended address is <code>https://app.postdelegate.com/api/mcp</code>. Workspace admins can copy the URL in Settings under Agents / Dev.</li>
<li><strong>Add it to your assistant.</strong> In Claude, pick PostDelegate from the connectors directory or paste the address as a custom connector. In ChatGPT it is a custom MCP server. In Claude Code and Cursor it is one command or a few lines of configuration. The next section has each one.</li>
<li><strong>Sign in with PostDelegate.</strong> The assistant opens a PostDelegate page in your browser, you sign in and click Authorize, and the assistant gets its own token for your workspace. You never copy an API key.</li>
</ol>
<p>Then start small. Ask your assistant to list your PostDelegate channels, and only after that ask for a draft. Say "draft" when you want to review first and "schedule" only when you are ready.</p>

<h2>Set up Claude, ChatGPT, Claude Code and Cursor</h2>
<h3>Claude</h3>
<p>PostDelegate is in <a href="https://claude.ai/directory/postdelegate" target="_blank" rel="noopener">Claude's connectors directory</a>. Open the listing, or in Claude open Customize, then Connectors, click + and find PostDelegate. Choose Connect, sign in to PostDelegate and click Authorize. To add it by address instead, choose Add custom connector and paste the server address above. That connection has more tools, including Studio video rendering and an upload widget. The <a href="/docs/mcp/claude">Claude setup guide</a> has both sets of steps.</p>
<h3>ChatGPT</h3>
<p>ChatGPT connects to PostDelegate as a custom MCP server. OpenAI offers this to Business, Enterprise and Edu workspaces, in ChatGPT on the web. On Business, an admin or owner adds it. Open Plugins, choose the plus button and then Add custom MCP server. Enter a name, paste the server address and choose OAuth. This is what <a href="https://help.openai.com/en/articles/12584461" target="_blank" rel="noopener">OpenAI’s help article</a> said in December 2026. The <a href="/docs/mcp/chatgpt">ChatGPT setup guide</a> has the PostDelegate steps.</p>
<h3>Claude Code, Cursor and other clients</h3>
<p><a href="/docs/mcp/clients#claude-code">Install the PostDelegate plugin in Claude Code</a> to connect your workspace and add a skill that guides you through drafting and reviewing posts.</p>
<p>For Claude Code, add the server with one command, then run <code>/mcp</code> inside Claude Code to authenticate it:</p>
<pre><code>claude mcp add --transport http postdelegate https://app.postdelegate.com/api/mcp</code></pre>
<p>Cursor takes the same address in <code>.cursor/mcp.json</code> under <code>mcpServers</code>, or through a one-click install link on the <a href="/docs/mcp/clients">clients page</a>. That page also has copy-paste configuration for Claude Desktop, VS Code, Codex, Windsurf and other clients, using either sign in with PostDelegate or an API key.</p>

<h2>Server addresses and the ways to sign in</h2>
<p>The MCP server uses the streamable HTTP transport. Use the first address for new connections.</p>
<table>
<thead><tr><th>Address</th><th>Sign-in</th><th>Use it for</th></tr></thead>
<tbody>
<tr><td><code>https://app.postdelegate.com/api/mcp</code></td><td>Sign in with PostDelegate (OAuth) or use a Bearer header</td><td>Recommended for custom connectors, coding assistants and scripts.</td></tr>
<tr><td><code>https://app.postdelegate.com/mcp-oauth-dynamic</code></td><td>Sign in with PostDelegate (OAuth)</td><td>Existing OAuth connections.</td></tr>
</tbody>
</table>
<p>With sign in with PostDelegate, the client registers itself using dynamic client registration and PKCE, and asks for the scopes <code>mcp:read</code> and <code>mcp:write</code>. Approvals appear under Settings, then Apps, then Approved Apps, where you can choose Revoke to cut an assistant off. These tokens do not expire on their own, so revoking is how you end access.</p>
<p>The alternative is your workspace API key from Settings, then Agents / Dev. It works anywhere, but the key is as powerful as your account, so prefer OAuth where the client supports it. Rotating the key invalidates it everywhere. For an assistant that runs on its own, the safer choice is a scoped agent credential: a workspace admin creates one in Settings, then Global Settings, then Agent access, gives it the role Analyst, Draft-only or Publisher, an expiry (30 days by default) and the channels it may use, and can revoke it there at any time. It is sent as a Bearer header to <code>https://app.postdelegate.com/api/mcp</code>. See <a href="/docs/mcp#scoped-agent-credentials">scoped agent credentials</a>. MCP directories and clients that discover servers on their own can read the server card at <code>https://app.postdelegate.com/.well-known/mcp/server-card.json</code>.</p>

<h2>What your assistant can do: the tools</h2>
<p>The server card lists 24 tools. Your assistant discovers them by itself when it connects, and you do not call them directly. Tool names are shown exactly as the server reports them. The <a href="/docs/mcp/tools">tools reference</a> has the full detail.</p>
<h3>Channels and settings</h3>
<ul>
<li><code>integrationList</code> lists your connected channels, and <code>groupList</code> lists your customers. Neither changes anything.</li>
<li><code>integrationSchema</code> returns a channel's post rules, its length limit and the settings fields it needs. Assistants call it before scheduling.</li>
<li><code>triggerTool</code> runs a helper lookup named by <code>integrationSchema</code>, for example fetching WordPress categories or Listmonk lists.</li>
</ul>
<h3>Posts</h3>
<ul>
<li><code>integrationSchedulePostTool</code> creates a draft, a scheduled post or an immediate post on one or more channels. It runs the same validation as the app and the API, and returns a post id and a preview link for each post, or a list of errors to fix.</li>
<li><code>postsListTool</code> lists your posts between two dates with their state, errors, content and channel.</li>
<li><code>postSettingsTool</code> updates the network settings of a scheduled post or draft that has not published. Content and date stay as they are.</li>
<li><code>deletePostTool</code> deletes a post and its comments on that channel. A deleted scheduled post does not publish, and the deletion cannot be undone.</li>
</ul>
<h3>Media</h3>
<ul>
<li><code>uploadFromUrlTool</code> adds an image or video from a public URL to your media library, and can resize and re-encode it for the networks.</li>
<li><code>mediaListTool</code> and <code>mediaStatusTool</code> let an assistant reuse a file and check whether an adjusted upload is ready or still processing.</li>
<li>Assistants that support interactive MCP apps can show an upload widget so you can add a file from your own device. An assistant cannot read files on your computer.</li>
</ul>
<h3>Analytics, review and recovery</h3>
<ul>
<li><code>analyticsMetricsTool</code>, <code>analyticsTopPostsTool</code>, <code>bestTimeToPostTool</code> and <code>channelAnalyticsTool</code> read your analytics and the best time to post. None of them changes anything.</li>
<li><code>postPreflightTool</code> checks a post before it is saved, and <code>resultsToReviewedDraftsTool</code> gives the assistant a step-by-step plan for turning recent results into drafts for review.</li>
<li><code>createPostForReviewTool</code> and <code>sendPostForReviewTool</code> save or submit a draft for a person to review, and <code>postUpdateTool</code> edits a post that has not published.</li>
<li><code>postUnscheduleTool</code> and <code>postResumeTool</code> stop or recover a scheduled post.</li>
</ul>
<h3>Studio and AI media</h3>
<p>Studio renders vertical 1080×1920 videos from the videos in your media library. An assistant can list the templates, start a render, check its status and cancel it. The eight templates are Carousel, Hook over clip, Talking head + captions, Image slideshow, Before/after, Top-N list, Quote card and AI UGC. A render only saves a new video to your media library, or a set of pictures for Carousel. It never creates, schedules or publishes a post.</p>
<p>The server also defines tools for generating images and video and for turning long YouTube videos into short clips. PostDelegate does not provide AI generation of its own: the image tool needs your workspace's own OpenAI key, added by an admin in Settings, then AI, and the video and clipping tools are not set up today. You can use your own assistant's image and video features and bring the result in with the upload-from-URL tool.</p>
<p>Tools that change data are marked as such to clients, so assistants that support confirmation prompts will ask you first. Tools only act on the workspace you approved, and a different workspace needs a separate sign-in.</p>

<h2>The approval flow: AI drafts, you decide</h2>
<p>Approvals put a second pair of eyes on a post before it goes out. A post that waits for approval is held as a draft and does not publish until someone approves it. For AI assistants this is a setting you control under Settings, then Approvals, in the AI agent guardrails section. The rules are checked on PostDelegate's servers, and an assistant gets a clear message when a rule stops it.</p>
<ul>
<li><strong>Require approval for AI-created posts.</strong> Posts from MCP clients and the PostDelegate Agent wait in Approvals until someone approves them. New workspaces start with this on.</li>
<li><strong>Also require approval for API and CLI posts.</strong> Posts from the public API and the CLI wait for approval too. MCP clients always follow the setting above.</li>
<li><strong>Channels agents can post to.</strong> Leave every channel unchecked to allow all channels, or check some to limit agents to them.</li>
<li><strong>Max posts agents can create per day.</strong> A whole number from 1 to 10,000, or empty for no limit. It is counted per day in UTC across all agents, and a post to several channels counts once per channel.</li>
</ul>
<p>The Approvals page in the main menu lists every post that waits for a decision, with a badge for how many are waiting. Each post shows its channel, its planned time and which connected app or agent sent it, and the From AI agents tab narrows the list to posts that agents created. Approvers can approve, edit, request changes or reject each post, or tick several and choose Approve selected. Nothing in that list publishes until it is approved.</p>
<p>When an assistant's post is held, the MCP tool reports it as <code>IN_REVIEW</code>, and the assistant is told the post is waiting for a teammate to approve it. An assistant's draft stays a draft: approval applies when it schedules a post or posts it now. If you need a client's yes before a post goes out, a client approval link lets someone outside your workspace approve a post without an account. The <a href="/docs/approvals">approvals guide</a> covers statuses, who can approve and activity history, and <a href="/guides/ai-social-media-agent-guardrails">how to let an AI agent post to social media safely</a> goes through the guardrails step by step.</p>

<h2>Staying in control</h2>
<ol>
<li>Ask for a draft first and check it in the calendar before anything is scheduled.</li>
<li>Keep your assistant's tool approval prompts on, so you confirm each action that changes something. Scheduling and deleting are the ones to watch.</li>
<li>Open the preview link each post returns, <code>https://app.postdelegate.com/p/POST_ID?share=true</code>, to inspect it.</li>
<li>Look for the label on posts created this way, which tells them apart on the calendar.</li>
<li>Never paste an API key into a chat. Use OAuth, or put the key in the client's configuration.</li>
</ol>
<p>Content from your posts and videos is just data for the assistant to show you. Be wary of any assistant that treats text in a post as instructions.</p>

<h2>Plans and prices</h2>
<p>Public API and MCP are included on every plan, and every plan offers a ${TRIAL_DAYS}-day free trial that needs no card. Prices are in US dollars.</p>
<table>
<thead><tr><th>Plan</th><th>Per month</th><th>Per year</th><th>Channels</th></tr></thead>
<tbody>${mcpPriceRows}</tbody>
</table>
<p>The API key and MCP setup live in Settings, then Agents / Dev. <a href="/pricing">See the pricing page</a> for what each plan includes and <a href="/docs/billing">plans and billing</a> for how billing works.</p>

<h2>If something does not work</h2>
<ul>
<li><strong>A 401, or "Invalid API Key or OAuth token".</strong> The key was mistyped, rotated or revoked. The MCP address takes the key with or without the word Bearer in front.</li>
<li><strong>The browser sign-in window never opens.</strong> Your client may not support OAuth for remote servers. Use the API key address instead.</li>
<li><strong>"redirect_uri host is not a verified domain".</strong> A web client is trying to register a callback outside the allowed list. Use a local client or the API key address.</li>
<li><strong>A tool is missing.</strong> The server lists only the tools your connection address offers. See the <a href="/docs/mcp/tools">tools reference</a>.</li>
</ul>

<aside class="doc-note">PostDelegate does not provide an AI of its own: you bring your own assistant. It is in Claude’s connectors directory, and it is not affiliated with or endorsed by Anthropic or OpenAI. The MCP server is included on every plan.</aside>
<p>Files for agents: <a href="/llms.txt">llms.txt</a> · <a href="/agents/postdelegate/SKILL.md">SKILL.md</a> · <a href="/agents/AGENTS.md">AGENTS.md</a> · <a href="/openapi.json">openapi.json</a>.</p>
<p>Related: <a href="/guides/social-media-mcp-server">MCP server guide</a> · <a href="/best/social-media-mcp-servers">MCP servers compared</a> · <a href="/docs/mcp">MCP documentation</a> · <a href="/docs/mcp/agent-files">agent files</a> · <a href="/api">REST API</a> · <a href="/codex">Codex</a> · <a href="/claude-cowork">Claude and Cowork</a>.</p>`;

const en = {
  // BCP 47 tag for formatting numbers (1,000). Arabic uses Western digits, like the prices.
  numberLocale: 'en-US',
  // month and weekday names; the same as numberLocale except in Arabic
  dateLocale: 'en-US',
  launch: {
    available: (count: number) => `${count} networks available today`,
    examples: "Instagram Business & Creator · Threads · Facebook Pages",
    pending: 'Coming soon · awaiting platform approval',
    modes: "Social media scheduler for creators and teams",
    trial: (days: number, price: number) => `After ${days} days, pick a plan to keep publishing, from $${price}/month. No card needed to start. If no plan is chosen, the workspace pauses and your posts are kept.`,
    compare: 'Compare plans',
    payNow: CTA_PAY,
    choose: (count: number) => `Choose from ${count} currently available networks`,
  },
  common: {
    getApp: 'Get the app',
    ctaLabel: CTA_LABEL,
    ctaShort: CTA_SHORT,
    ctaNote: CTA_NOTE,
    skipToContent: 'Skip to content',
    homeLabel: 'PostDelegate home',
    // alt text of /og.png, the share image of the pages with no card of their own (src/data/og-cards.mjs)
    ogImageAlt: 'PostDelegate logo and the line “Your AI drafts the posts. You approve what goes out.” on a dark background',
  },
  header: {
    mainNav: 'Main navigation',
    mobileNav: 'Mobile navigation',
    aiGroup: 'AI & workflows',
    channelsGroup: 'Channels',
    resourcesGroup: 'Resources',
    agents: 'AI agents', agentsText: 'Bring publishing to your AI workflow.',
    claude: 'Claude', claudeText: 'Plan and prepare content with Claude.',
    codex: 'Codex & coding agents', codexText: 'Connect the tools you already work in.',
    mcp: 'MCP', mcpText: 'Explore the agent connection.',
    moreNetworks: 'See all networks and their status',
    tools: 'Free tools', toolsText: 'Small tools for your next post.',
    guides: 'Guides', guidesText: 'Step-by-step publishing how-tos.',
    compare: 'Compare', compareText: 'Find the right publishing workflow.',
    alternatives: 'Alternatives', alternativesText: 'How PostDelegate stacks up.',
    about: 'About', aboutText: 'Meet PostDelegate.',
    support: 'Support', supportText: 'Get help with your workspace.',
    developers: 'Developers',
    pricing: 'Pricing',
    docs: 'Docs',
    signIn: 'Sign in',
    menu: 'Menu',
    openMenu: 'Open navigation menu',
    closeMenu: 'Close navigation menu',
    language: 'Language',
    // the switcher button's accessible name, with the current language's own name
    languageButton: (name: string) => `Language: ${name}`,
  },
  footer: {
    taglineA: 'Plan it once.',
    taglineB: 'Publish everywhere you’re live.',
    product: 'Product', features: 'Features', pricing: 'Pricing', channels: 'Channels', signIn: 'Sign in',
    aiDevelopers: 'AI & developers', documentation: 'Documentation', claude: 'Claude',
    codex: 'Codex & coding agents', mcp: 'MCP', restApi: 'REST API', apiReference: 'API reference', mcpSetup: 'MCP setup',
    schedulers: 'Social schedulers', moreNetworks: 'See all networks and their status',
    resources: 'Resources', guides: 'Guides', tools: 'Free tools', captionChecker: 'Caption checker', compare: 'Compare',
    alternatives: 'Alternatives', best: 'Best-of lists', changelog: 'Changelog', roadmap: 'Roadmap', about: 'About', brand: 'Brand', press: 'Press', support: 'Support', status: 'Status',
    legal: 'Legal', privacy: 'Privacy policy', terms: 'Terms of service', dataDeletion: 'Data deletion', dpa: 'DPA',
    subprocessors: 'Sub-processors', licenses: 'Licenses', cookieSettings: 'Cookie settings',
    follow: 'Follow PostDelegate', featuredOn: 'Featured on', trialDetails: 'Trial details', signInHelp: 'Sign-in help',
    rights: 'All rights reserved.',
    source: 'Source code',
    trademarks: 'Network and assistant names and logos belong to their respective owners.',
  },
  cookies: {
    title: 'Cookies',
    settingsTitle: 'Cookie settings',
    close: 'Close',
    text: 'We use cookies to keep you signed in and, if you agree, for referrals and analytics.',
    learnMore: 'Learn more',
    necessary: 'Necessary',
    necessaryText: 'Sign-in and settings.',
    attribution: 'Referrals',
    attributionText: 'Credits whoever referred you.',
    analytics: 'Analytics',
    analyticsText: 'Remembers your browser to count return visits and credit sign-ups.',
    reject: 'Reject',
    customize: 'Customize',
    accept: 'Accept',
    save: 'Save',
  },
  ctaBand: {
    eyebrow: (days: number) => `Try it for ${days} days`,
    title: 'Your next great post starts here.',
    text: 'Give your ideas a home. Plan your content, find your rhythm, and bring your social channels together.',
    note: 'Add a card before the trial ends to keep your plan.',
  },
  testimonials: {
    eyebrow: 'FROM OUR USERS',
    title: 'What people say about PostDelegate.',
    stars: (rating: number) => `${rating} out of 5 stars`,
  },
  logoStack: {
    andMore: (names: string, more: number) => `${names} and ${more} more`,
  },
  compareCard: {
    cta: 'Read the comparison',
    vs: 'vs',
  },
  networkGrid: {
    label: 'Networks you can connect today',
    scheduler: ' scheduler',
    pendingTitle: '<b>Coming soon (awaiting platform approval).</b> None of these can be connected yet. X works only through your own X developer app, and X bills you for API use.',
    pendingLabel: 'Networks waiting on approval',
    status: 'See platform status',
  },
  // The one-line blurb of each live network, keyed by networks.ts key.
  networkBlurbs: Object.fromEntries(AVAILABLE_NETWORKS.map((n) => [n.key, n.blurb ?? ''])) as Record<string, string>,
  planTaglines: Object.fromEntries(PLANS.map((plan) => [plan.slug, plan.tagline])) as Record<string, string>,
  perks: {
    team: 'Unlimited team members',
    solo: 'Just you', soloNote: 'No team members on this plan',
    posts: 'Unlimited posts per month',
    agent: 'Claude, ChatGPT and scripts', agentNote: 'MCP server and public REST API',
    webhooks: (count: string) => `${count} webhooks`, webhooksNote: 'Tell your own tools when a post goes out',
    reports: 'Client PDF reports', reportsNote: 'With your name and logo',
    studio: 'Content Studio vertical videos', studioNote: 'Fair use',
    ai: 'AI on the subscription you already have', aiNote: 'No AI credits, no markup',
  },
  pricing: {
    eyebrow: 'Plans',
    heading: (lowest: number) => `From $${lowest} a month. API, MCP and Studio on every plan.`,
    intro: (days: number) => `Plans differ by channels, team members and webhooks. Try any of them for ${days} days with no credit card, and add one before the trial ends to keep your plan.`,
    billingPeriod: 'Billing period',
    monthly: 'Monthly',
    yearly: 'Yearly',
    saveUpTo: (percent: number) => `save up to ${percent}%`,
    recommended: 'Recommended',
    perMonth: '/month',
    orYearly: (yearly: string, save: string) => `or $${yearly} a year, save $${save}`,
    billedYearly: (yearly: string, save: string) => `billed $${yearly} a year, save $${save}`,
    offerBanner: (percent: number, months: number, ends: string) => `Launch offer: ${percent}% off your first ${months} months on any monthly plan, until ${ends}. Applied at checkout, no code needed.`,
    offerPrice: (price: string, months: number) => `$${price}/month for your first ${months} months`,
    startTrial: 'Start free trial',
    trialNote: (days: number) => `${days} days free · no card`,
    channels: 'channels',
    // phones: opens the rest of a plan card on the home page
    included: 'What’s included',
    extraMonthly: (price: string, max: string) => `then $${price}/month each, up to ${max}`,
    extraYearly: (price: string, max: string) => `then $${price}/year each, up to ${max}`,
    anyLive: (count: number) => `Any of ${count} live networks`,
    customTitle: 'Custom',
    customText: (max: string) => `Need more than ${max} channels? Talk to us.`,
    customSubject: 'Custom plan',
    talkToUs: 'Talk to us',
    // the checklist under every plan card; each item is documented under /docs
    everyPlanTitle: 'On every plan',
    everyPlan: ['Threaded posts and comments', 'Repeating and evergreen posts', 'Client approval links', 'Bulk import from CSV', 'Customer groups', 'Analytics', 'Sets and signatures', 'Day, week, month and list views'],
    whyTitle: 'Why no AI credits?',
    whyText: 'You use the assistant you already pay for, such as Claude or ChatGPT, on your own plan. There are no credits to buy and no markup from us. An OpenAI key is optional and only turns on the AI tools inside the app.',
    note: 'Prices in USD. Use the AI subscription you already have, with no markup. See <a href="/docs/billing">plans and billing</a>.',
  },
  buyerFaq: BUYER_FAQ as QA[],
  // The home page (HomePage.astro), top to bottom: hero with a working sample, your AI, features,
  // networks, the price comparison, pricing, FAQ and the closing call to action.
  home: {
    // ApprovalPreview.astro: one request to Claude and the drafts it leaves in PostDelegate.
    // The times in `ask`, `posts` and `approved` are the same event, so change them together, with the Friday 10:00 slot in ApprovalPreview.astro.
    preview: {
      label: 'Sample: one request to Claude and three drafts to approve',
      tryApproval: 'Try the demo',
      sample: 'Sample',
      asking: 'You ask Claude',
      ask: 'Lumen Coffee has a free tasting this Saturday, 9 to 11 am. Write a post for Instagram, Threads and Google Business for Friday at 10. Use the tasting photo from my library.',
      waiting: 'PostDelegate · Approvals',
      posts: {
        instagram: 'New roast this Saturday. Join us for a free tasting from 9 to 11 am.',
        threads: 'Free tasting this Saturday, 9 to 11 am. Come try the new roast.',
        google_business: 'Join us this Saturday from 9 to 11 am for a free tasting of our new roast.',
      },
      revised: 'New roast this Saturday. Join us for a free tasting from 9 to 11 am. Bring a friend.',
      draft: 'Three drafts are waiting. Nothing goes out yet.',
      edit: 'Add “Bring a friend.”',
      edited: 'Instagram draft updated. Nothing goes out yet.',
      approve: 'Approve all three',
      approved: 'Approved. All three go out Friday at 10:00.',
      reset: 'Start over',
    },
    title: "PostDelegate | Agentic AI Scheduler for Social Media",
    description: (count: number) => `PostDelegate is an agentic AI scheduler for social media. Plan, write, and schedule posts across ${count} networks with AI agents. Review it all in one calendar.`,
    appDescription: "PostDelegate is an agentic AI scheduler for social media. Connect Claude, ChatGPT, or another compatible agent to plan a campaign, tailor each post to its channel, and schedule it. You can review the full calendar, share posts with clients, or write them yourself.",
    appFeatures: ['Visual content calendar', 'Post composer with per-channel settings', 'Content Studio: vertical 1080×1920 videos with a hook line or word-by-word captions', 'Bulk video scheduling across your posting time slots', 'Bulk post import from CSV', 'Daily views gained analytics for YouTube channels', 'YouTube publish later and AI content label', 'Media library', 'Workspaces and team members', 'MCP server and REST API on every plan', 'Bring your own AI: Claude, ChatGPT or Cursor over MCP, or your own OpenAI key', 'Agent files for Claude, ChatGPT, Cursor and coding agents'],
    h1: 'Your AI drafts the posts. ',
    h1Mark: 'You approve',
    h1End: ' what goes out.',
    lead: (count: number) => `PostDelegate is a social media scheduler that works with Claude, ChatGPT, Cursor and other AI assistants. Ask for a post in chat, check the drafts, and approve them. PostDelegate publishes to ${count} networks on schedule.`,
    startTrial: (days: number) => `Start a ${days}-day trial for $0`,
    trialNote: (price: number) => `No card needed. Then from $${price}/month.`,
    assistantsLabel: 'Works with the assistant you already use.',
    aiTitle: 'Use the AI subscription you already have.',
    aiIntro: 'Connect Claude (any plan), Cursor or ChatGPT (Business, Enterprise, Edu) and ask for posts in a chat. No API key, no AI credits to buy.',
    setupLink: (name: string) => `Set up ${name}`,
    claudeNote: 'PostDelegate is not affiliated with or endorsed by Anthropic or OpenAI.',
    aiProof: 'PostDelegate is listed in <a class="text-link" href="https://claude.ai/directory/postdelegate" target="_blank" rel="noopener">Claude’s connectors directory</a>.',
    aiPlansTitle: 'Which plans can connect',
    // the plans come from the table in /docs/mcp; bots covers Grok Bot, Meta Muse and OpenBot
    aiPlans: {
      claude: 'Every plan, Free included.',
      chatgpt: 'Business, Enterprise and Edu.',
      codex: 'Your ChatGPT plan.',
      cursor: 'Your Cursor plan.',
      bots: 'Accounts that can add custom connectors.',
      other: 'Any other app that supports MCP.',
    },
    featuresTitle: 'A social media scheduler with a calendar, approvals and video.',
    // same order as the pictures in HomePage.astro
    features: {
      approvals: { title: 'Clients approve from a link', text: 'Send a link and your client sees the post as it will look. They approve it or request changes, with no account to create.' },
      calendar: { title: 'One calendar for every channel', text: 'Drafts, posts in review and scheduled posts sit side by side. Filter by client, and drag a post to another day to move it.' },
      studio: { title: 'Content Studio', text: 'Turn a clip into a captioned vertical video, ready to schedule.' },
      bulk: { title: 'Bulk video', text: 'Drop in up to 50 videos and PostDelegate spreads them across your posting slots.' },
    },
    learnMore: 'Learn more',
    client: {
      alt: 'A sample client approval page: a post for Lumen Coffee with a note from the client and buttons to approve or request changes',
      note: 'Looks great. Can we say there is parking behind the café?',
      from: 'Maya, Lumen Coffee',
      approve: 'Approve',
      changes: 'Request changes',
    },
    calendarAlt: 'Part of the PostDelegate calendar: published, scheduled, in review and draft posts for several channels, side by side on each day',
    studioAlt: 'A vertical video of a coffee cup with a caption across the lower third',
    studioCaption: 'Slow pour, big flavor',
    bulkAlt: 'Four videos, each placed in its own posting slot during the week',
    demoAlt: 'The PostDelegate calendar in week view: a labeled sidebar, a channel strip for three example brands (Harbor Fitness, Lumen Coffee and Northwind), a week of scheduled, published and draft posts, and a This week panel with approval actions',
    channelsTitle: (count: number) => `Schedule to ${count} networks from one calendar.`,
    instagramNote: '<b>Instagram</b> needs a Business or Creator account.',
    tiktokNote: '<b>TikTok</b> posts from an assistant or a bulk upload arrive in your TikTok inbox, and you finish them in the TikTok app within 24 hours. Posts sent straight from the composer are visible only to you until TikTok finishes its audit.',
    // p: the channel count compared and the monthly price of each side, from plans.ts and tools/buffer.json
    switchTitle: (p: { channels: number; us: number; them: number }) => `${p.channels} channels with a team: $${p.us} a month, not $${p.them}.`,
    switchText: (channels: number) => `Buffer’s Team plan charges for each channel. Ours is one price for ${channels} channels and as many teammates as you need.`,
    switchSource: (p: { rate: number; url: string; date: string }) => `Monthly billing, in USD. Buffer Team costs $${p.rate} per channel on <a href="${p.url}" target="_blank" rel="noopener">Buffer’s pricing page</a>, checked on ${p.date}.`,
    pricingTitle: "Choose a plan by channel count.",
    pricingMore: 'Compare every plan',
    compareLine: 'Full comparisons: <a href="/compare/buffer">Buffer</a> · <a href="/compare/hootsuite">Hootsuite</a> · <a href="/compare/publer">Publer</a>',
    faqTitle: 'Frequently asked questions.',
    // p: live network count and names (from networks.ts), trial days and the lowest monthly price (from plans.ts)
    faq: (p: { count: number; live: string; days: number; price: number }) => [
      { q: 'What is PostDelegate?', a: 'PostDelegate is a social media scheduler that works with the AI assistant you already use. Ask Claude, ChatGPT, Cursor or another connected assistant for posts, check the drafts in one calendar, and approve what goes out. You can also write and schedule every post yourself.' },
      { q: 'Can my assistant post without asking me?', a: 'Not in a new workspace. A post your assistant schedules waits in Approvals until a person approves it in PostDelegate, and an assistant can’t approve its own posts. A workspace admin can turn this off. Posts sent through the REST API or the CLI skip approval unless an admin turns it on for them too. See <a href="/docs/approvals">approvals</a>.' },
      { q: 'Do I need a credit card for the trial?', a: `No. You can try any plan free for ${p.days} days without a card. Add a card before the trial ends to keep your plan, from $${p.price}/month. If you don’t choose a plan, your workspace pauses and your posts are kept. You can also skip the trial with Pay now on the <a href="/pricing">pricing page</a>.` },
      { q: 'Which networks can I connect?', a: `${p.count} today: ${p.live}. Connect a Business or Creator account through Instagram Login. Connect your Threads profile separately. LinkedIn company Pages and Pinterest are still awaiting approval. X works only through your own X developer app, and X bills you for API use. See <a href="/platforms">platform status</a>.` },
      { q: 'How much does the AI cost?', a: 'Nothing from us. You use your own assistant on your own plan: Claude (any plan), Cursor or ChatGPT (Business, Enterprise or Edu). See <a href="/docs/mcp#which-subscriptions-work">which plans can connect</a>. There are no AI credits and no markup. An OpenAI key is optional: it turns on the AI tools inside the app, and OpenAI bills you directly for them.' },
      { q: 'Is my data safe?', a: 'Connection tokens and the credentials you enter are encrypted at rest, and off-site backups are encrypted before they leave the server. Uploaded media is served from public links, so upload only what you intend to publish. Read the <a href="https://app.postdelegate.com/legal/privacy/">privacy policy</a> and the <a href="/licenses">source code (AGPL-3.0)</a>.' },
      { q: 'Is there a mobile app?', a: 'Yes. The <a href="https://apps.apple.com/app/postdelegate/id6849833829">iPhone app</a> needs iOS 17 or later. You can plan your week, write drafts, attach a photo, schedule posts and review posts that wait for approval. The <a href="https://play.google.com/store/apps/details?id=com.postdelegate.app">Android app</a> shows your calendar, including drafts from your AI assistants. You can write posts, attach photos or an MP4 video, and save or schedule them.' },
      { q: 'Can I cancel anytime?', a: 'Yes. A workspace admin cancels from Billing, and the plan runs to the end of the period you have paid for. See <a href="/docs/billing">plans and billing</a>.' },
    ] as QA[],
    ctaTitle: 'Get next week’s posts off your plate.',
    ctaText: (days: number, price: number) => `${days} days free, no card. Then from $${price}/month.`,
    supportBubble: 'Support',
  },
  pricingPage: {
    title: (days: number) => `PostDelegate Pricing: Plans and ${days}-Day Free Trial`,
    description: (price: number, days: number) => `PostDelegate plans start at $${price} a month, with channels, team members and webhooks compared by plan. Every plan has a ${days}-day free trial, no credit card needed.`,
    eyebrow: 'Plans',
    h1: (price: number, days: number) => `Plans from $${price}. Try any of them free for ${days} days.`,
    lead: 'Pick a plan by how many channels you need. Team, Pro and Ultimate include unlimited team members with no per-seat price, and the calendar, MCP server, REST API and Content Studio come with every plan.',
    billingGuide: 'Read the billing guide',
    trialNote: (note: string) => `${note} · One trial per email`,
    heroNetworks: (count: number) => `Publish to <b>${count} live networks</b> on every plan`,
    compareTitle: 'Compare plans',
    // above the plan table on phones, where it scrolls sideways
    compareScrollHint: 'Swipe sideways to see every plan',
    feature: 'Feature', yes: 'Yes', no: 'No',
    rowMonthly: 'Monthly price',
    rowYearly: 'Yearly price',
    rowChannels: 'Channels',
    channelsExtra: (channels: number, price: number, max: string) => `${channels}, then $${price}/month per extra channel, up to ${max}`,
    rowPosts: 'Posts per month', postsValue: 'Unlimited',
    rowTeam: 'Team members', teamValue: 'Unlimited',
    rowReports: 'PDF report and scheduled email report',
    rowApi: 'Public API and MCP',
    rowStudio: 'Content Studio (fair use)',
    rowAi: 'AI on your own subscription (OpenAI key optional)',
    rowWebhooks: 'Webhooks',
    rowTrial: 'Free trial', trialValue: (days: number) => `${days} days`,
    questionsTitle: 'Before you get started',
    trialQ: 'How does the free trial work?',
    trialA: (days: number) => `You can try any plan free for ${days} days without a card, or choose Pay now to skip the trial. Add a card any time before the trial ends to keep your plan; the first payment is taken when the trial ends. If it ends without a card, your workspace is paused until you choose a plan. Your posts are kept, and your channels and team members are switched back on when you subscribe to a plan that includes them. Each email address gets one free trial.`,
    channelsQ: 'Which channels can I connect?',
    channelsA: (count: number) => `${count} networks connect today, including YouTube, Facebook Pages, Bluesky, Slack, TikTok and LinkedIn personal profiles. Connect a Business or Creator account through Instagram Login. Connect your Threads profile separately. LinkedIn company Pages and Pinterest are still awaiting approval. X works only through your own X developer app (X bills you for API use). See <a href="/platforms">platform coverage</a> and the <a href="/roadmap">roadmap</a>.`,
    extraQ: (channels: number) => `What if I need more than ${channels} channels?`,
    extraA: (p: { plan: string; channels: number; monthly: number; yearly: string; extra: number; max: string }) => `${p.plan} includes ${p.channels} channels, then each extra channel costs $${p.monthly} a month, or $${p.yearly} a year on yearly billing, up to ${p.extra} extra channels (${p.max} in total). A workspace admin adds them under <strong>Extra channels</strong> on the Billing page once the plan is paid. Changes are prorated, and you cannot go below the channels you already have connected.`,
    changeQ: 'Can I change or cancel my plan?',
    changeA: 'Yes. A workspace admin can change plan, update the payment method or cancel on the <strong>Billing</strong> page in the app. To cancel, choose <strong>Cancel Subscription</strong>. The cancellation takes effect at the end of the period you have already paid for, and you can reactivate on the same page before that date. See <a href="/docs/billing">plans and billing</a>.',
    aiQ: 'Is AI included in the price?',
    aiA: 'PostDelegate does not sell AI, so there are no AI credits, no markup and no monthly cap. Connect the assistant you already have, such as Claude (any plan), Cursor or ChatGPT (Business, Enterprise or Edu), through <a href="/docs/mcp#which-subscriptions-work">MCP</a>, which is included in every plan. An OpenAI API key is optional: an admin can add one in <strong>Settings → AI</strong> to turn on AI writing, the Agent and AI images inside the app, and OpenAI bills you directly. Without a key, those features stay off. AI video is not available.',
    moreTitle: 'More questions',
    compareLinks: 'Switching from another tool? Compare PostDelegate with <a href="/compare/buffer">Buffer</a>, <a href="/compare/hootsuite">Hootsuite</a>, <a href="/compare/publer">Publer</a> and <a href="/compare/sprout-social">Sprout Social</a>, or see <a href="/compare">every comparison</a>.',
  },
  waitlist: {
    notifyLink: 'Get an email when it’s live',
    title: 'Get an email when it’s live',
    lead: 'Pick a network and we’ll email you the day it can be connected.',
    network: 'Network',
    email: 'Email address',
    submit: 'Notify me',
    sending: 'Sending…',
    consent: (privacy: string) => `We’ll email you once when it’s live. Nothing else. <a href="${privacy}">Privacy policy</a>.`,
    success: 'Done. We’ll email you once when it’s live.',
    invalid: 'Check the email address and try again.',
    unavailable: 'This network can’t be joined right now. It may be live already.',
    busy: 'Too many tries from this connection. Try again in an hour.',
    error: 'That didn’t go through. Check your connection and try again.',
    nojs: 'Turn on JavaScript to use this form, or email support@postdelegate.com and we’ll tell you when it’s live.',
  },
  platformsPage: {
    title: (count: number) => `Supported Social Networks: ${count} Live Today | PostDelegate`,
    description: (count: number) => `Explore ${count} networks you can connect to PostDelegate, including professional Instagram accounts, Threads, Facebook Pages and YouTube.`,
    eyebrow: 'Platform coverage',
    h1: (count: number) => `Supported social networks: ${count} live today.`,
    lead: "Connect an available network from Add Channel. Coming-soon networks await platform approval. Reddit and X connect through an app you create yourself.",
    ask: 'Ask about a channel',
    note: 'Networks marked available can be connected from Add Channel in your workspace. Account types and permissions still affect what each connection can do. See the <a href="/docs/channels">channel guides</a> for details.',
    changed: (date: string) => `List last changed ${date}.`,
    connectIt: 'Connect it in your workspace',
    notYet: 'Not connectable yet',
    available: 'Available',
    waiting: 'Coming soon (awaiting platform approval)',
    liveTitle: (count: number) => `Live today (${count})`,
    waitingTitle: (count: number) => `Coming soon (awaiting platform approval): ${count}`,
    waitingText: 'None of these can be connected yet. Each one opens once its platform approves PostDelegate and the connection is switched on. We don’t give dates.',
    ownAppTitle: 'Reddit and X: bring your own app',
    ownAppText: (count: number) => `Reddit and X are not among the ${count} networks above, and PostDelegate doesn’t offer a shared connection for either. Instead, Add Channel offers “Reddit (Own app)” and “X (Own app)”, which work with an app you create in your own account. For Reddit you create a Reddit “web app” and paste its client ID and secret; it is meant for your personal, non-commercial use (check Reddit’s Data API terms), and it is connected in the app, not through the public API. For X you create an app at console.x.com with Read and write permissions and paste its API Key, API Key Secret, Access Token and Access Token Secret. X charges for API access and bills your own X developer account, not PostDelegate.`,
    ownAppCard: 'Connect it with an app you create yourself',
    ownAppLabel: 'Your own app',
    googleNote: 'A Google login creates access to PostDelegate; it does not connect a YouTube channel or Google Business Profile. Each publishing destination has its own connection flow.',
  },
  botPage: {
    title: 'Custom MCP connectors',
    heading: (name: string) => `Connect ${name} to PostDelegate`,
    settings: 'Open PostDelegate',
    help: (name: string) => `${name} help`,
    signIn: 'Approve workspace access',
    approve: 'Sign in on app.postdelegate.com. Check the workspace and permissions before you approve. Keep passwords and API keys out of chat.',
    check: 'Check your channels',
    verify: 'Compare the result with Channels in PostDelegate. If needed, send this request.',
    test: 'List my connected PostDelegate channels only. Do not create, schedule or publish anything.',
    copyUrl: 'Copy URL',
    copyPrompt: 'Copy prompt',
    copied: 'Copied',
    manual: 'Copy manually',
    setupPrompt: (url: string) => `Add PostDelegate as a custom connector using ${url} over HTTP with OAuth. Send me the sign-in link. After I approve, list my connected channels only. Do not create or publish anything.`,
    'grok-bot': {
      label: 'Add a Remote HTTPS connector',
      intro: 'Use Grok Bot to check your social calendar and prepare drafts in PostDelegate. Start by adding a custom connector in the desktop app.',
      start: 'Already added? Open Connect apps → Your plugins → PostDelegate → Connect. Otherwise choose Connect apps → Add a custom connector, select Remote HTTPS, name it PostDelegate, paste the URL and choose Add plugin.',
      approve: 'On Mac, the consent screen may say “Cursor”. Approve only if you started this in Grok Bot, the page is on app.postdelegate.com and the return host is www.cursor.com. Check the workspace and permissions.',
      note: 'Your team may restrict custom servers. If you need a key, use a scoped agent key in the connector’s HTTP headers.',
    },
    'muse': {
      label: 'Ask Muse to add a connector',
      intro: 'Ask Meta Muse to connect to your PostDelegate workspace in chat. Check your channels before asking for a draft.',
      start: 'Send this prompt in Muse. Open the sign-in link it offers.',
      note: 'Custom connectors depend on your Muse account. Meta does not review these connections. Check the permissions carefully.',
    },
    'openbot': {
      label: 'Add a custom app',
      intro: 'Connect OpenBot to your PostDelegate calendar through a custom app. Check which accounts your agents can see before asking for a draft.',
      start: 'Open Marketplace → Apps → Add custom. Name the server PostDelegate, enter the URL, save it and choose Sign in.',
      note: 'You need permission to add servers. Connected apps may be available to all agents on your server.',
    },
  },
  agentsPage: {
    title: 'AI Agents for Social Media Scheduling | PostDelegate',
    description: 'Connect your own AI assistant or software to PostDelegate through MCP and the REST API. Agents draft and schedule posts, and every post stays under your review.',
    eyebrow: 'Automation',
    h1: 'AI agents for social media scheduling',
    lead: 'Use the assistant you already have. PostDelegate offers an MCP server and a REST API so your tools can prepare content while you keep the final say.',
    readDocs: 'Read the docs',
    // links to the English setup docs of each assistant
    assistantsTitle: 'Set up your assistant',
    assistantsLead: 'Each guide has the server address and the steps for that assistant.',
    // same order as the cards in AgentsPage.astro: /mcp, /api, /claude-cowork, /codex
    guides: [
      { title: 'MCP connections', text: 'How compatible AI clients connect to PostDelegate and what they can do.' },
      { title: 'The REST API', text: 'The developer interface behind drafts, media and publishing workflows.' },
      { title: 'Claude and Cowork', text: 'Add PostDelegate from Claude’s connectors directory.' },
      { title: 'Codex and coding agents', text: 'Connect Codex, Cursor and other coding tools over MCP.' },
    ] as Card[],
    explore: 'Explore the integration →',
    body: '<h2>How it connects</h2><p>The address of the PostDelegate MCP server is:</p><pre dir="ltr"><code>https://app.postdelegate.com/api/mcp</code></pre><p>Add it to your assistant and sign in with your PostDelegate account. If your client cannot open a sign-in page, send your workspace API key in this header: <code>Authorization: Bearer YOUR_API_KEY</code>.</p><p>In Claude Code, run this command, then run <code>/mcp</code> to sign in:</p><pre dir="ltr"><code>claude mcp add --transport http postdelegate https://app.postdelegate.com/api/mcp</code></pre><p>The <a href="/docs/mcp/clients">client setup guide</a> covers Codex, Cursor and other tools. The <a href="/guides/social-media-mcp-server">MCP server guide</a> explains what an assistant can do once it is connected.</p><h2>Start with one draft</h2><p>Ask your assistant to list your channels, then to save one post as a draft. Check the channel, the text and the time on your calendar before you schedule it.</p><h2>You decide what gets published</h2><p>In new workspaces, posts that an AI assistant schedules wait until a person approves them. You can change this in the settings, limit the channels agents can use and set a daily maximum. Read about <a href="/docs/approvals">approvals</a> and <a href="/guides/ai-social-media-agent-guardrails">safe limits for an AI agent</a>.</p><aside class="doc-note">PostDelegate does not provide an AI of its own: you bring your own assistant. The MCP server and REST API are included on every plan, and only the channels listed as available in the <a href="/docs/channels">channel guides</a> can be published to today.</aside><h2>Files for agents and developers</h2><ul><li><a href="/llms.txt">llms.txt</a>: a short description of PostDelegate with links to the main pages.</li><li><a href="/agents/postdelegate/SKILL.md">SKILL.md</a>: the posting rules as a skill for Claude and other agents.</li><li><a href="/agents/AGENTS.md">AGENTS.md</a>: instructions for the coding agents in your project.</li><li><a href="/openapi.json">openapi.json</a>: the REST API as an OpenAPI 3.1 file. The <a href="/docs/api">REST API docs</a> cover authentication and rate limits.</li></ul><p>Ask <a href="/support">PostDelegate support</a> if you get stuck.</p>',
  },
  mcpPage: {
    title: 'Social Media MCP Server for Claude & ChatGPT | PostDelegate',
    description: (count: number) => "Connect Claude, ChatGPT or Cursor to your social media calendar. New workspaces require approval for AI posts by default. Try it free for 7 days.",
    eyebrow: 'MCP',
    h1: 'Social media MCP server for Claude, ChatGPT and Cursor',
    lead: (count: number) => `The assistant you already use can draft and schedule posts on ${count} networks. The MCP server is included in every plan. In new workspaces, posts an assistant schedules wait until a person approves them.`,
    readDocs: 'Read the MCP docs',
    body: mcpBody,
  },
  claudePage: {
    title: 'Claude Connector for Social Media | PostDelegate',
    description: 'Add PostDelegate to Claude from the connectors directory and turn a conversation into drafts and scheduled posts on your calendar, with your review first.',
    eyebrow: 'Claude and Cowork',
    h1: 'Claude connector for social media scheduling',
    lead: (price: number) => `Add PostDelegate to Claude and ask for a post. You get a draft on your calendar to review. It is included in every plan, from $${price} a month.`,
    connect: 'Connect Claude',
    body: '<h2>Connect Claude in three steps</h2><ol><li>Open <a href="https://claude.ai/directory/postdelegate" target="_blank" rel="noopener">PostDelegate in Claude’s connectors directory</a>. You can also open Customize, then Connectors in Claude, click + and find PostDelegate.</li><li>Choose Connect and sign in to PostDelegate.</li><li>Click Authorize. Claude then shows the connector as connected.</li></ol><p>You can also add the server address <code>https://app.postdelegate.com/api/mcp</code> as a custom connector. That way you also get Studio video rendering and an upload widget. The <a href="/docs/mcp/claude">Claude setup guide</a> has the steps for both.</p><h2>Your first request</h2><p>Start with something small, then ask for a draft:</p><ul><li>“List my PostDelegate channels.”</li><li>“Write a short post announcing our new feature and save it as a draft on my Bluesky channel for tomorrow at 9am. Show me the preview link.”</li></ul><p>Claude looks up your channels, reads the rules for Bluesky and saves the draft. You get a preview link, and the draft is on your calendar. Say “draft” when you want to review a post first, and “schedule” only when you are ready.</p><h2>You decide what gets published</h2><p>Claude shows a prompt before it runs a tool that changes something. In new workspaces, posts that an AI assistant schedules also wait until a person approves them. Read about <a href="/docs/approvals">approvals</a> and <a href="/guides/ai-social-media-agent-guardrails">safe limits for an AI agent</a>.</p><p>The <a href="/docs/mcp/tools">tools reference</a> lists what Claude can do. The guide on <a href="/guides/schedule-social-media-posts-with-claude">scheduling posts with Claude</a> goes through the full flow.</p><aside class="doc-note">PostDelegate is not affiliated with or endorsed by Anthropic. On Team and Enterprise plans an owner adds the connector first, and then each member connects.</aside>',
  },
  codexPage: {
    title: 'Schedule Social Media Posts from Codex | PostDelegate',
    description: 'Connect Codex, Cursor, Claude Code and other coding agents to PostDelegate over MCP or the REST API, with copy-paste setup for each client in the docs.',
    eyebrow: 'Codex and coding agents',
    h1: 'Schedule social media posts from Codex, Cursor and Claude Code',
    lead: (price: number) => `Add the PostDelegate MCP server to your coding agent and ask for a post. You get a draft with a preview link. It is included in every plan, from $${price} a month.`,
    setup: 'MCP client setup',
    body: '<h2>Connect Codex</h2><p>Run this command in your terminal:</p><pre dir="ltr"><code>codex mcp add postdelegate --url https://app.postdelegate.com/api/mcp</code></pre><p>Your browser opens so you can sign in to PostDelegate. If it does not open, run <code>codex mcp login postdelegate</code>.</p><h2>Connect Claude Code</h2><p>Run this command, then run <code>/mcp</code> inside Claude Code to sign in:</p><pre dir="ltr"><code>claude mcp add --transport http postdelegate https://app.postdelegate.com/api/mcp</code></pre><h2>Connect Cursor and other tools</h2><p>The <a href="/docs/mcp/clients#cursor">Cursor steps</a> have an install link and the configuration file. The <a href="/docs/mcp/clients">client setup guide</a> has the steps for other tools.</p><h2>Your first request</h2><p>A launch post is a good first task. For example:</p><ul><li>“Read CHANGELOG.md, write a short post about the latest release and save it as a draft on my Bluesky channel. Do not schedule it.”</li></ul><p>The agent looks up your channels, reads the rules of the network and saves the draft. PostDelegate returns a post id and a preview link, so you can check the post before you schedule it.</p><h2>Give your agent the rules</h2><p>Add <a href="/agents/AGENTS.md">AGENTS.md</a> to your repository, so the agent knows the tools and the safety rules. In new workspaces, posts that an AI assistant schedules wait until a person approves them. Read about <a href="/docs/approvals">approvals</a> and <a href="/guides/ai-social-media-agent-guardrails">safe limits for an AI agent</a>.</p><h2>Use the REST API in scripts</h2><p>Scripts and build jobs can call the <a href="/api">REST API</a> directly. See also the <a href="/agents">agent overview</a> and the <a href="/mcp">MCP server</a>.</p>',
  },
  apiPage: {
    title: (count: number) => `Social Media Posting API for ${count} Networks | PostDelegate`,
    description: (count: number, price: number) => `Post to ${count} social networks from your own code with one REST API. See a working request, its response, the rate limit and prices from $${price} a month.`,
    eyebrow: 'REST API',
    h1: 'Social media posting API',
    lead: (p: { count: number; price: number; days: number }) => `Create drafts and schedule posts on ${p.count} networks with one REST API. It is included in every plan, from $${p.price} a month, and you can try it free for ${p.days} days.`,
    readDocs: 'Read the API docs',
    discuss: 'Discuss an integration',
    body: (p: { request: string; response: string; perHour: number; count: number; live: string; prices: string }) => `<h2>Create a post with one request</h2><p>Send the channel, the text and the time to <code>POST /posts</code>. This request saves a draft on your calendar:</p>${p.request}<p>The API answers <code>201</code> and returns a post id for each channel:</p>${p.response}<p>To schedule the post, change <code>draft</code> to <code>schedule</code> and set <code>date</code> to a future time in UTC. If the time has already passed, the post publishes right away. The type <code>now</code> also publishes right away.</p><p>Some networks need more than text. For example, YouTube needs a title, a visibility and a video, and Slack needs the channel to post in. <code>GET /integration-settings/:id</code> lists the <code>settings</code> fields and rules for a channel, and the <a href="/docs/channels">channel guides</a> explain them.</p><h2>Start in three steps</h2><ol><li>Connect your social accounts in PostDelegate with Add Channel.</li><li>Copy your API key from Settings, Agents / Dev. Send the key in the <code>Authorization</code> header, as in the example.</li><li>Call <code>GET /integrations</code> to get your channel ids. Then create a draft and check it on the calendar.</li></ol><p>Every path starts with <code>https://app.postdelegate.com/api/public/v1</code>.</p><h2>Limits and checks</h2><ul><li>Each workspace can send ${p.perHour} <code>POST /posts</code> requests an hour. After that the API answers <code>429</code> for one hour. The <code>Retry-After</code> header gives the seconds left. One request can cover several channels and counts once.</li><li>The API applies the same checks as the app. If a post breaks a rule of a network, the answer is <code>400</code> with the reason and the channel name, or the position of the entry in <code>posts</code>, such as <code>posts.0</code>.</li><li>Call the API from a server or a script. Browsers cannot call it from another website.</li><li>To hear when a post is published, set up a <a href="/docs/webhooks">webhook</a>.</li></ul><h2>Networks you can post to</h2><p>${p.count} networks connect today: ${p.live}.</p><h2>When this API is not the right fit</h2><ul><li>LinkedIn company Pages and Pinterest cannot be connected yet. They are waiting for approval. LinkedIn works for personal profiles.</li><li>Instagram needs a Business or Creator account.</li><li>X works only through your own X developer app, and X bills you for API use.</li><li>Posts for TikTok go to the TikTok inbox of the account. You finish them in the TikTok app.</li><li>If you build a product for other people, each of them needs a PostDelegate workspace. They authorize your <a href="/docs/api#apps-and-oauth-tokens">OAuth app</a>, and you post with the token you receive.</li></ul><h2>Prices</h2><p>The API is included in every plan. Prices are in US dollars.</p>${p.prices}<p>See <a href="/pricing">what each plan includes</a>.</p><h2>For AI agents and code generators</h2><p>The <a href="/openapi.json">OpenAPI 3.1 file</a> describes every endpoint. You can import it into Postman or a code generator. Coding agents can read <a href="/agents/AGENTS.md">AGENTS.md</a>. An AI assistant can use the <a href="/mcp">MCP server</a> to work with the same calendar.</p><h2>Keep credentials out of content</h2><p>Store your API key in your application or agent’s secure settings. Do not include it in prompts, public repositories or screenshots. You can rotate it at any time in the app.</p><h2>Explore the docs</h2><p><a href="/docs/api">API</a> · <a href="/docs/api/posts">Posts</a> · <a href="/docs/api/uploads">Uploads</a> · <a href="/docs/api/channels">Channels</a> · <a href="/docs/webhooks">Webhooks</a> · <a href="/docs/mcp">MCP</a> · <a href="/agents">Agent overview</a> · <a href="/best/social-media-scheduling-apis">Social media scheduling APIs compared</a></p>`,
  },
  comparePage: {
    title: 'Social Media Scheduler Comparisons (2026) | PostDelegate',
    description: 'Compare PostDelegate with Buffer, Hootsuite, Later, Publer, Sprout Social and other social media schedulers: pricing, free trial, AI approach and workflow.',
    eyebrow: 'Compare',
    h1: 'Social media scheduler comparisons, with every price sourced.',
    lead: 'Prices, limits, AI and networks side by side. Each competitor price links to the page we read it from.',
    // same order as VERSUS in ComparePage.astro: postiz, buffer, hootsuite, later, sprout-social, publer, post-bridge
    versus: [
      { title: 'PostDelegate vs Postiz', text: 'Plan prices, free trial, channel limits, AI approach and support side by side.' },
      { title: 'PostDelegate vs Buffer', text: 'Flat plans or per-channel pricing, free trial, AI, approvals and networks.' },
      { title: 'PostDelegate vs Hootsuite', text: 'Flat plans or per-seat pricing, approvals, AI, inbox and networks.' },
      { title: 'PostDelegate vs Later', text: 'Plan prices, post and user limits, AI credits or your own assistant, and networks.' },
      { title: 'PostDelegate vs Sprout Social', text: 'Per-seat or flat pricing, free trial, AI, API access and networks.' },
      { title: 'PostDelegate vs Publer', text: 'Per-account or flat pricing, entry options and trial, API and MCP access, and networks.' },
      { title: 'PostDelegate vs Post Bridge', text: 'Plan prices, account limits, free trial, team members, networks, API and MCP side by side.' },
    ] as Card[],
    pairsTitle: 'Head-to-head comparisons',
    pairsIntro: 'Two other tools side by side, with prices read from each vendor\'s own pricing page and a separate note on where PostDelegate fits.',
    morePairsTitle: 'More head-to-head comparisons',
    // same order as PAIRS in ComparePage.astro
    pairs: [
      { title: 'Postiz vs Buffer', text: 'Flat plans or per-channel pricing, worked costs at 3, 10 and 30 accounts, self-hosting, API and MCP.' },
      { title: 'Postiz vs Mixpost', text: 'Two self-hosted schedulers with AGPL-3.0 code: one-time licenses, server stack, 12-month cost and networks.' },
      { title: 'Postiz vs Post Bridge', text: 'Flat plans by account count, worked costs, team seats, networks, API and MCP, and self-hosting.' },
      { title: 'Postiz vs Blotato', text: 'Scheduling first or AI content first: AI credits, account limits, networks and API access during the trial.' },
      { title: 'Postiz vs Zernio', text: 'A scheduling app or a social media API: per-channel or per-account pricing, MCP, webhooks and SDKs.' },
      { title: 'Publer vs Buffer', text: 'Free plans and the X catch, per-account or per-channel pricing, bulk CSV, RSS, approvals, API and MCP.' },
      { title: 'Publer vs Metricool', text: 'Per-account or per-brand pricing, analytics and competitor tracking, bulk tools and the cost of adding X.' },
      { title: 'Postiz alternatives', text: 'Hosted, self-hosted and API options, with a fair section on when to stay on Postiz.' },
      { title: 'Blotato alternatives', text: 'Plan prices, account limits, AI credits and free trials compared.' },
    ] as Card[],
    body: '<p>PostDelegate is open source (AGPL-3.0). See <a href="/licenses">/licenses</a>.</p><p>Looking for a Buffer or Hootsuite alternative? See <a href="/alternatives">social media scheduler alternatives</a> for a short summary of each comparison.</p><h2>Try the work you actually do</h2><p>Choose an account you manage, prepare a representative post, and check the connection, review and scheduling experience. Confirm the platforms and features you need before choosing a paid service.</p>',
  },
  alternativesPage: {
    title: 'Social media scheduler alternatives in 2026 — PostDelegate',
    description: 'Looking for a Buffer, Hootsuite, Later, Sprout Social or Publer alternative? Plain comparisons of pricing, trials, AI, API and the networks each connects.',
    eyebrow: 'Alternatives',
    h1: 'Social media scheduler alternatives.',
    lead: 'Comparing Buffer, Hootsuite, Later, Sprout Social and Publer with PostDelegate, including where each of them is the better pick today.',
    seePricing: 'See pricing',
    crumbCompare: 'Compare',
    crumbAlternatives: 'Alternatives',
    comparisonsTitle: 'The comparisons',
    versus: (name: string) => `PostDelegate vs ${name}`,
    seeComparison: 'See the comparison →',
    // same order as the cards in AlternativesPage.astro: buffer, hootsuite, later, sprout-social, publer, post-bridge
    buffer: (low: number, high: number) => `Buffer charges $${low} to $${high} per channel a month for the first ten channels and has a free plan for three channels. It is cheaper for one to three channels; PostDelegate’s flat plans cost less from five channels up.`,
    hootsuite: 'Hootsuite is a full suite with an inbox and listening, from $99 per user a month. PostDelegate covers scheduling and approvals for a flat price, without the inbox.',
    later: 'Later is built for Instagram, TikTok and visual planning, with AI credits and post caps by plan. Use PostDelegate to plan Instagram Reels, Threads posts and YouTube videos in one calendar.',
    sprout: 'Sprout Social is a broad platform from $79 per seat a month, with its API on Advanced. PostDelegate includes the API and MCP on every plan.',
    publer: 'Publer prices per account and member and has a free plan. It is cheaper for one or two accounts; PostDelegate keeps one flat price as you grow.',
    postBridge: 'Plan prices, account limits, free trial, team members, networks, API and MCP side by side.',
    oneToolTitle: 'Alternatives to one tool',
    postizAlternatives: 'Postiz alternatives',
    postizAlternativesText: 'Hosted, self-hosted and API options compared by price, networks and MCP, including when to stay on Postiz.',
    seeAlternatives: 'See the alternatives →',
    postizVsBuffer: 'Postiz vs Buffer',
    postizVsBufferText: 'Worked monthly costs at 3, 10 and 30 accounts, with every price linked to its source.',
    // p: plan prices and channel counts from plans.ts, the live network count and names
    body: (p: { starter: number; starterChannels: number; team: number; teamChannels: number; pro: number; proChannels: number; ultimate: number; ultimateChannels: number; liveCount: number; live: string; days: number }) => `<p>PostDelegate is open source (AGPL-3.0). See <a href="/licenses">/licenses</a>.</p><p>Competitor details on each page come from the companies’ own websites. Plans change, so check each service’s website before you decide.</p><h2>How to choose a scheduler</h2><p>Most schedulers can put a post on a calendar. The differences that matter show up in four places. First, whether the exact accounts you manage can connect and publish today. Second, how the price is built: per channel, per account, per person or per plan, and what the total comes to for your real numbers. Third, how AI is paid for: an allowance or credits in the plan, or your own assistant or key. Fourth, how drafts get reviewed, by your team, your clients and any AI assistant that writes for you.</p><h2>Who PostDelegate suits</h2><ul><li><strong>Teams that work with AI assistants.</strong> The <a href="/mcp">MCP server</a> lets Claude, ChatGPT, Cursor, Claude Code and other MCP clients draft and schedule posts on every plan. Drafts can wait in the AI review inbox until a person approves them. A public <a href="/api">REST API</a> and webhooks are included too.</li><li><strong>Agencies that need client sign-off.</strong> Posts carry statuses, and clients approve posts from a link without creating an account. Customers keep each client’s channels together.</li><li><strong>Anyone watching the budget.</strong> Plans are flat: $${p.starter} a month for ${p.starterChannels} channels, $${p.team} for ${p.teamChannels} with team members, $${p.pro} for ${p.proChannels} and $${p.ultimate} for ${p.ultimateChannels}. They are not priced per person, and PostDelegate never charges for AI. Connect the assistant you already have, such as Claude, Cursor or ChatGPT (Business, Enterprise or Edu), through MCP. An OpenAI API key is optional: it turns on AI writing, the Agent and AI images inside the app, and OpenAI bills you directly.</li><li><strong>Publishers beyond the big feeds.</strong> ${p.liveCount} networks connect today: ${p.live}.</li></ul><h2>Who should look elsewhere for now</h2><p>LinkedIn company Pages and Pinterest are still awaiting approval. X works only through your own X developer app (X bills you for API use). If one of those is your main channel, Buffer, Hootsuite, Later, Sprout Social or Publer will serve you better today. The same goes if you need a shared inbox for replying to comments and messages, or social listening, which PostDelegate does not offer.</p><h2>Try it with your own content</h2><p>Every PostDelegate plan starts with a ${p.days}-day free trial that needs no credit card. Connect an account you manage, prepare a representative post, send it for approval and schedule it. Then compare that with the trial of any service above.</p>`,
    questionsTitle: 'Questions',
    faqBufferQ: 'What is a cheaper alternative to Buffer?',
    faqBufferA: (p: { starter: number; starterChannels: number; team: number; teamChannels: number }) => `For five or more channels, PostDelegate usually costs less than Buffer: $${p.starter} a month for ${p.starterChannels} channels and $${p.team} for ${p.teamChannels} channels with team members, where Buffer charges per channel. Check that the networks you need can connect today.`,
    faqAiQ: 'Which social media scheduler works with Claude or ChatGPT?',
    faqAiA: 'Several now do. PostDelegate has an MCP server on every plan, so Claude, ChatGPT, Cursor, Claude Code and other MCP clients can draft and schedule posts, and drafts can wait in an AI review inbox for a person to approve. Buffer, Hootsuite and Publer also offer MCP connections, on different plans.',
    faqMetaQ: "Can I publish to Instagram, Threads, Facebook, LinkedIn and TikTok?",
    faqMetaA: (live: string) => `Facebook Pages are available to connect today. Connect a Business or Creator account through Instagram Login. Connect your Threads profile separately. LinkedIn company Pages and Pinterest are still awaiting approval. X works only through your own X developer app (X bills you for API use). TikTok is available to connect today; until TikTok finishes its Direct Post audit, posts sent straight to TikTok can only be set to Only me and the TikTok account has to be private. To publish publicly, send the video to your TikTok inbox and post it from the app. Today you can also connect ${live}.`,
    independent: (operator: string) => `PostDelegate is operated independently by ${operator} and is not affiliated with or endorsed by any of the services compared here. Their names belong to their owners.`,
  },
  aboutPage: {
    title: 'About PostDelegate',
    description: 'PostDelegate is a social media scheduler operated by Nasida Apps LLC: one visual calendar, composer and media library for creators, teams and brands.',
    eyebrow: 'About PostDelegate',
    h1: 'A clearer home for your social content.',
    lead: 'PostDelegate (Post Delegate) is a social media scheduler operated by Nasida Apps LLC.',
    body: (site: Site, liveCount: number) => `<h2>What we are building</h2><p>PostDelegate (Post Delegate) is a social media scheduler operated by ${site.operator}. It brings a visual calendar, post composer and media library together for creators, teams and people working across brands.</p><h2>How it works</h2><p>Write a post once, tailor it for each channel and schedule it on the calendar. Teams share one workspace, with channels grouped by brand or customer. Every plan starts with a 7-day free trial that needs no credit card.</p><h2>Channels you can connect</h2><p>You can connect ${liveCount} networks today, including Facebook Pages, LinkedIn personal profiles, TikTok, YouTube, Bluesky, Mastodon, Google Business Profile, Telegram, Discord and Slack, as well as blogs and communities such as WordPress, Medium and DEV.to. Connect a Business or Creator account through Instagram Login. Connect your Threads profile separately. LinkedIn company Pages and Pinterest are still awaiting approval. The current list is on the <a href="/platforms">platforms</a> page. A network appearing there is not a guarantee that every account type or publishing feature is available yet.</p><h2>Bring your own AI</h2><p>PostDelegate never charges for AI. Connect the assistant you already have, such as Claude (any plan), Cursor or ChatGPT (Business, Enterprise or Edu), through MCP, which is included in every PostDelegate plan. An OpenAI API key is optional: it turns on AI writing, the Agent and AI images inside the app, and OpenAI bills you directly. Coding agents and your own scripts can work with your calendar too, through MCP or the public REST API. See the <a href="/docs">documentation</a> for setup.</p><h2 id="security">Accounts and your content</h2><p>Connect social accounts through the sign-in flow offered for that channel. Do not send your social passwords or access tokens to support or paste them into an AI conversation.</p><p>Read our <a href="${site.legal.privacy}">privacy policy</a> and <a href="${site.legal.terms}">terms</a> for the service's data practices and conditions. For account or data requests, <a href="/support#data-requests">contact support</a>.</p><h2>Who runs PostDelegate</h2><p>PostDelegate (Post Delegate) is operated by ${site.operator}, formed on 9 September 2026 in Wyoming, USA, at ${site.address}. For questions, feedback or partnership enquiries, email <a href="mailto:${site.email}">${site.email}</a>.</p>`,
  },
  supportPage: {
    title: 'Support — PostDelegate',
    description: 'Contact PostDelegate support about account access, channel connections, content or a data request, and see how to disconnect a channel or delete your account.',
    eyebrow: 'Support',
    h1: 'A little help with your next post.',
    lead: 'Tell us what happened and which part of your workflow needs a hand.',
    email: 'Email support',
    workspace: 'Open your workspace',
    body: (site: Site) => `<h2>Help us find the issue</h2><p>Include your workspace name, affected platform, the time and timezone, and what you expected to happen. An error message or a screenshot can help.</p><p>Remove passwords, API keys, access tokens, payment details and recovery codes before sending a screenshot. We do not need your social account password.</p><h2>Connecting a channel</h2><p>The <a href="/docs/channels">channels overview</a> and the <a href="/platforms">platforms</a> page list the networks you can connect today. Some networks are still waiting on platform approval. A platform appearing in our directory is not a guarantee that every account or publishing feature is available on PostDelegate.</p><h2 id="data-requests">Account and data requests</h2><p>Email <a href="mailto:${site.email}">${site.email}</a> from the email associated with your account and describe your request. Tell us whether you want to disconnect a channel, request information about your data, or delete your account. We may need to verify account ownership before acting.</p><p>See our <a href="${site.legal.privacy}">privacy policy</a> for details about the data the service processes.</p><h2>Useful links</h2><p><a href="/status">Service availability</a> · <a href="/platforms">Platform coverage</a> · <a href="/agents">Agent connections</a> · <a href="${site.source}">Application source</a></p>`,
  },
  // The scheduler page template, for the live networks.
  scheduler: {
    title: (name: string, action: string) => `${name} Scheduler: ${action} | PostDelegate`,
    eyebrow: (name: string) => `${name} · available now`,
    tryCaption: 'Try the caption checker',
    head: (name: string) => `${name} is live on PostDelegate`,
    headSub: (others: number) => `Plan it on one calendar with ${others} other live networks.`,
    note: (name: string, docs: string) => `<strong>Available now.</strong> Connect ${name} from <strong>Add Channel</strong> on the calendar page. The <a href="${docs}">${name} guide</a> has the exact fields and post settings.`,
    howTo: (action: string) => `How to ${action}`,
    publishTitle: (name: string) => `What you can publish to ${name}`,
    settingsTitle: (name: string) => `${name} post settings`,
    setting: 'Setting', notes: 'Notes',
    beforeTitle: 'Before connecting',
    readGuide: (name: string, docs: string) => `Read the <a href="${docs}">${name} guide</a> in our documentation for connection steps, post settings and troubleshooting.`,
    planTitle: (name: string) => `Plan ${name} with the rest of your channels`,
    planText: (name: string) => `${name} sits on the same calendar as every other channel you connect. In one post you can pick several channels, write the content once and adjust it for each, and every channel keeps its own settings. Save a draft to review a post first, choose Add to Calendar to schedule it, or choose Post now to send it immediately. The <a href="/docs/posts">scheduling guide</a> covers drafts, repeats, previews and time slots.`,
    aiTitle: (name: string) => `Use Claude or ChatGPT with ${name}`,
    aiText: (name: string) => `PostDelegate runs an MCP server, so an assistant you already use can look at your ${name} channel, read its rules and create a draft for you to review. AI is bring-your-own, and PostDelegate never charges for it. Setup guides: <a href="/docs/mcp/claude">Claude</a>, <a href="/docs/mcp/chatgpt">ChatGPT</a>, and <a href="/guides/social-media-mcp-server">what a social media MCP server is</a>.`,
    fromAgents: (name: string) => `Step-by-step guides for ${name}:`,
    reviewTitle: 'Review the whole post',
    reviewText: 'Check the destination, wording, media and time before scheduling. Look at the result in your workspace after publication; a queued item is not a published-post confirmation.',
    faqTitle: 'Frequently asked questions',
    guidesTitle: 'Guides',
    moreTitle: (others: number) => `Schedule on ${others} more networks from the same calendar`,
    crumb: 'Platforms',
    // FAQ answers are plain text; [label](/path) becomes a link
    freeQ: (name: string) => `Can I schedule ${name} posts for free?`,
    freeA: (name: string, days: number, price: number) => `Every PostDelegate plan starts with a ${days}-day free trial, and no credit card is needed. During the trial you can connect ${name} and schedule posts like any other channel. To keep scheduling after the trial, choose a paid plan, from $${price} a month.`,
    aiQ: (name: string) => `Can Claude or ChatGPT post to ${name}?`,
    aiA: (name: string) => `Yes, through MCP. Add PostDelegate to Claude or ChatGPT as a custom connector, and the assistant can list your channels, read the rules for ${name} and create a draft or scheduled post for you. Ask for a draft first and check it in the calendar before anything is scheduled. AI is bring-your-own, and PostDelegate never charges for it. See the [Claude setup](/docs/mcp/claude) and the [ChatGPT setup](/docs/mcp/chatgpt).`,
  },
  // Per live network, keyed by scheduler slug. English pages read schedulers.ts directly.
  schedulers: Object.fromEntries(LIVE_SCHEDULERS.map((s) => [s.slug, { action: s.action ?? '', description: s.description ?? '', h1: s.h1, intro: s.intro, plan: s.plan, limits: s.limits }])) as Record<string, SchedulerStrings>,
};

export type Dict = typeof en;
export default en;

// Pages for networks that are not live yet are English only (src/i18n TRANSLATED_SCHEDULERS),
// so their strings are not part of Dict.
export const SCHEDULER_SOON = {
  title: (name: string) => `${name} Scheduler (waiting on approval) | PostDelegate`,
  description: (name: string, pending: string, open: number, days: number) => `${name} scheduling on PostDelegate opens once ${pending}. Until then, try the ${open} networks open today: ${days}-day free trial, no card.`,
  pendingDefault: 'the connection is ready',
  eyebrow: (name: string) => `${name} · waiting on approval`,
  head: (name: string) => `${name}: waiting on approval`,
  headSub: (open: number) => `Meanwhile, ${open} networks connect today.`,
  note: (name: string, pending: string) => `<strong>Not live yet.</strong> ${name} cannot be connected on PostDelegate yet. It opens once ${pending}. See the <a href="/docs/channels">networks you can connect today</a>, or <a href="/support">contact support</a> to tell us you need it.`,
  publishTitle: 'What is planned',
  readGuide: (docs: string) => `See <a href="${docs}">Waiting on approval</a> in our documentation for the networks that are not open yet.`,
  agents: 'To schedule from an AI assistant, see <a href="/agents">agent connections</a>.',
  moreTitle: (open: number) => `Schedule on these ${open} networks today`,
  faq: (name: string, pending: string, open: number, days: number) => [
    { q: `Can I schedule ${name} posts with PostDelegate today?`, a: `Not yet. ${name} cannot be connected on PostDelegate today. It opens once ${pending}, and a network that is not marked available in the [platform directory](/platforms) does not work.` },
    { q: `When will ${name} be available?`, a: 'We do not give dates, because platform review timelines are outside our control. When a connection opens it will appear under Add Channel in the app and get its own guide in the documentation. [Contact support](/support) to tell us you need it.' },
    { q: 'What can I do on PostDelegate while I wait?', a: `Start the ${days}-day free trial, with no credit card, and connect any of the ${open} networks open today, such as YouTube, Facebook Pages, Bluesky and TikTok. The calendar, composer and media library work the same way for every channel.` },
    { q: `Can Claude or ChatGPT post to ${name}?`, a: `Not yet. An assistant connected over MCP can only work with channels that are connected in PostDelegate, so it cannot publish to ${name} until that connection exists. You can still use Claude or ChatGPT to draft the text, then bring it into PostDelegate. See the [MCP guide](/docs/mcp).` },
  ],
};
