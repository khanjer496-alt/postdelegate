---
layout: ../../../layouts/DocsLayout.astro
title: Threads
description: Connect a Threads profile to PostDelegate. Schedule text, photos, video or a carousel, add follow-up posts as replies and check the 500-character limit.
---

Connect each Threads profile you publish from. Even if you already use [Instagram](/docs/channels/instagram) in PostDelegate, Threads needs its own connection and counts as a separate channel.

## Connect Threads

1. Choose **Add Channel**, then **Threads**.
2. Sign in to Threads and approve access for the profile you want to use.
3. When you return to PostDelegate, check the username. If you need a different profile, switch accounts on Threads and start **Add Channel** again.

## Schedule one post

1. Choose **Create Post** and select the Threads channel.
2. Write up to 500 characters. A text post can go out on its own. To add media, attach a photo, a video or several items for a carousel.
3. Check the [character counter](/tools/threads-character-counter). Emoji can use more than one character in the counter.
4. Pick a date and time and choose **Add to Calendar**. Choose **Save as draft** to keep editing without scheduling.

## Add a series of replies

Use **Add post in a thread** below your opening post. Write each follow-up in its own entry. The character limit applies to each entry separately.

For example, start with an event announcement, add the agenda as the first reply and put directions in the second. Check the order before scheduling. The first reply attaches to your original post and each further reply attaches to the previous one.

## Check the result

Open the calendar entry after its scheduled time and check the published post on Threads. If you need to reconnect, choose **Reconnect channel** and sign in to the same profile. With insights access, [Analytics](/docs/analytics) can show views, likes, replies, reposts and quotes.

## API and MCP

The provider identifier is `threads`. Look up the profile in [GET /integrations](/docs/api/channels#get-integrations) and use its channel ID as `integration.id`. For a standard [Posts API](/docs/api/posts) request, use an empty `settings` object. Put the opening post first in `value`, followed by one entry per reply. Use `image: []` for a text-only entry.
