---
layout: ../../../layouts/DocsLayout.astro
title: Bots, Claude Code, Cursor and other MCP clients
description: Add Grok Bot, Meta Muse, OpenBot, Claude Code, Cursor and other MCP clients to PostDelegate. Test your connection before asking for a post.
---

These examples show how to connect each MCP client to PostDelegate. Workspace admins can also open [Settings → Agents / Dev](https://app.postdelegate.com/settings?tab=agents) for setup instructions. The configuration formats belong to each client and may change, so if a client rejects a snippet, check its own MCP documentation and use the address and header from this page.

Use **sign in with PostDelegate** when the client supports OAuth. For bots and clients that use headers, create a [scoped agent key](/docs/mcp#scoped-agent-credentials) in your workspace. The examples using `YOUR_API_KEY` show the workspace key from **Settings > Agents / Dev**. Store keys outside your project files.

## Grok

Open [Grok Connectors](https://grok.com/connectors), choose **New Connector**, then **Custom**. Use `https://app.postdelegate.com/api/mcp` and complete the PostDelegate sign-in. On Business and Enterprise, connector availability can depend on your team admin. [Grok documentation](https://docs.grok.com/grok/connectors#custom-mcp-connectors)

## Grok Bot

If you already added PostDelegate, open **Connect apps → Your plugins → PostDelegate → Connect**. You only need to add it once.

For a new connection, open **Connect apps → Add a custom connector** in the desktop app. Choose **Remote HTTPS**, name it PostDelegate, enter `https://app.postdelegate.com/api/mcp` and choose **Add plugin**.

On macOS, Grok Bot 1.11.1 can show **Cursor** on the consent screen. Only approve a request you started in Grok Bot. Check that the page is on `app.postdelegate.com`, the return host on screen is `www.cursor.com` and the workspace and permissions match. Cancel if anything differs. The browser address contains the full `redirect_uri`. In our Mac test it was `https://www.cursor.com/agents/mcp/oauth/callback`, one of [Cursor’s published callbacks](https://cursor.com/oauth/mcp-client.json).

If you use a [scoped agent key](/docs/mcp#scoped-agent-credentials) instead, set the **Authorization** header to `Bearer YOUR_AGENT_KEY` under **HTTP headers**. Skip sign-in when using a key. Your team may restrict custom servers.

To disconnect, open **Settings → Apps → Approved Apps** in PostDelegate and revoke the matching connection. It may appear as **Cursor**. Removing the plugin in Grok Bot alone can leave its authorization active.

[Copy the server URL and test prompt](/grok-bot) · [Grok Bot documentation](https://docs.grok.com/grok-bot/computer-and-apps)

## Grok Build

In your terminal, run:

```bash
grok mcp add --transport http postdelegate https://app.postdelegate.com/api/mcp
```

In Grok Build, open `/mcps`, select `postdelegate`, and press `i` to sign in. [Grok Build documentation](https://docs.grok.com/build/features/mcp-servers)

## Muse

If your Meta Muse account allows custom connectors, [copy the setup prompt](/muse) or send this in Muse.

> Add PostDelegate as a custom connector using https://app.postdelegate.com/api/mcp over HTTP with OAuth. Send me the sign-in link. After I approve, list my connected channels only. Do not create or publish anything.

Sign in on `app.postdelegate.com` and check the workspace and requested access before approving. Compare the result with **Channels** in PostDelegate. Keep keys and passwords out of chat. Meta does not review custom connectors. [How Muse works with connectors](https://www.meta.com/en-gb/help/superintelligence/1687253048996149/)

## OpenBot

In [OpenBot](https://openbot.run/), open **Marketplace > Apps > Add custom**. Name the server PostDelegate, enter `https://app.postdelegate.com/api/mcp`, save, and choose **Sign in**. You need permission to add MCP servers. Apps can be shared across agents on that server.

Choose **Test connection**, then ask your agent to list your PostDelegate channels. [Copy the server URL and test prompt](/openbot) · [OpenBot setup updates](https://openbot.run/changelog)

## Claude Code

### Install the PostDelegate plugin

The PostDelegate plugin adds the MCP connection and a skill for drafting and reviewing posts. It is in [Claude's plugin directory](https://claude.ai/customize/plugins/id/9a52bb5c-e95e-48bd-bab2-3e249657e9c9%40anthropic-plugin-directory?via=directory). Run this command in your terminal.

```bash
claude plugin install postdelegate@anthropic-plugin-directory
```

Open Claude Code, run `/mcp`, and select the PostDelegate server to sign in. If you already added the plugin in Claude with the same account, Claude Code loads it without this command.

If the command does not find the plugin, install it from [its GitHub repository](https://github.com/khanjer496-alt/postdelegate-plugin).

```bash
claude plugin marketplace add khanjer496-alt/postdelegate-plugin
claude plugin install postdelegate@postdelegate
```

### Add the MCP server directly

Run this command to add PostDelegate as a standalone MCP server.

```bash
claude mcp add postdelegate --transport http "https://app.postdelegate.com/api/mcp"
```

Then run `/mcp` inside Claude Code and authenticate the `postdelegate` server. With an API key instead:

```bash
claude mcp add --transport http postdelegate https://app.postdelegate.com/api/mcp --header "Authorization: Bearer YOUR_API_KEY"
```

## Cursor

If Cursor is installed, [add PostDelegate to Cursor](cursor://anysphere.cursor-deeplink/mcp/install?name=postdelegate&config=eyJ1cmwiOiJodHRwczovL2FwcC5wb3N0ZGVsZWdhdGUuY29tL21jcC1vYXV0aC1keW5hbWljIn0%3D) in one step: the link opens Cursor's install prompt for `https://app.postdelegate.com/mcp-oauth-dynamic`, and Cursor asks you to sign in with PostDelegate. Or add it to `.cursor/mcp.json` in your project yourself.

```json
{
  "mcpServers": {
    "postdelegate": {
      "url": "https://app.postdelegate.com/mcp-oauth-dynamic"
    }
  }
}
```

With an API key:

```json
{
  "mcpServers": {
    "postdelegate": {
      "url": "https://app.postdelegate.com/api/mcp",
      "headers": { "Authorization": "Bearer YOUR_API_KEY" }
    }
  }
}
```

## Claude Desktop

The simplest route is [PostDelegate in Claude's directory](https://claude.ai/directory/postdelegate). To add it by address instead, open **Customize**, then **Connectors**, click **+**, choose **Add custom connector** and use `https://app.postdelegate.com/api/mcp` as the server URL. [Connect Claude](/docs/mcp/claude) has both sets of steps.

If you prefer `claude_desktop_config.json`, bridge the remote server with the open-source `mcp-remote` package. It needs Node.js, opens your browser to sign in with PostDelegate, and listens on a `localhost` callback.

```json
{
  "mcpServers": {
    "postdelegate": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "https://app.postdelegate.com/api/mcp"]
    }
  }
}
```

Restart Claude Desktop after saving the file.

## VS Code and GitHub Copilot

[Install in VS Code](vscode:mcp/install?%7B%22name%22%3A%22postdelegate%22%2C%22type%22%3A%22http%22%2C%22url%22%3A%22https%3A%2F%2Fapp.postdelegate.com%2Fapi%2Fmcp%22%7D) or [VS Code Insiders](vscode-insiders:mcp/install?%7B%22name%22%3A%22postdelegate%22%2C%22type%22%3A%22http%22%2C%22url%22%3A%22https%3A%2F%2Fapp.postdelegate.com%2Fapi%2Fmcp%22%7D) in one step, or add to `.vscode/mcp.json`.

```json
{
  "servers": {
    "postdelegate": {
      "type": "http",
      "url": "https://app.postdelegate.com/api/mcp"
    }
  }
}
```

With an API key, use `"url": "https://app.postdelegate.com/api/mcp"` and add `"headers": { "Authorization": "Bearer YOUR_API_KEY" }`.

## Codex

Open Codex in the ChatGPT desktop app and sign in with your ChatGPT account. PostDelegate asks you to authorize your workspace separately. Connecting this way requires no OpenAI API key.

1. In Codex, open **Settings**, select **MCP servers**, then **Add server**.
2. Name it **PostDelegate**, choose **Streamable HTTP**, and paste `https://app.postdelegate.com/api/mcp`. Save and select **Restart**.
3. In **MCP servers**, choose **Authenticate** for PostDelegate. Sign in to PostDelegate, select your workspace and approve access.
4. Open a new Codex chat and ask it to list your connected PostDelegate channels.

For terminal setup, add PostDelegate with the Codex CLI.

```bash
codex mcp add postdelegate --url https://app.postdelegate.com/api/mcp
```

If the browser does not open for sign-in, run `codex mcp login postdelegate`. You can also add the server to `~/.codex/config.toml` and run the same login command.

```toml
[mcp_servers.postdelegate]
url = "https://app.postdelegate.com/api/mcp"
```

Advanced users can supply a PostDelegate API key in the same configuration.

```toml
[mcp_servers.postdelegate]
url = "https://app.postdelegate.com/api/mcp"
http_headers = { "Authorization" = "Bearer YOUR_API_KEY" }
```

## Windsurf

Add to `~/.codeium/windsurf/mcp_config.json`:

```json
{
  "mcpServers": {
    "postdelegate": {
      "serverUrl": "https://app.postdelegate.com/api/mcp"
    }
  }
}
```

## Gemini CLI

Add to `~/.gemini/settings.json`. Gemini CLI reads `httpUrl` as a streamable HTTP server; `url` would mean the older server-sent-events transport.

```json
{
  "mcpServers": {
    "postdelegate": {
      "httpUrl": "https://app.postdelegate.com/api/mcp"
    }
  }
}
```

Then start Gemini CLI and run `/mcp auth postdelegate` to sign in with PostDelegate.

## Amp

```bash
amp mcp add postdelegate https://app.postdelegate.com/api/mcp
```

## Hermes

Run the following commands to add PostDelegate and sign in:

```bash
hermes mcp add postdelegate --url https://app.postdelegate.com/api/mcp --auth oauth
hermes mcp login postdelegate
```

[Hermes MCP documentation](https://hermes-agent.nousresearch.com/docs/user-guide/features/mcp)

## Warp, OpenClaw and NanoClaw

Open **Settings > Agents / Dev** in PostDelegate for the connection details for these clients.

## Any other client

If your app supports custom MCP, add `https://app.postdelegate.com/api/mcp` as **Streamable HTTP**. Use PostDelegate sign-in when available. For a headless bot, a workspace admin can create a [scoped agent key](/docs/mcp#scoped-agent-credentials) and select the role, channels, and expiry. Store the key in the bot's secret settings and attach it as an HTTP header.

```http
Authorization: Bearer YOUR_AGENT_KEY
```

In a bot you build with the [xAI API](https://docs.grok.com/developers/tools/remote-mcp), set the MCP tool's `server_url` to the PostDelegate URL and attach the header using the bot's server-side configuration. For apps that only support REST, use the [PostDelegate REST API](/docs/api).

Try asking the assistant to list your connected PostDelegate channels. A scoped key returns the channels it has permission to access.

### Check it from a terminal

You can confirm that a key works with a single request. A reply that is not `401` means the key was accepted.

```bash
curl -i https://app.postdelegate.com/api/mcp \
  -H "Authorization: Bearer YOUR_API_KEY" \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

Real clients send an `initialize` request first, so a bare `tools/list` may still return a protocol error. That is fine for this check. A `401` is what to worry about.

For what the tools do, see [MCP tools](/docs/mcp/tools).

### Legacy key-in-URL connections

`/api/mcp/YOUR_API_KEY` and the legacy SSE key-in-URL endpoints are deprecated but remain supported for existing clients. Move to `/api/mcp` with `Authorization: Bearer YOUR_API_KEY`, or use OAuth. URLs can appear in logs and browser history. Rotate any key that was shared in a URL. No removal date is scheduled; existing clients will receive advance notice.
