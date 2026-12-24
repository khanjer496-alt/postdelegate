---
layout: ../../layouts/DocsLayout.astro
title: MCP overview
description: Connect your own AI assistant to PostDelegate over MCP so it can look at your channels, draft posts and schedule them with your approval.
---

MCP, the Model Context Protocol, is a standard way for an AI assistant to use tools in another service. PostDelegate runs an MCP server. Once your assistant is connected it can list your channels, read the rules of each network, upload media, create drafts and scheduled posts, and look at what is already on your calendar.

<div class="callout">

**Bring your own assistant.** PostDelegate does not provide an AI of its own: AI inside the app runs on your workspace's own OpenAI API key, added by an admin in **Settings → AI**. MCP is how you use the assistant you already have, such as Claude, ChatGPT or an editor like Cursor, with your calendar. Any usage costs on the assistant's side are between you and its provider.

</div>

## Connect any AI

Use the assistant or bot you already have. Add the server address and authorize a PostDelegate workspace. Bots that run without a browser can connect with a [scoped agent key](#scoped-agent-credentials).

The address is the same for every assistant:

```text
https://app.postdelegate.com/api/mcp
```

Workspace admins can find the client picker under [Settings → Agents / Dev](https://app.postdelegate.com/settings?tab=agents). The bot guides use custom connections. Availability depends on your assistant account and team permissions.

### Which subscriptions work

| Assistant | Plans that can add PostDelegate | Fastest way in |
| --- | --- | --- |
| Claude (web and desktop) | Free, Pro, Max, Team, Enterprise | [Claude's directory](https://claude.ai/directory/postdelegate) |
| ChatGPT (web) | Business, Enterprise and Edu with full access; Pro read-only | Custom MCP server |
| Claude Code | Claude Pro, Max, Team, Enterprise | One command |
| Codex | Your ChatGPT plan | [Desktop setup](/docs/mcp/clients#codex) |
| Grok | A Grok account with custom connectors | [Custom connector](/docs/mcp/clients#grok) |
| Grok Bot | A Grok Bot account with custom connectors | [Remote HTTPS connector](/grok-bot) |
| Meta Muse | A Muse account with custom connectors | [Copy the setup prompt](/muse) |
| OpenBot | Permission to add MCP servers | [Marketplace Apps](/openbot) |
| Hermes | Any configured model provider | [Terminal setup](/docs/mcp/clients#hermes) |
| Other assistant or bot | Remote MCP support | [MCP server URL or scoped key](/docs/mcp/clients#any-other-client) |
| GitHub Copilot in VS Code | Every Copilot plan, Free included | One-click install |
| Cursor | Your Cursor plan | One-click install |
| Gemini CLI | Google account sign-in (see the note below) | Config file |
| Windsurf | Your Windsurf plan | Config file |
| Goose | Free and open source, with any model provider | One-click install |

Plans are set by each AI company and change often. The notes below link to their own pages.

### Claude

1. Open [PostDelegate in Claude's directory](https://claude.ai/directory/postdelegate), or in Claude go to **Customize > Connectors**, click **+** and find PostDelegate.
2. Choose **Connect**, sign in to PostDelegate and approve access.

To give Claude the posting rules as well, add the [PostDelegate plugin](/docs/mcp/claude#add-the-plugin). It includes the connector.

To add it by address instead, choose **Add custom connector** and paste `https://app.postdelegate.com/api/mcp`. That connection has more tools, including Studio video rendering and the upload widget. On the Free plan you can add one custom connector. On Team and Enterprise an owner adds the connector first under **Organization settings > Connectors**, and members then choose **Connect**. More detail: [Connect Claude](/docs/mcp/claude).

### ChatGPT

1. In ChatGPT on the web open **Plugins**, choose **+** and add a custom MCP server. On older versions this is **Settings > Apps & Connectors** with **Developer mode** on.
2. Name it PostDelegate, paste `https://app.postdelegate.com/api/mcp`, choose **OAuth**, accept the warning and choose **Create**.
3. Sign in to PostDelegate and approve access.

OpenAI gives full MCP access, including actions that schedule posts, on Business, Enterprise and Edu, where an admin or owner adds it. Pro can connect with read and fetch access only. OpenAI does not list Plus or Free. See [OpenAI's guide](https://help.openai.com/en/articles/12584461). More detail: [Connect ChatGPT](/docs/mcp/chatgpt).

### Claude Code

```bash
claude mcp add --transport http postdelegate https://app.postdelegate.com/api/mcp
```

Then type `/mcp` in Claude Code, choose `postdelegate` and **Authenticate**. See [Claude Code's MCP docs](https://code.claude.com/docs/en/mcp).

### Codex

Add to `~/.codex/config.toml`, then run `codex mcp login postdelegate`:

```toml
[mcp_servers.postdelegate]
url = "https://app.postdelegate.com/api/mcp"
```

### GitHub Copilot in VS Code

[Install in VS Code](vscode:mcp/install?%7B%22name%22%3A%22postdelegate%22%2C%22type%22%3A%22http%22%2C%22url%22%3A%22https%3A%2F%2Fapp.postdelegate.com%2Fapi%2Fmcp%22%7D) or [VS Code Insiders](vscode-insiders:mcp/install?%7B%22name%22%3A%22postdelegate%22%2C%22type%22%3A%22http%22%2C%22url%22%3A%22https%3A%2F%2Fapp.postdelegate.com%2Fapi%2Fmcp%22%7D), then start the server and sign in when VS Code asks. Every Copilot plan can use MCP servers. On Copilot Business and Enterprise an admin first turns on the **MCP servers in Copilot** policy. See [GitHub's guide](https://docs.github.com/en/copilot/how-tos/provide-context/use-mcp/extend-copilot-chat-with-mcp). The [clients page](/docs/mcp/clients#vs-code-and-github-copilot) has the `.vscode/mcp.json` version.

### Cursor

[Add PostDelegate to Cursor](cursor://anysphere.cursor-deeplink/mcp/install?name=postdelegate&config=eyJ1cmwiOiJodHRwczovL2FwcC5wb3N0ZGVsZWdhdGUuY29tL21jcC1vYXV0aC1keW5hbWljIn0%3D), confirm the install, then sign in when Cursor asks. The [clients page](/docs/mcp/clients#cursor) has the `.cursor/mcp.json` version. See [Cursor's install links](https://cursor.com/docs/context/mcp/install-links).

### Gemini CLI

Add to `~/.gemini/settings.json`, then start Gemini CLI and run `/mcp auth postdelegate`:

```json
{
  "mcpServers": {
    "postdelegate": {
      "httpUrl": "https://app.postdelegate.com/api/mcp"
    }
  }
}
```

Google's [sign-in page](https://geminicli.com/docs/get-started/authentication/) says unpaid and Google One accounts moved from Gemini CLI to Antigravity CLI in June 2026. See [Gemini CLI's MCP docs](https://geminicli.com/docs/tools/mcp-server/).

### Windsurf

Add to Windsurf's `mcp_config.json` (Settings > Tools > Windsurf Settings > Add Server):

```json
{
  "mcpServers": {
    "postdelegate": {
      "serverUrl": "https://app.postdelegate.com/api/mcp"
    }
  }
}
```

On Teams and Enterprise an admin may need to allow MCP. See [Windsurf's MCP docs](https://docs.devin.ai/windsurf/plugins/cascade/mcp).

### Goose

[Add PostDelegate to Goose](goose://extension?url=https%3A%2F%2Fapp.postdelegate.com%2Fapi%2Fmcp&type=streamable_http&id=postdelegate&name=PostDelegate&description=Create%20and%20schedule%20social%20media%20posts), then sign in when Goose asks. Or run `goose configure`, choose **Add Extension** and **Remote Extension (Streamable HTTP)**, and paste the address. See [Goose's extension docs](https://goose-docs.ai/docs/getting-started/using-extensions).

### Other assistants

Amp, Warp, OpenClaw, Hermes and NanoClaw are on the [clients page](/docs/mcp/clients). Use the same server address for Streamable HTTP. For OAuth, the client needs a compatible sign-in callback. If sign-in fails, check the [client instructions](/docs/mcp/clients) or use a scoped key where the assistant supports HTTP headers.

## Pick your assistant

<div class="card-grid">
<a href="/docs/mcp/claude"><strong>Claude</strong><span>Add it from Claude's directory.</span></a>
<a href="/docs/mcp/chatgpt"><strong>ChatGPT</strong><span>Add a custom connector in ChatGPT.</span></a>
<a href="/grok-bot"><strong>Grok Bot</strong><span>Set up a remote HTTPS connector.</span></a>
<a href="/muse"><strong>Meta Muse</strong><span>Copy a custom connector prompt.</span></a>
<a href="/openbot"><strong>OpenBot</strong><span>Add a server in Marketplace.</span></a>
<a href="/docs/mcp/clients"><strong>Claude Code, Cursor and others</strong><span>JSON, TOML and command-line setup.</span></a>
<a href="/docs/mcp/tools"><strong>Tools reference</strong><span>What the server lets an assistant do.</span></a>
</div>

## Teach your assistant the workflow

PostDelegate hosts ready-made instruction files: a [Claude skill](/agents/postdelegate/SKILL.md), an [AGENTS.md](/agents/AGENTS.md) for coding agents, [ChatGPT instructions](/agents/chatgpt-instructions.md) and a [Cursor rule](/agents/postdelegate.mdc). Each one teaches an assistant the channel, rules, media and draft workflow and the safety rules. See [Agent files](/docs/mcp/agent-files) for how to install each one.

## Server addresses

The MCP server lives under the API origin, `https://app.postdelegate.com/api`. It uses the streamable HTTP transport.

| Address | Sign-in | Use it for |
| --- | --- | --- |
| `https://app.postdelegate.com/api/mcp` | Sign in with PostDelegate (OAuth), or an API key as `Authorization: Bearer YOUR_API_KEY` (the bare key works too) | **Recommended.** Every assistant in [Connect any AI](#connect-any-ai), plus clients and scripts that set a header. |
| `https://app.postdelegate.com/mcp-oauth-dynamic` | Sign in with PostDelegate (OAuth) | The older sign-in address. It keeps working for connections set up with it. |

Keep secrets out of URLs and chat. Use the sign-in flow or set a scoped key in your client’s HTTP headers.

MCP directories and clients that discover servers on their own read the server card at `https://app.postdelegate.com/.well-known/mcp/server-card.json` (also served as `/.well-known/mcp.json`) and the OAuth metadata at `https://app.postdelegate.com/.well-known/oauth-protected-resource/api/mcp`.

Other addresses exist for directory listings of specific assistants (`/mcp-oauth-claude`, which leaves out AI image and video tools, Studio rendering and the upload widget; `/mcp-oauth-chatgpt`; `/mcp-oauth`) and a legacy server-sent-events address (`/sse/YOUR_API_KEY`). A directory fills in its own address, so you should not need them.

## Three ways to sign in

For an assistant that should only draft, or only see some channels, use a [scoped agent credential](#scoped-agent-credentials). It is the safer choice for anything that runs on its own.

### Sign in with PostDelegate (OAuth)

You add the server address to your assistant. The assistant opens a PostDelegate page in your browser, you sign in and approve, and the assistant gets its own token for your workspace. You never copy an API key.

- The client registers itself using dynamic client registration and PKCE (S256). The scopes are `mcp:read` and `mcp:write`.
- Web assistants may register callback addresses on claude.ai, claude.com, chatgpt.com or openai.com (and their subdomains). Other hosted clients need an approved callback URL. Self-hosted instances can add exact callback URLs through `MCP_EXTRA_REDIRECT_URIS`. Local tools can register `http://localhost`, `http://127.0.0.1` or `http://[::1]` callbacks, or a private-use scheme such as `cursor://`, as native apps do.
- Approvals appear under **Settings > Apps > Approved Apps**. Choose **Revoke** to cut an assistant off. These tokens do not expire on their own, so revoking is how you end access.

### API key

Use the workspace [API key](/docs/api#authentication) from **Settings > Agents / Dev**. This key grants broad access. It can schedule, publish and delete on every channel, and it does not expire. Prefer a [scoped agent credential](#scoped-agent-credentials), or OAuth where the client supports it. At `/mcp` send it as `Authorization: Bearer YOUR_API_KEY`. The bare key, the way the REST API takes it, works at `/mcp` too.

Rotating the key invalidates it everywhere.

### Scoped agent credentials

A scoped agent credential is a separate MCP key for one assistant, with only the access you give it. Workspace admins create them in **Settings > Global Settings > Agent access**:

1. Enter a **Name** (up to 80 characters), for example the assistant or the job it does.
2. Choose a **Role**: **Analyst**, **Draft-only** (the default) or **Publisher**. See the table below.
3. Choose an **Expiry**: **30 days** (the default), a date you choose, or **No expiry**.
4. Keep **All channels**, or untick it and tick the channels the assistant may use. With no channel ticked it can use none.
5. Choose **Create agent key** and copy the key straight away. It starts with `mca_` and is shown once. PostDelegate keeps only a hash of it, so it cannot be shown again.

Send the key as `Authorization: Bearer mca_...` to `https://app.postdelegate.com/api/mcp`. It only works as a header: not inside the address (`/api/mcp/KEY` or `/sse/KEY`), and not as a [REST API](/docs/api) key.

| Role | What the assistant can do |
| --- | --- |
| **Analyst** | Read only: list channels and their rules, list posts, read stored analytics and the best time to post, check a post with `postPreflightTool`, and plan drafts from results with `resultsToReviewedDraftsTool`. |
| **Draft-only** | Everything Analyst can do, plus create drafts, edit drafts and their settings, and submit drafts for review. Every post it creates must be a draft, and it can only edit posts that are still drafts. |
| **Publisher** | Everything Draft-only can do, plus schedule and publish posts, delete, unschedule and recover posts, add media from a public URL, and run a channel's helper lookups. |

Whatever an agent credential creates or changes is held to the workspace rules in **Settings > Approvals**: the channels agents may post to, the daily limit on agent posts, and whether agent posts need approval. No credential can approve a post, so a Publisher whose posts need approval sends them for review. The media library, the upload widget, Studio and customer groups are not available to agent credentials; a Publisher adds media from a public URL instead.

A channel restriction applies to reads as well as writes: channel and post lists only show the permitted channels, and workspace-wide totals, which cannot be split by channel, are refused. Live network analytics (`channelAnalyticsTool`) return UNKNOWN for every agent credential, because that path can refresh a channel's login; the stored history tools still work. Posts an agent credential creates are labelled **MCP agent**.

The list under the form shows each credential's name, role, expiry and channels. Choose **Revoke** to cut one off. Once it is revoked or expired, its next call is refused, including tools reached through `ask_postdelegate`. Posts it already scheduled stay scheduled, and posts waiting for review keep waiting: revoking does not unschedule or approve anything. Existing workspace API keys and OAuth connections keep working as before.

## Staying in control

An assistant connected over MCP can do what the tools allow, which includes scheduling, publishing and deleting posts on your connected channels.

- Give an assistant that runs on its own a [scoped agent credential](#scoped-agent-credentials) with the Draft-only role, so it cannot schedule or publish.
- Ask for a **draft** first and check it in the calendar before anything is scheduled.
- Keep your assistant's tool approval prompts on, so you confirm each action that changes something.
- Each post an assistant creates returns a preview link, `https://app.postdelegate.com/p/POST_ID?share=true`, for you to inspect.
- Posts created this way are labelled with how they were created, so you can tell them apart on the calendar.
- Never paste an API key into a chat. Use OAuth, or put the key in the client's configuration.

## Plans

The API key and MCP setup live in **Settings > Agents / Dev** for workspace admins on API-enabled plans. See [Plans and billing](/docs/billing).

## Troubleshooting

- **`401` or "Invalid API Key or OAuth token".** The key was rotated, mistyped, or sent in the wrong form. `/mcp` takes the key with or without `Bearer `, the REST API only without it.
- **The browser sign-in window never opens.** Your client may not support OAuth for remote servers. Use the API key address instead.
- **"redirect_uri host is not a verified domain".** A web client is trying to register a callback outside the allowed list. Use a local client or the API key address.
- **A tool is missing.** The server lists only the tools your connection address offers. See [MCP tools](/docs/mcp/tools).

## Weekly drafts from your results

For an evidence-based weekly draft plan, ask the assistant to use `resultsToReviewedDraftsTool`: inspect a bounded recent period, cite real posts and dated metrics, qualify sparse/missing history, propose channel-specific experiments, check with `postPreflightTool`, then create reviewed drafts and return draft IDs plus IN_REVIEW receipts. Media generation is optional. Reviewed or queued does not mean publicly published.

Self-hosted operators must complete the publishing-worker upgrade before enabling new assistant saves with `MCP_V114_ADMISSION_ENABLED=true`. Replace older generic sweep workers first, retain compatible workers for accepted jobs, and follow the migration/rollback runbook. Hosted customers do not need to set this flag.
