---
layout: ../../layouts/Guide.astro
title: "How to schedule Instagram posts with Claude"
metaTitle: "How to Schedule Instagram Posts with Claude | PostDelegate"
description: "Connect a professional Instagram account and Claude, then have Claude draft photos, carousels, Reels and Stories that you check before they publish."
date: "2026-12-24"
answer: "Claude cannot post to Instagram on its own. Connected to a scheduler such as PostDelegate, it can draft and schedule photos, carousels and Reels for a Business or Creator account, and Stories for eligible Business accounts."
faq:
  - q: "Can Claude post to Instagram by itself?"
    a: "No. Claude needs a connection to a tool that publishes to Instagram. With PostDelegate connected, Claude writes and schedules the post, and PostDelegate publishes it at the time you chose."
  - q: "Can Claude schedule Instagram Reels?"
    a: "Yes. Give Claude a public link to one video, or the name of a video in your PostDelegate media library. The sound has to be in the video file, because Instagram's audio library is not available through this connection."
  - q: "Can Claude schedule Instagram Stories?"
    a: "Yes, for eligible Business accounts. A Story takes one photo or video. Creator accounts can schedule feed posts and Reels."
  - q: "Does this work with a personal Instagram account?"
    a: "No. The account has to be a Business or Creator account. You do not need a Facebook Page."
---

This guide connects the two accounts, then goes through each Instagram format, one full prompt and the check before anything publishes.

## What you need

- An Instagram **Business** or **Creator** account. Personal accounts cannot publish through this connection.
- A PostDelegate account. Every plan includes MCP, the connection Claude uses, and starts with a 7-day free trial that needs no credit card.
- A Claude account. PostDelegate is in [Claude's connectors directory](https://claude.ai/directory/postdelegate), which is open to every Claude plan. On Team and Enterprise an owner adds the connector first.

## Step 1: connect Instagram to PostDelegate

1. On the calendar page choose **Add Channel**, then **Instagram (Standalone)**.
2. Sign in with Instagram, using the professional account you want to publish from, and allow PostDelegate to publish content.
3. Back in PostDelegate, check that the username is the right one.

You do not need a Facebook Page. The [Instagram setup page](/docs/channels/instagram) covers reconnecting and adding a second account.

## Step 2: connect Claude to PostDelegate

1. Open [PostDelegate in Claude's directory](https://claude.ai/directory/postdelegate) and choose **Connect**.
2. Sign in to PostDelegate if asked and click **Authorize**.
3. Start a conversation, switch the connector on for it and ask: "List my PostDelegate channels." Your Instagram account should be in the answer.

You can also add PostDelegate as a custom connector with the address `https://app.postdelegate.com/api/mcp`. That version adds Studio video rendering and, in apps that support it, an upload widget. The [Claude setup page](/docs/mcp/claude) compares the two.

## Step 3: give Claude the photo or video

Every Instagram post needs at least one photo or video, and Claude cannot read files on your computer. There are two ways to hand it over:

- **Your media library.** Upload the file in PostDelegate under **Media**, then tell Claude its file name.
- **A public link.** Claude can copy a file from the web into your library. The link has to open the file itself, not a page that shows it.

Check Instagram's own limits first: JPEG photos up to 8 MB, Reels up to 300 MB and 15 minutes, Story videos up to 100 MB and 60 seconds. Your library accepts larger files (images up to 10 MB, MP4 videos up to 1 GB), and PostDelegate does not check Instagram's limits when you schedule, so a file that is too big can fail at the publish time.

Uploaded media is served through public links, so leave out anything that is still secret.

## What to ask for in each format

| Format | What to give Claude | What to say |
| --- | --- | --- |
| Photo | One image | "a feed post", the caption, and alt text if you want it (up to 1,000 characters) |
| Carousel | Several photos or videos | "a carousel", and the order of the slides |
| Reel | One video with its sound already in it | "a Reel", and the caption |
| Story | One photo or video, with any text already on it | "a Story". Business accounts only |

Captions for feed posts and Reels can have up to 2,200 characters. The [caption counter](/tools/instagram-character-counter) and the [image resizer](/tools/instagram-image-resizer) help you prepare the pieces.

If you have an idea for a carousel but no pictures, ask Claude to write the slides and save them as a carousel in [Studio](/docs/studio). You then open it in PostDelegate, change what you like and render it to pictures.

## Step 4: ask for a draft

A good request names the channel, the format, the media, the time with your time zone, and the word draft. For example:

> Use PostDelegate. Draft a feed post for our Instagram account with the photo tasting.jpg from my media library. Write a caption of about 60 words that invites people to Saturday's coffee tasting, with one question at the end and no more than three hashtags. The photo shows two people tasting coffee at a wooden counter. Use that for the alt text. Set it for Thursday at 18:00, Berlin time. Save it as a draft and show me the preview link.

Claude then does this:

1. It finds your Instagram channel and reads Instagram's rules and caption limit from PostDelegate.
2. It looks up `tasting.jpg` in your media library.
3. It writes the caption and saves the draft for Thursday.
4. It gives you a preview link to the post.

Open the preview and read the caption as your followers will see it. If something is off, say what to change. Claude can edit the draft, so there is no need for a second one.

For a week of posts, start with the plan instead of the posts: ask for five ideas with a format and a date for each, pick the ones you like, then have Claude draft those.

## Step 5: check it, then schedule it

A draft never publishes by itself, and it stays a draft when Claude changes its date. There are two ways to send it out:

- **You schedule it.** Open the draft on your calendar, check the photo, caption and time, click the photo under **Thumbnails & alt text** to read its alt text, and choose **Schedule**.
- **Someone approves it.** Ask Claude to send the draft for review. It waits in **Approvals** until an approver says yes, and then publishes at its planned time. If that time has passed, it publishes as soon as it is approved.

Claude can also schedule a new post directly when you tell it to. New workspaces hold those posts for approval too, because **Require approval for AI-created posts** is on from the start. You find it under **Settings > Approvals**, next to limits on which channels an assistant can use and how many posts it can create in a day. The guide to [letting an AI agent post safely](/guides/ai-social-media-agent-guardrails) explains each one.

After the publish time, open the post from your calendar and check it on Instagram. A Reel can take a while to process.

## What Claude cannot do here

- **Publish without a connected account.** It only sees the channels you added to PostDelegate.
- **Approve its own posts.** Only a person can approve.
- **Add music from Instagram's audio library.** Put the sound in the video before you upload it.
- **Change a post that is already live.** Edit or remove it on Instagram.
- **Read files on your device.** Use the media library or a public link.
- **See the photos in your library.** Claude finds a file by its name only. Say what the picture shows, or also attach it to the chat, before you ask for alt text or a caption about it.

## Next steps

Start with one photo and one draft, then try a carousel. The general guide to [scheduling with Claude](/guides/schedule-social-media-posts-with-claude) covers other networks and troubleshooting, and the [Instagram scheduler page](/instagram-scheduler) shows what you can plan without an assistant. If a client signs off on your posts, add a [client approval link](/guides/client-approval-workflow).

Want to try it? [Start your 7-day free trial](https://app.postdelegate.com/auth). No credit card is required.
