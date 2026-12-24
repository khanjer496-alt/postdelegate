---
layout: ../../../layouts/DocsLayout.astro
title: Instagram professional accounts
description: Connect an Instagram Business or Creator account with Instagram Login. Schedule a photo, carousel or Reel and check the media and caption before publishing.
---

Use **Instagram Login** to connect a professional Instagram account. Both Business and Creator accounts work. You can connect without a Facebook Page. Personal Instagram accounts cannot publish through this connection.

## Connect Instagram

1. Choose **Add Channel** and select **Instagram (Standalone)**.
2. Sign in with Instagram using the professional account you want to publish from. Allow PostDelegate to access the profile and publish content.
3. Back in PostDelegate, check the username before scheduling. To add another account, switch accounts on Instagram first, then choose **Add Channel** again.

Each account uses one channel on your plan. [Facebook Pages](/docs/channels/facebook) and [Threads](/docs/channels/threads) have their own sign-in steps.

## Schedule a post

1. Choose **Create Post** and select the Instagram channel.
2. Attach at least one photo or video. Under **Post Type**, choose the format below.
3. For a feed post or Reel, write a caption of up to 2,200 characters and check the preview.
4. Pick a date and time, then choose **Add to Calendar**. Use **Save as draft** if you want to finish later.

| Format | What to attach |
| --- | --- |
| Photo | Choose **Post / Reel** and attach one image. You can add up to 1,000 characters of alt text to an image. |
| Carousel | Choose **Post / Reel** and attach several photos or videos in the order you want people to see them. |
| Reel | Choose **Post / Reel** and attach one video. Include the sound in your upload. Instagram’s audio library is unavailable through this connection. |
| Story | For an eligible Business account, choose **Story**. Attach one photo or video per story. Put any text you want viewers to see in the image or video. |

Use the [Instagram image resizer](/tools/instagram-image-resizer) for a portrait photo or Reel cover and the [caption counter](/tools/instagram-character-counter) to check length.

## Check the result

Open the scheduled post on the calendar after its publish time. Video processing can take time. Check the Instagram profile before retrying a post if its status is unclear.

If the channel asks you to reconnect, choose **Reconnect channel** and sign in to the same Instagram account. [Analytics](/docs/analytics) can show the metrics Instagram shares when you grant insights access.

## API and MCP

To have an assistant draft and schedule for you, follow [how to schedule Instagram posts with Claude](/guides/schedule-instagram-posts-with-claude).

Use the provider identifier `instagram-standalone`. Find the account with [GET /integrations](/docs/api/channels#get-integrations) and pass its channel ID as `integration.id`. For a photo, carousel or Reel, set `settings.post_type` to `post`. For a story, use `story`. Put the [uploaded media](/docs/api/uploads) in the first entry’s `image` array, including for video. See the [Posts API](/docs/api/posts) for the full request.
