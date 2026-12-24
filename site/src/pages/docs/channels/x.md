---
layout: ../../../layouts/DocsLayout.astro
title: Schedule X (Twitter) posts with your own developer app
description: Connect X to PostDelegate through an X developer app you create yourself. What you need, the app settings, the four keys to paste, who pays for API use, and fixes for common errors.
---

PostDelegate can schedule posts and threads to X (Twitter) next to your other channels. You need **an X developer app that you create yourself**, and X bills your developer account for API use. PostDelegate doesn't offer a shared X connection. X appears in **Add Channel** as **X (Own app)**.

X is not counted in the networks listed as available on the [platform status](/platforms) page: those are the networks connected through PostDelegate's own apps.

## What you need

- The X account you want to post from. The app you create must belong to that account: PostDelegate connects the X account the Access Token belongs to, which is the account that owns the developer app.
- Access to the X developer console at [console.x.com](https://console.x.com), signed in with that account.
- API credits on your own X developer account. X charges for every API call, so buy credits in [console.x.com](https://console.x.com) first: see the next section.

## Who pays for X API use

X's API is pay-per-use: your X developer account needs API credits, and X takes them for each call. Checking your keys when you connect, posts, media uploads and the analytics you open or that an AI agent requests (over MCP or the API) are billed by X to your own X developer account, not by PostDelegate. PostDelegate does not read your X account in the background for its daily analytics history. Auto-repost and auto-plug, if you turn them on for a post, check its likes every few hours, and X bills those reads too. Check [X's current API pricing](https://docs.x.com/x-api/getting-started/pricing) before you connect.

Your PostDelegate plan does not cap the X posts you make through your own app. X's own limits and charges still apply.

## Create your X app

1. Open [console.x.com](https://console.x.com) signed in with the X account you want to post from. Accept the developer agreement if X asks, add API credits to your developer account, then create an app.
2. Open the app's **user authentication settings** and choose:

| Setting | What to choose |
| --- | --- |
| App permissions | **Read and write** |
| Type of app | **Web App, Automated App or Bot** |
| Callback URL | `https://app.postdelegate.com/integrations/social/x-own-key` |
| Website URL | Your website (any https address) |

3. Save the settings.

The connect form in PostDelegate shows the callback URL with a Copy button. X's form requires a callback URL, but PostDelegate does not send you through it for this connection: it uses the keys you paste.

## Copy the keys

1. In your app's **Keys and tokens**, copy the **API Key** and **API Key Secret**. They go into the first two fields in PostDelegate.
2. Then generate the **Access Token** and **Access Token Secret**. Check that X shows them as **Read and write**, and copy them. They go into the last two fields.

Tokens generated before you set **Read and write** can only read. If yours were made earlier, generate them again after you change the permission.

## Connect in PostDelegate

1. On the calendar page choose **Add Channel**, then **X (Own app)**.
2. Paste the four values: **API Key**, **API Key Secret**, **Access Token** and **Access Token Secret**.
3. Press **Connect**. PostDelegate checks the keys with X and connects the X account the Access Token belongs to.

## What you can post

- Text posts. A post can have 280 characters; X Premium accounts get 25,000.
- Threads, published as replies to your first post.
- Up to 4 images, or 1 video, per post.
- Long-form articles. X requires X Premium for these.
- Posts to communities, and a setting for who can reply.
- Analytics for your posts when you open them or an AI agent requests them. Each analytics read is API use that X bills to your developer account.

## Troubleshooting

- **The keys are not accepted.** Copy each value in full, with nothing missing at either end, and make sure all four come from the same app.
- **"These keys can only read".** Set App permissions to **Read and write** in the app's user authentication settings, then generate the Access Token and Access Token Secret again and paste the new ones.
- **No API credits, or your plan does not include this.** Add credits in [console.x.com](https://console.x.com), or check that a spending limit you set has not been reached.
- **The app has no API access.** Check that the app is set up for the X API, and attached to a Project if X asks for one.
- **Rate limited.** X has limited your requests for now. Try again later.

If you delete your X app or regenerate its keys, connect the channel again with the new values.
