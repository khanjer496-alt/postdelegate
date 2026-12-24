---
layout: ../../../layouts/DocsLayout.astro
title: TikTok
description: Connect a TikTok account to PostDelegate and schedule videos. Posts can go to the TikTok inbox, or publish privately until TikTok finishes its posting audit.
---

TikTok is available to connect today. You can schedule a video from the composer and either send it to your TikTok inbox to finish there, or publish it directly. Until TikTok finishes its Direct Post audit, direct posts can only be set to **Only me** and the TikTok account has to be private. To publish publicly, send the video to your TikTok inbox and post it from the app.

## What you need

- A TikTok account.
- A video for each TikTok post. Photo posts can also be sent; video posts need a video file.

## Connect

1. On the calendar page choose **Add Channel**, then **TikTok**.
2. Sign in with TikTok and approve the permissions. PostDelegate asks for basic profile information, and for permission to list, upload and publish videos.
3. The channel appears on your calendar.

PostDelegate never sees your TikTok password. To add a different TikTok account, sign out of TikTok in the same browser (or use a private window), then choose **Add Channel** and **TikTok** again.

TikTok Business is a separate connection and is not offered on PostDelegate today.

## How posts go out

Every TikTok post has a **Content posting method**:

| Method | What happens |
| --- | --- |
| **Post content directly to TikTok** | PostDelegate publishes the post to the connected account. Until TikTok finishes its Direct Post audit, you can only choose **Only me**, and the TikTok account has to be private. The composer will not schedule another choice. |
| **Upload content to TikTok without posting it** | The video is sent to the creator inbox in the TikTok app. You open TikTok, finish the caption and privacy there, and publish it yourself. Inbox items expire after 24 hours, and TikTok limits pending inbox posts to five in any 24-hour period. Privacy, comments, duet, stitch and branded-content settings are not applied in this mode; you set them in TikTok. |

Posts sent through the public API, the CLI, MCP or an AI assistant, bulk upload or CSV import always go to the creator's TikTok inbox to finish in the TikTok app. Posting directly, with your choice of who can see the post, happens only in the PostDelegate composer.

## Post settings

These settings apply when you post directly to TikTok. They are ignored on inbox uploads, because you finish those in the TikTok app.

| Setting | Notes |
| --- | --- |
| Who can see this post? | Required for a direct post. The options TikTok offers for your account, such as **Everyone**, **Friends** or **Only me**. Until the Direct Post audit is finished, choose **Only me**. The composer shows the other options but will not schedule them. |
| Title | Optional, for photo posts, up to 90 characters. The PostDelegate video composer accepts up to 2,000 characters for the caption, within TikTok’s 2,200-character limit. |
| Comments, duet and stitch | Optional toggles, on a direct post only. |
| Branded content and AI labels | Optional disclosures on a direct post. Branded content cannot be marked **Only me**. |

Your account also has a maximum video length, which PostDelegate reads from TikTok when you connect and when you publish.

## Find current TikTok trends

Use [TikTok One Trends](https://ads.tiktok.com/creative/creativeCenter/trends) to look up current hashtag, song and video charts in your market. Use public video links as references for original work.

If your workspace has a connected **TikTok Business** channel, open **Add music** in the composer for a direct post. Choose a two-letter market code, such as US, AE or SA, and a trend period. **Reference videos** opens TikTok's links for posts that use the selected commercial track.

With the PostDelegate MCP connector, ask your assistant to find the connected TikTok Business channel, load its settings with `integrationSchema`, and run `musicSearch` through `triggerTool`. Give it `countryCode` and `dateRange` (`1DAY`, `7DAY`, `30DAY` or `90DAY`). Ask for `trendingMusicVideos` with the same market and a result's `commercialMusicId` to find example videos. Use the result's separate `id` when choosing the sound for a draft. The lookups do not create posts.

If your PostDelegate workspace uses the standard TikTok connection, your assistant can also connect directly to [TikTok's official Social MCP server](https://business-api.tiktok.com/portal/docs/tiktok-social-mcp-server/v1.3). Add the server below to Claude, ChatGPT, Codex or Cursor if that client allows custom MCP connections, then authorize your TikTok account. Use TikTok's published discovery tools for commercial tracks, videos that use those tracks, search keywords and hashtag suggestions. Tool availability depends on your region and account. [TikTok Social MCP tool list](https://business-api.tiktok.com/portal/docs?id=1881011302590657)

```text
https://business-api.tiktok.com/open_mcp/tt-ads-mcp-organic-social
```

## Analytics

TikTok only lists public videos in analytics. Posts set to **Only me** do not appear there.

## Good to know

- If the channel shows a reconnect prompt, sign in with TikTok again. See [Reconnecting a channel](/docs/channels#reconnecting-a-channel).
- To remove everything PostDelegate holds, see [Privacy and data deletion](/docs/privacy).
