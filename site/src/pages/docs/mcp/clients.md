---
layout: ../../../layouts/DocsLayout.astro
title: Claude Code, Cursor and other MCP clients
description: Copy-paste MCP configuration for Claude Code, Cursor, Claude Desktop, VS Code, Codex, Windsurf and other clients, using sign-in with PostDelegate or an API key.
---

These examples show how to connect each MCP client to PostDelegate. In the app, open **Settings > Agents / Dev** for setup instructions. The configuration formats belong to each client and may change, so if a client rejects a snippet, check its own MCP documentation and use the address and header from this page.

Prefer **sign in with PostDelegate** where the client supports OAuth. The client opens your browser and you approve it once. Use an API key for clients that cannot do that. Replace `YOUR_API_KEY` with the key from Settings > Agents / Dev and keep it out of anything you commit.

## Claude Code

Sign in with PostDelegate:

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

The simplest route is the one in [Connect Claude](/docs/mcp/claude): **Settings**, then **Connectors**, then **Add custom connector**, with `https://app.postdelegate.com/api/mcp` as the server URL.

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

## Warp, Hermes, OpenClaw and NanoClaw

Settings > Agents / Dev in the app has ready-made configuration for Warp, Hermes, OpenClaw and NanoClaw, with your own address and, if you pick the API key option, your key.

## Any other client

If your client supports remote MCP servers over streamable HTTP, give it one of these:

| Sign-in | Address | Header |
| --- | --- | --- |
| OAuth | `https://app.postdelegate.com/api/mcp` | None. The client handles sign-in. |
| API key | `https://app.postdelegate.com/api/mcp` | `Authorization: Bearer YOUR_API_KEY` |
| API key in the address | `https://app.postdelegate.com/api/mcp/YOUR_API_KEY` | None |

If a client only speaks the older server-sent-events transport, use `https://app.postdelegate.com/api/sse/YOUR_API_KEY`. Treat that address as a secret, because it contains your key.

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
