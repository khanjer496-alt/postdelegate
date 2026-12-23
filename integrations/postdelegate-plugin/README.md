# PostDelegate plugin

A plugin for Claude Code, Cursor and Grok Build that connects your assistant to [PostDelegate](https://postdelegate.com), a social media scheduler. It adds two things:

- **The hosted PostDelegate MCP server** (streamable HTTP). Your assistant can list your connected channels, read each network's rules, add media from a link, create, edit and schedule posts, send them to a teammate for review, and read your calendar and results.
- **The `postdelegate` skill**, which teaches the workflow: list channels, read the channel's rules, upload media, create a draft and wait for your OK before anything is scheduled or published.

Channels you can connect today: Instagram (Business and Creator accounts), Facebook Pages, LinkedIn (personal profiles), TikTok, YouTube, Threads, Bluesky, Mastodon, Google Business Profile, Telegram, Discord, Slack, Tumblr, Lemmy, Nostr, Twitch, Kick, Dribbble, DEV.to, Medium, WordPress, Hashnode, Listmonk, Moltbook and Whop. X and Reddit connect through your own developer app. LinkedIn company Pages and Pinterest are waiting for platform approval.

You need a PostDelegate account. Every plan starts with a 7-day trial and no credit card is needed.

## Sign-in and credentials

The plugin contains no keys or tokens. Cursor loads `mcp.json` and signs in through `https://app.postdelegate.com/mcp-oauth-dynamic`. Claude Code loads `.mcp.json` and uses `https://app.postdelegate.com/mcp-oauth-claude`. When your client opens the PostDelegate consent page, choose your workspace and review the access it requests. Manage or revoke connections in **Settings > Apps > Approved Apps**.

If your client cannot sign in with OAuth, use a workspace API key from **Settings > Agents / Dev** as `Authorization: Bearer YOUR_API_KEY`. Keep the key in your client's own configuration, never in this plugin or in a chat. See [Claude Code, Cursor and other clients](https://postdelegate.com/docs/mcp/clients).

## What it runs and sends

The plugin runs no hooks, scripts or local programs. It connects to `https://app.postdelegate.com` for MCP and OAuth, and sends the text, media links, dates and settings of the posts you ask for. PostDelegate publishes scheduled posts to the channels you connected. If you use the REST API instead of MCP, your assistant calls the same host with the API key you set up. The skill links to the documentation on `https://postdelegate.com`.

## Files

| File | For |
| --- | --- |
| `.claude-plugin/plugin.json` | Claude Code plugin manifest (also accepted by Grok Build) |
| `.claude-plugin/marketplace.json` | Lets this folder, as the root of a public repository, be added as a Claude Code marketplace |
| `.mcp.json` | MCP server for Claude Code and Grok Build |
| `.cursor-plugin/plugin.json` | Cursor plugin manifest |
| `mcp.json` | MCP server for Cursor |
| `skills/postdelegate/SKILL.md` | The PostDelegate skill |

## Install

Add the [PostDelegate marketplace](https://github.com/khanjer496-alt/postdelegate-plugin) and install the plugin from your terminal.

```bash
claude plugin marketplace add khanjer496-alt/postdelegate-plugin
claude plugin install postdelegate@postdelegate
```

Open Claude Code, run `/mcp`, and select the PostDelegate server to sign in and choose your workspace.

To try the plugin without installing, run `claude --plugin-dir ./integrations/postdelegate-plugin` from this repository's root.

**Cursor** uses the root [`mcp.json`](mcp.json) to sign in to `https://app.postdelegate.com/mcp-oauth-dynamic`. If you already installed the server, update its URL and reconnect it in Cursor.

You can also [add the server to Cursor directly](https://postdelegate.com/docs/mcp/clients#cursor).

Maintainers: release steps are in [CONTRIBUTING.md](CONTRIBUTING.md).

## Docs

- [MCP overview](https://postdelegate.com/docs/mcp)
- [MCP tools](https://postdelegate.com/docs/mcp/tools)
- [Approvals and client review](https://postdelegate.com/docs/approvals)
- [Support](https://postdelegate.com/support): support@postdelegate.com
