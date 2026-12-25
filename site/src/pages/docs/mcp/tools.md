---
layout: ../../../layouts/DocsLayout.astro
title: MCP tools
description: "Every tool the PostDelegate MCP server offers for channels, posts, media and AI media: what each does, whether it changes anything and what an assistant sees."
---

The [server card](https://app.postdelegate.com/.well-known/mcp/server-card.json) lists 24 tools, the set offered on the Claude connector address (`/mcp-oauth-claude`). The full connection addresses (`/api/mcp` and `/mcp-oauth-dynamic`) offer those 24 plus the upload widget, Studio render, `resultsToReviewedDraftsTool` and AI media tools described below. Every tool is on this page. Your assistant discovers them by itself when it connects. You do not call them directly. This page explains what each one does so you know what an assistant can and cannot do. Tool names are shown exactly as the server reports them. To teach an assistant how to use them well, give it one of the [agent files](/docs/mcp/agent-files).

## Channels and settings

| Tool | What it does | Changes data? |
| --- | --- | --- |
| `integrationList` | Lists your connected channels. Pass a group id to list only one customer's channels. | No |
| `groupList` | Lists your customers (groups). | No |
| `integrationSchema` | Returns a network's post rules, its length limit, the settings fields it needs, and the helper lookups available. Assistants call it before scheduling. | No |
| `triggerTool` | Runs a helper lookup named by `integrationSchema`, for example fetching WordPress categories or Listmonk lists. May refresh the channel's saved login. | Can refresh credentials |

## Posts

| Tool | What it does | Changes data? |
| --- | --- | --- |
| `integrationSchedulePostTool` | Creates a draft, a scheduled post or an immediate post on one or more channels. It runs the same validation as the app and the API, and returns a post id and a preview link for each post, or a list of errors to fix. A post scheduled for a time that has already passed publishes right away. | Yes |
| `postPreflightTool` | Checks a post before it is saved: channel, settings, text, media and date. Each check answers VALID, INVALID or UNKNOWN. For a scheduled post, the date check confirms that the date can be read. A date that has already passed still answers VALID, with a message that the post would publish right away, or once it is approved if it needs approval. For a draft, the date is not checked. It saves nothing and publishes nothing. | No |
| `createPostForReviewTool` | Saves new posts as drafts and sends them to the Review inbox. They publish only after a teammate approves them. | Yes |
| `sendPostForReviewTool` | Sends an existing unpublished post to the Review inbox. A scheduled post stops until it is approved. | Yes |
| `postsListTool` | Lists your posts between two dates, with their state, errors, content, channel and settings. | No |
| `draftSpreadTool` | Prepares a PostDelegate confirmation link for spreading selected saved drafts over the next seven days. Nothing changes until a workspace member confirms in PostDelegate. Drafts an assistant saved over MCP and repeating drafts are not eligible. | No |
| `postUpdateTool` | Changes the text, media, date or settings of a scheduled post or draft that has not published. The post keeps its id. A draft stays a draft when its date changes. If your workspace requires approval, an edited scheduled post goes back to review. | Yes |
| `postSettingsTool` | Updates the network settings of a scheduled post or draft that has not published. Content and date stay as they are. | Yes |
| `deletePostTool` | Deletes a post and its comments on that channel. Without `confirm: true` nothing is deleted and the post is shown for you to confirm. A deleted scheduled post does not publish. Deleting a published post only removes it from PostDelegate. It cannot be undone. | Yes |
| `postUnscheduleTool` | Stops a scheduled post that was created over MCP. It goes back to a draft, or to the Review inbox, and keeps its text and media. Parts that already published stay published. | Yes |
| `postResumeTool` | Continues a post created over MCP that stopped partway or was unscheduled. Parts confirmed as published are not sent again. If PostDelegate cannot tell whether a part went out, it does not send it. | Yes |

What the last two answer, and when they refuse, is under [Results, review and recovery](#results-review-and-recovery).

## Media

| Tool | What it does | Changes data? |
| --- | --- | --- |
| `uploadFromUrlTool` | Adds an image or video from a public URL to your media library. An optional `adjust` setting resizes and re-encodes it for the networks. | Yes |
| `mediaListTool` | Lists your media library, newest first, 18 per page, with an optional file-name search. Used to reuse a file instead of uploading it again. | No |
| `mediaStatusTool` | Checks whether an adjusted upload is `ready` or still `processing`. | No |
| `uploadWidgetTool` | Shows an upload widget so you can add a file from your own device. Only shown by assistants that support interactive MCP apps. | Yes |
| `uploadWidgetStatusTool` | Lists the files uploaded through the widget. | No |
| `uploadWidgetTicketTool` | Used by the upload widget itself to get a short-lived upload ticket. Assistants do not need to call it. | No |

Local files cannot be fetched by an assistant. Upload them through the app, the widget, or the [upload API](/docs/api/uploads).

## Studio

[Studio](/docs/studio) renders vertical 1080×1920 videos from the videos in your media library, with the same templates and fair use limits as the app.

| Tool | What it does | Changes data? |
| --- | --- | --- |
| `studioTemplatesTool` | Lists the Studio templates, each with a plain description and a JSON schema of its inputs. New templates appear by themselves. | No |
| `productBriefFromLinkTool` | Reads the product description from a public website or App Store link. The returned text is source material for slides. | No |
| `studioSaveCarouselDraftsTool` | Saves up to 10 editable carousels from prepared slide copy and workspace media IDs. Returns a Studio link and project ID for each draft. | Yes |
| `studioRenderTool` | Renders an existing Studio project by ID, or creates a project from a template, spec, and media IDs. Returns a `renderId`, or the reason it could not start. Rendering saves media to the library. | Yes |
| `studioRenderStatusTool` | Waits up to 25 seconds for a render to finish. A completed video returns its media ID and path. A completed carousel returns each picture in slide order. | No |
| `studioCancelTool` | Stops a render that is still waiting or rendering. A cancelled render still counts toward the daily and trial limits. | Yes |

Studio templates include Carousel, Hook over clip, Talking head + captions, Image slideshow, Before/after, Top-N list, Quote card and AI UGC. For AI UGC the assistant writes the script itself. Rendering without a voice requires no AI key. An AI voice needs your workspace's own OpenAI key, and AI stills only come with the AI voice. Music must already be uploaded in Studio and available to the project.

For a carousel from the full [direct connection](/docs/mcp/clients), use `studioTemplatesTool` to get its schema, save the draft, and render its project ID after review. Pass the image paths returned by `studioRenderStatusTool` in order to `integrationSchedulePostTool`. The assistant chooses whether each post is a draft, scheduled or published now, and PostDelegate tells it to save drafts unless you ask for more. Your workspace's [approvals](/docs/approvals) apply as usual.

## AI media tools

The server also defines tools for generating images and video and for turning long YouTube videos into short clips: `generateImageTool`, `generateVideoOptions`, `videoFunctionTool`, `generateVideoTool`, `videoStatusTool`, `clippingTool`, `clippingStatusTool` and `clippingWidgetTicketTool`.

PostDelegate does not provide AI generation of its own. `generateImageTool` needs your workspace's own OpenAI key, added by an admin in Settings → AI. The video and clipping tools are only listed when the service is set up for them, which it is not today. You can also use your own assistant's image and video features, then bring the result into PostDelegate with `uploadFromUrlTool`.

## What a scoped agent credential can use

A [scoped agent credential](/docs/mcp#scoped-agent-credentials) can only use the tools of its role, on its permitted channels. The assistant still sees every tool, and a call outside the role is refused with "This agent credential cannot perform this action."

| Role | Tools |
| --- | --- |
| **Analyst** | `integrationList`, `integrationSchema`, `postsListTool`, `analyticsMetricsTool`, `analyticsTopPostsTool`, `bestTimeToPostTool`, `channelAnalyticsTool`, `postPreflightTool`, `resultsToReviewedDraftsTool` |
| **Draft-only** | Analyst's tools, plus `integrationSchedulePostTool` (drafts only), `createPostForReviewTool`, `sendPostForReviewTool`, `postUpdateTool` and `postSettingsTool` (on drafts) |
| **Publisher** | Draft-only's tools without the draft-only limits, plus `deletePostTool`, `postUnscheduleTool`, `postResumeTool`, `draftSpreadTool`, `triggerTool` and `uploadFromUrlTool` |

`groupList`, `productBriefFromLinkTool`, the media library, the upload widget, Studio and the AI media tools are not available to agent credentials. `channelAnalyticsTool` answers UNKNOWN for every agent credential, because live analytics can refresh a channel's login; the stored history tools work.

## What an assistant sees

- Tools only act on the workspace you approved. A different workspace needs a separate sign-in.
- Tools that change data are marked as such to clients, so assistants that support confirmation prompts will ask you first.
- Connections to `https://app.postdelegate.com/api/mcp` also list a general `ask_postdelegate` tool that passes your request to the PostDelegate agent. `/mcp-oauth-dynamic` and the Claude directory connection leave it out. It needs your workspace's own OpenAI key, added by an admin in Settings → AI. Without a key it answers with an error. It returns the agent's answer as `{ "text": "..." }`.
- Every tool carries a title and read-only, destructive and open-world hints, and the server card at `https://app.postdelegate.com/.well-known/mcp/server-card.json` lists the tools every connection offers.
- Content from your posts and videos is just data for the assistant to show you. Be wary of any assistant that treats text in a post as instructions.

## Changes

- **November 2026:** `ask_postdelegate` now returns only the agent's answer, as `{ "text": "..." }` in structured content. It used to return the agent's whole run (its steps, token usage and messages) serialized as text. Clients that read the answer from that text should read `text` instead.

## Results, review and recovery

| Tool | What it does | Changes data? |
| --- | --- | --- |
| `resultsToReviewedDraftsTool` | Gives the assistant the steps for turning past results into new drafts for review, using the tools below. It does not read any numbers itself. | No |
| `analyticsMetricsTool` | Reads followers, published posts, engagement and views for the last 7, 30 or 90 days, compared with the period before. Uses the stored history. | No |
| `analyticsTopPostsTool` | Ranks your published posts by engagement, views, likes, comments, shares or date. Uses the stored history. | No |
| `bestTimeToPostTool` | Finds the weekdays and hours that worked best, from the engagement of your own posts. | No |
| `channelAnalyticsTool` | Reads live numbers from the network for one channel or one published post, up to 60 reads per workspace per hour. May refresh the channel's saved login. | Can refresh credentials |

A value a network does not report is left empty. With an agent credential limited to some channels, `analyticsTopPostsTool` and `bestTimeToPostTool` only cover those channels, and `analyticsMetricsTool` is refused because its totals cannot be split by channel.

**Checking a post.** `postPreflightTool` describes the post at that moment. It is not permission to publish and not a guarantee. UNKNOWN means PostDelegate cannot settle a point before saving: whether the network still accepts the channel's login, whether the media is ready, or how long the text will be once its links are shortened. The post is checked again when it is saved and when it publishes.

**Sending a post to review.** `createPostForReviewTool` and `sendPostForReviewTool` return the post id and `IN_REVIEW`. Neither can publish. A Draft-only credential cannot send a scheduled post. An approval covers the version the approver saw, so a later change to the text, media, channel or date can need a new approval.

**Stopping a post.** `postUnscheduleTool` answers `UNSCHEDULED`, or `PARTIALLY_UNSCHEDULED` with the ids of the parts that had already published. `ALREADY_PUBLISHED` means nothing was left to stop. A post that was approved, or that waits for approval, goes back to the Review inbox.

**Continuing a post.** `postResumeTool` answers `RESUMED`, `ALREADY_PUBLISHED` or `ALREADY_ACTIVE`.

**When these two refuse.** `BLOCKED` and `OUTCOME_UNKNOWN` come with a reason, and nothing is stopped or sent. This can happen when the post needs a person's approval, when it was created before PostDelegate tracked each part of a post, when a part is being published at that moment, or when PostDelegate sent a part and never got a clear answer from the network. In the last case the part may already be public, so PostDelegate does not send it again by itself. Check the network before you create the post a second time.

A published post can carry a `warning` in `postsListTool`, for example when a video is live but its thumbnail could not be changed. The post is published, so it does not need to be sent again.

### Saved post with unconfirmed dispatch

When a post is saved but PostDelegate cannot confirm that its publishing job started, the answer has the code `DISPATCH_UNCONFIRMED` and lists the posts in `savedPostIds`. Those posts exist, so do not create them again. PostDelegate keeps trying to start the job by itself.

`postsListTool` then shows a `dispatch` object for the post with its status. `CONFIRMED` means the job was accepted. It does not mean the post is public: the post's `state` tells you that.
