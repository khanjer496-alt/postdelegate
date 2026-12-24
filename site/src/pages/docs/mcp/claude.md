---
layout: ../../../layouts/DocsLayout.astro
title: Connect Claude
description: Add PostDelegate to Claude from its connectors directory, as a plugin or by address, so Claude can draft and schedule posts on your calendar. Steps and tips.
---

PostDelegate is in [Claude's connectors directory](https://claude.ai/directory/postdelegate). You can also add it as a [plugin](#add-the-plugin), which brings the posting rules with it, or by address as a **custom connector**. Every way uses your PostDelegate sign-in, so there is no API key to copy.

| | From the directory | By address |
| --- | --- | --- |
| Setup | Pick it and connect | Paste a server URL |
| Tools | The 24 on the [server card](/docs/mcp/tools): channels, posts, reviews, analytics, media and carousel drafts | Those 24, plus Studio video rendering and an upload widget |
| Claude plans | All plans | All plans. Free allows one custom connector |

On Team and Enterprise an owner adds the connector first under **Organization settings > Connectors**, and members then choose **Connect**. Anthropic's guides cover [directory connectors](https://support.claude.com/en/articles/11176164) and [custom connectors](https://support.claude.com/en/articles/11175166).

## Add it from the directory

1. Open [PostDelegate in Claude's directory](https://claude.ai/directory/postdelegate). You can also open **Customize**, then **Connectors** in Claude, click **+** and find **PostDelegate**.
2. Choose **Connect**. A PostDelegate page opens in your browser.
3. Sign in to PostDelegate if asked. The page shows the name of the app asking for access and where it will return you. Click **Authorize**.
4. Back in Claude the connector shows as connected.

## Add the plugin

The PostDelegate plugin holds the directory connector and a skill. The skill gives Claude the draft workflow, the rules of each network and the safety rules before it writes. Plugins work on every Claude plan. On Team and Enterprise an owner decides which plugins members can use.

1. Open [PostDelegate in Claude's plugin directory](https://claude.ai/customize/plugins/id/9a52bb5c-e95e-48bd-bab2-3e249657e9c9%40anthropic-plugin-directory?via=directory). You can also open **Customize**, then **Plugins** in Claude and find **PostDelegate**.
2. Choose **Add**.
3. Connect PostDelegate from the plugin's page, sign in and click **Authorize**.

A plugin you add to your Claude account also loads in Claude Code when you use the same account there, and it updates by itself. Anthropic's guide covers [plugins in Claude](https://claude.com/docs/plugins/overview).

## Add it by address

1. In Claude open **Customize**, then **Connectors** (**Settings**, then **Connectors** in older versions), click **+** and choose **Add custom connector**.
2. Enter a name such as `PostDelegate`.
3. Paste this address as the server URL:

```text
https://app.postdelegate.com/api/mcp
```

4. Choose **Add**, then **Connect**, and authorize PostDelegate as above.

The address is the same one the app shows for Claude under **Settings > Agents / Dev**. These menus are Claude's own and Anthropic may rename them.

## Use it

Start a conversation, make sure the PostDelegate connector is switched on for it, and ask Claude something small first:

> List my PostDelegate channels.

Then try a draft:

> Write a short post announcing our new feature and save it as a draft on my Bluesky channel for tomorrow at 9am. Show me the preview link.

Claude will look up your channels, read the rules for Bluesky, and create the draft. Open the preview link or the calendar to check it before you schedule anything.

The guides go further: [scheduling with Claude](/guides/schedule-social-media-posts-with-claude) step by step, and [Instagram posts with Claude](/guides/schedule-instagram-posts-with-claude) for photos, carousels and Reels.

## Tips

- Say **draft** when you want to review first. Say **schedule** only when you are ready.
- Claude shows a prompt before running a tool that changes something. Read it. Scheduling and deleting are the ones to watch.
- To upload a file from your computer, use the app or the [upload API](/docs/api/uploads). Claude can add media from a public link with the upload-from-URL tool. The upload widget only shows when you add PostDelegate by address, in apps that support interactive widgets.
- To disconnect, remove the connector in Claude. To cut off access from PostDelegate's side, revoke it in **Settings > Apps > Approved Apps**.

If something does not work, see [MCP troubleshooting](/docs/mcp#troubleshooting).
