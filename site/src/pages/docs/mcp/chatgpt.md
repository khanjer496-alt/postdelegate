---
layout: ../../../layouts/DocsLayout.astro
title: Connect ChatGPT
description: Add PostDelegate to ChatGPT as a custom connector so ChatGPT can draft and schedule posts on your calendar. Setup steps, how to use it and good habits to keep.
---

ChatGPT connects to PostDelegate through a **custom connector**, which you add as a custom MCP server. You sign in with your PostDelegate account, so there is no API key to copy.

Custom MCP servers are for ChatGPT **Business, Enterprise and Edu** workspaces, on ChatGPT web. They do not work in the ChatGPT mobile apps. On Business, an admin or owner adds the server. On Enterprise and Edu, an admin can also let chosen members add one. This comes from OpenAI's [help article](https://help.openai.com/en/articles/12584461), checked in December 2026.

PostDelegate is not an official ChatGPT app listing. The menus below belong to OpenAI and their names change. If yours look different, follow the help article.

## Add the connector

1. In ChatGPT on the web open **Plugins**, choose **+**, then **Add custom MCP server**.
2. Enter a name such as `PostDelegate` and paste this address under **Connection**:

```text
https://app.postdelegate.com/api/mcp
```

3. Choose OAuth for authentication. ChatGPT registers itself with PostDelegate automatically.
4. Accept the risk warning and choose **Create as a plugin**. A PostDelegate page opens. Sign in if asked and click **Authorize**.

This is the address and menu path the app shows for ChatGPT under **Settings > Agents / Dev**.

## Use it

Install the new plugin, start a new chat, type **@** and select PostDelegate. Begin with something harmless:

> Which channels do I have in PostDelegate?

Then ask for a draft and ask to see the preview link before scheduling:

> Draft a post about our product update for my Bluesky channel. Do not schedule it yet.

## Good habits

- Ask for drafts first and check them in the calendar.
- Approve tool calls one at a time when ChatGPT asks, especially for anything that schedules or deletes.
- Revoke access at any time from **Settings > Apps > Approved Apps** in PostDelegate.

If something does not work, see [MCP troubleshooting](/docs/mcp#troubleshooting).
