---
name: postdelegate
description: "Draft, schedule and manage social media posts in PostDelegate through its MCP server (or REST API). Use when the user wants to create a draft, schedule or publish a post, list or check posts on their PostDelegate calendar, edit a post's text, media, date or network settings, delete a post, or upload images or video for a post, or make a vertical Studio video from their media library, on their connected channels ({{network_names}}). Covers connecting, the channel, schema, media, draft workflow, per-network rules, approvals and safety rules."
---

# PostDelegate

PostDelegate is a social media scheduler with one calendar for many channels. This skill tells you how to use it for the user safely. Full docs: {{site}}/docs. This file: {{site}}/agents/postdelegate/SKILL.md.

## Connect

{{connect}}

If no PostDelegate tools are available, help the user add the MCP server first: {{site}}/docs/mcp/clients (Claude: {{site}}/docs/mcp/claude). Without MCP, use the REST API (see "REST fallback" below).

## MCP tools

Tool names are exactly as the server reports them.

| Tool | Use it to | Changes data? |
| --- | --- | --- |
| `integrationList` | List connected channels: `id`, `name`, `platform`, `picture`. Optional `group` filters by customer. | No |
| `groupList` | List customers (groups) for agencies. | No |
| `integrationSchema` | Get a network's `rules`, `maxLength`, `settings` schema and helper `tools`. Input: `platform` (the channel's `platform`), `isPremium` (`false`). | No |
| `triggerTool` | Run a helper from `integrationSchema` `tools` to fetch ids (channels, lists, categories, tags). Input: `integrationId`, `methodName`, `dataSchema: [{key, value}]` (required, `[]` when the helper takes no input). May refresh the channel's saved login, and a failed refresh disconnects the channel. | Can refresh credentials |
| `integrationSchedulePostTool` | Create a draft, scheduled or immediate post on one or more channels. | **Yes** |
| `postsListTool` | List posts between `startDate` and `endDate` (UTC), optional `customer`. Returns `id`, `publishDate`, `state`, `error`, `content`, `settings`, `platform`. | No |
| `postUpdateTool` | Edit an unpublished post in place: text, media, `date` (UTC) or settings. Input: `id` and only the fields that change. The post keeps its id. A draft stays a draft when its date changes. | **Yes** |
| `postSettingsTool` | Merge new network settings into an unpublished post. Input: `id`, `settings: [{key, value}]`. Content and date stay. | **Yes** |
| `deletePostTool` | Delete one post (and its comments) by `id`. Without `confirm: true` it deletes nothing and returns the post for confirmation. Cannot be undone. | **Yes** |
| `postPreflightTool` | Check posts before you save them. Same input as `integrationSchedulePostTool`. Each check returns `VALID`, `INVALID` or `UNKNOWN`. Saves nothing. | No |
| `createPostForReviewTool` | Save new posts as drafts and send them to the Review inbox. Same input as `integrationSchedulePostTool`. They publish only after a teammate approves. | **Yes** |
| `sendPostForReviewTool` | Send an existing unpublished post to the Review inbox by `postId`. A scheduled post stops until it is approved. | **Yes** |
| `draftSpreadTool` | Get a link that spreads chosen drafts (`postIds`) over the next seven days. Nothing changes until the user confirms in PostDelegate. Drafts an assistant saved over MCP and repeating drafts are not eligible. | No |
| `postUnscheduleTool` | Cancel a scheduled post created through MCP, by `postId`. It goes back to draft or to review. Parts already published stay published. | **Yes** |
| `postResumeTool` | Publish the rest of a post that stopped or was unscheduled, by `postId`. Parts confirmed as published are not sent again. | **Yes** |
| `analyticsMetricsTool` | Followers, posts, engagement and views for the last 7, 30 or 90 `days` against the period before, from stored history. | No |
| `analyticsTopPostsTool` | Published posts ranked by engagement, views, likes, comments, shares or date. | No |
| `bestTimeToPostTool` | Best weekdays and hours, from the workspace's own posts. Pass the user's `timezone`. | No |
| `channelAnalyticsTool` | Live metrics for one channel (`integrationId`) or one published post (`postId`). Up to 60 reads per workspace per hour. | No |
| `resultsToReviewedDraftsTool` | Get the steps for turning past results into drafts for review (see the last section). | No |
| `productBriefFromLinkTool` | Read the product description from a public website or App Store `url`, as source text. | No |
| `uploadFromUrlTool` | Add an image or video from a public `url` to the media library. Optional `adjust: true` resizes and re-encodes. Returns `{ id, path, status }`. | Yes |
| `mediaListTool` | Reuse uploaded media: newest first, 18 per page, optional `search` by file name, `page`. | No |
| `mediaStatusTool` | Check an adjusted upload by `id`: `processing` or `ready`. | No |
| `uploadWidgetTool` | Show an upload widget for files on the user's device. Only in hosts that support MCP Apps. Returns a `sessionId`. | Yes |
| `uploadWidgetStatusTool` | List files uploaded through the widget, by `sessionId`. | No |
| `studioTemplatesTool` | List the Studio templates: `identifier`, `title`, `description`, `captions`, `ai` and `schema` (JSON schema of the `spec`). | No |
| `studioSaveCarouselDraftsTool` | Save 1 to 10 editable carousels from slide text you prepared (`drafts`: `name`, `spec`). Returns Studio links and project ids. Renders and posts nothing. | Yes |
| `studioRenderTool` | Render a vertical 1080×1920 video. Input: `template`, `spec` (follows the schema, media as `mediaId` from the media library), optional `name`. Returns `renderId`, or `error` with the reason. Only saves a video to the media library, never posts. | Yes |
| `studioRenderStatusTool` | Wait up to 25 s for a render by `renderId`. Returns `status` (`pending`, `completed`, `failed`, `cancelled`), `progress`, and on `completed` the video's `mediaId` and `path`. | No |
| `studioCancelTool` | Stop a waiting or running render by `renderId`. It still counts toward the daily and trial limits. | Yes |

`uploadWidgetTicketTool` is called by the widget itself. Do not call it. `generateImageTool` only works if the workspace admin added their own OpenAI key in Settings → AI. `ask_postdelegate` hands a request to PostDelegate's own agent, which runs on the workspace's OpenAI key and can schedule, change and delete posts. Use the tools above instead, unless the user asks for it by name. The AI video tools are not available. Prefer your own image features, then bring the file in with `uploadFromUrlTool`.

The connection from Claude's directory does not list the Studio template, render, status and cancel tools, the upload widget tools, `generateImageTool` or `resultsToReviewedDraftsTool`. If a step needs one of them, say so. The user can finish it in the PostDelegate app (a saved carousel opens from its Studio link) or add a custom connector at `{{mcp_oauth}}`.

## Workflow

1. **Find the channel.** Call `integrationList`. Match the user's words to a channel `name` and `platform`. For agencies, call `groupList` and filter by `group`. If more than one channel fits, ask which one.
2. **Read the channel's rules.** Call `integrationSchema` with the channel's `platform` and `isPremium: false`. Keep `rules`, `maxLength`, the `settings` schema and the helper `tools`. Do this before every new post, and again if the channel changes.
3. **Fill settings that need ids.** If a setting needs an id (a Discord channel, a WordPress category, a Listmonk list), call `triggerTool` with the channel `id`, the helper's `methodName` and `dataSchema` (always an array: `[]` when the helper takes no input, otherwise `[{ "key", "value" }]` such as `[{ "key": "word", "value": "rust" }]`). Pass ids, never display labels. If the channel's login has expired, `triggerTool` tries to refresh it. If that fails the channel is disconnected and the user must reconnect it in PostDelegate.
4. **Prepare media.**
   - Already uploaded: `mediaListTool` (search by file name) and use its `path`.
   - Upload media first with `uploadFromUrlTool` (public URL) or the upload widget, then attach only the returned `path`. Links to other sites are rejected as attachments.
   - With `adjust: true`, poll `mediaStatusTool` about every 10 seconds until `ready` before scheduling.
   - A file on the user's device: `uploadWidgetTool` if the host shows widgets, otherwise ask the user to upload it in the app (**Media**) or through `POST /upload`. You cannot read local files.
   - Posts accept `.png`, `.jpg`, `.jpeg`, `.gif`, `.webp` and `.mp4`. Images up to 10 MB, MP4 video up to 1 GB.
5. **Confirm, then create.** Show the full post (text, media, channel, account, date and time in the user's time zone). Then call `integrationSchedulePostTool`, with `type: "draft"` unless the user said to schedule or publish now.
6. **Report the result.** Share each `previewUrl` (`https://app.postdelegate.com/p/POST_ID?share=true`). If `approvalStatus` is `IN_REVIEW`, say the post waits for a teammate's approval. If the result is `output.errors`, fix what it names and try again, or explain it to the user. Never create again the posts the error lists as already created or saved (`savedPostIds`): send only the channels that were not created.

### Studio videos

Studio turns videos already in the media library into vertical videos. Follow this order:

1. **List templates.** Call `studioTemplatesTool`. Pick the template that fits and read its `schema`. Times are seconds on the source video, and a video is at most 90 seconds after speed changes.
2. **Find the media.** Use `mediaListTool` for the video's `id`, or `uploadFromUrlTool` for a public link (wait for `ready` if you used `adjust`). Put only that id in `mediaId`. Never put a link in the spec.
3. **Confirm, then render.** Tell the user the video, template, trim and text, get an OK, then call `studioRenderTool` with `template` and `spec`. For a template with `captions: true`, put what is said in `captions.script` and leave `captions.words` out: Studio times the words.
4. **Wait.** Call `studioRenderStatusTool` with the `renderId`. Each call waits up to 25 seconds. Call it again while `status` is `pending`.
5. **Schedule.** On `completed`, attach the returned `path` to `integrationSchedulePostTool` and follow the post workflow above: draft by default, the user's yes before scheduling, approvals still apply.

Video templates (`identifier`): `hook-over-clip`, `talking-head-captions`, `image-slideshow`, `before-after`, `top-n-list`, `quote-card` and `ai-ugc`. `carousel` makes 2 to 10 pictures instead: save it with `studioSaveCarouselDraftsTool`, let the user check it, then pass its `projectId` alone to `studioRenderTool`. The finished pictures come back in order in `images`. For `ai-ugc`, write `script` (`hook`, `lines`, `cta`) yourself and leave `voiceover` at its default `false`: it renders with no AI key. `voiceover: true` needs the workspace's own OpenAI key, and `stills` need `voiceover: true` (refused otherwise). `music.assetId` must be a music already uploaded in Studio that no other project uses; music used by another project is refused, so the user uploads it again in Studio. There is no music upload or list API yet.

Fair use: one render at a time per workspace with up to 3 waiting, 30 videos a day, 10 videos in total on the trial, and a paid plan is needed. A render that failed is not counted.

### `integrationSchedulePostTool` input

```json
{
  "socialPost": [
    {
      "integrationId": "CHANNEL_ID",
      "isPremium": false,
      "date": "2027-03-02T14:00:00.000Z",
      "shortLink": false,
      "type": "draft",
      "postsAndComments": [
        { "content": "<p>First line.</p><p>Second line.</p>", "attachments": [] }
      ],
      "settings": []
    }
  ]
}
```

- One `socialPost` entry per channel and date. Each entry has its own `date` (UTC ISO 8601) and `type` (`draft`, `schedule` or `now`). With `schedule`, a date that has already passed publishes right away.
- `postsAndComments[0]` is the post. Later items are follow-ups (comments or thread replies), but only on networks that support them (examples below). Ask before you split text into a thread.
- `attachments` items are an uploaded media `path` string, or `{ "path", "alt"?, "thumbnail"?, "thumbnailTimestamp"? }`. `thumbnail` is the path of an uploaded JPEG or PNG used as a video cover, and `thumbnailTimestamp` is a frame in milliseconds.
- `settings` is a list of `{ "key", "value" }` taken from the `integrationSchema` settings schema. Use `[]` for networks with no settings.
- Drafts are only checked for empty content. `schedule` and `now` get the full checks: settings, media rules, length. So a draft can still need fixes before it is scheduled.

## Writing content

- `content` is HTML. Wrap each line or paragraph in `<p>`. Allowed tags: `p`, `strong`, `u`, `ul`, `li`, `h1`, `h2`, `h3`. Do not combine `u` and `strong`. Use `<img src="...">` only when the channel's rules say pictures go inside the content. Use `span` only for a mention in the exact format a mention helper returns. PostDelegate converts the HTML to Markdown or plain text for networks that need it.
- Stay within `maxLength` from `integrationSchema`. The limits below are guides. The schema and the server's checks have the final say.
- Dates are UTC. Ask for the user's time zone if it is unclear, and show times back to the user in their own time zone. Check that the date is still ahead before you schedule: a post scheduled for a time that has passed publishes at once.
- To turn an existing draft into a scheduled post, ask the user to schedule it in the app (or use REST `PUT /posts/:id/status` with `{ "status": "schedule" }`, or `{ "status": "draft" }` to move it back). Do not create a second copy.

## Networks you can connect today

{{networks}}

{{own_apps}} require your own developer apps. Reddit is for personal, non-commercial use. X bills your developer account for API use. Check the connected channels before offering to post.

Networks that support follow-ups include {{followup_names}}. Check the connected channel’s settings and permissions first. {{analytics_coverage}} Report a lifetime snapshot separately from gains in a date range.

## Safety rules

{{safety}}

## Changing or deleting posts

- **Find first.** Call `postsListTool` with a UTC window. For "all upcoming", use now to a year ahead. `state` is `QUEUE` (scheduled), `DRAFT`, `PUBLISHED` or `ERROR`. Errored posts carry a readable `error`.
- **Edit.** `postUpdateTool` changes the text, media, date or settings of a scheduled or draft post in place. Follow the "Confirm every edit" safety rule first. Published posts cannot be edited.
- **Settings only.** `postSettingsTool` changes network settings of a scheduled or draft post. Only the keys you pass change. The same safety rule applies.
- **Delete.** `deletePostTool` removes the post on that one channel. A post made for several channels has a separate id on each, so ask which channels. A repeating post is listed once per repetition with the same id, and deleting it deletes every repetition.
- Never use `integrationSchedulePostTool` to edit an existing post. It always creates a new one.

## Errors

| Signal | Meaning | What to do |
| --- | --- | --- |
| `401`, "Invalid API Key or OAuth token" | Wrong, rotated or revoked credentials, or `Bearer ` used wrongly | Ask the user to reconnect, or check the key format |
| `output.errors` with a network name | The post failed validation (settings, media, length) | Fix exactly what it says, then try again |
| `output.errors` about allowed channels or posts per day | Workspace guardrails for agents | Tell the user. Do not work around it |
| `approvalStatus: "IN_REVIEW"` | Waiting for a teammate's approval | Tell the user. Do not resubmit |
| Plan limit message (`402` in REST) | The plan's channel or post limit was reached | Point the user to {{app}}/billing |
| `429` (REST `POST /posts`) | Over 30 post-creation requests this hour | Wait. Batch channels into one request |
| "channel was disconnected" / "reconnect" | The network rejected the saved login | Ask the user to reconnect the channel in PostDelegate |
| `processing` media | The adjusted file is not ready | Wait about 10 s and check again before publishing |
| Studio: "Studio needs an active plan" or trial videos used | No paid plan, or the 10 trial videos are used | Point the user to {{app}}/billing |
| Studio: "Studio is busy", "already waiting", "fair use limit" | A Studio fair use limit | Tell the user and try later. Do not loop |
| Studio: "is not in the media library of this workspace" | The `mediaId` is not this workspace's media | Find it with `mediaListTool` or upload it first |

## REST fallback

Base `{{rest_base}}`, header `Authorization: YOUR_API_KEY` (no `Bearer `). Call it from a server or script, not a browser.

| MCP tool | REST |
| --- | --- |
| `integrationList`, `groupList` | `GET /integrations?group=`, `GET /groups` |
| `integrationSchema`, `triggerTool` | `GET /integration-settings/:id`, `POST /integration-trigger/:id` `{ "methodName", "data": {} }` |
| `integrationSchedulePostTool` | `POST /posts` |
| `postsListTool` | `GET /posts?startDate=&endDate=&customer=` |
| `postSettingsTool` | `PUT /posts/:id/settings` `{ "settings": { ... } }` |
| `deletePostTool` | `DELETE /posts/:id` (the post with its comments or thread replies, on that one channel; no `confirm` step) |
| `uploadFromUrlTool`, `mediaListTool`, `mediaStatusTool` | `POST /upload-from-url`, `GET /media`, `GET /media/:id/status`. Local files: `POST /upload` (multipart `file`) |
| `studioTemplatesTool`, `studioRenderTool`, `studioRenderStatusTool`, `studioCancelTool` | `GET /studio/templates`, `POST /studio/renders` `{ "template", "spec", "name"? }`, `GET /studio/renders/:id` (no long wait, poll it), `POST /studio/renders/:id/cancel`. Reference: {{site}}/docs/api/studio |

In REST `POST /posts`, `type` and `date` apply to the whole request, `posts[]` has one entry per channel with `integration.id`, `value[]` (`content`, `image: [{ id, path }]`), and `settings` is an **object** (`{}` when none), not a key/value list. `shortLink` and `tags` (`[]`) are required. Reference: {{site}}/docs/api/posts.

## Examples

**Draft for review.** User: "Draft a Bluesky post about our new export feature for tomorrow 9am Berlin time."
1. `integrationList` finds the Bluesky channel. `integrationSchema` with `{ "platform": "bluesky", "isPremium": false }` gives a 300-character limit, at most 4 images or 1 video.
2. Write the post within 300 characters and show it with the time 09:00 Europe/Berlin (08:00 UTC in winter).
3. `integrationSchedulePostTool` with `type: "draft"`, `settings: []`. Share the `previewUrl`.

**Scheduled YouTube video.** User: "Schedule https://example.com/demo.mp4 on YouTube as unlisted 'Product demo' on Friday 15:00 UTC."
1. `integrationList` gives the YouTube channel. `integrationSchema` with `platform: "youtube"` says exactly one MP4 video, and `title` and `type` are required.
2. `uploadFromUrlTool` with `{ "url": "https://example.com/demo.mp4" }` returns `path`.
3. Confirm the summary. On a yes, call `integrationSchedulePostTool` with `type: "schedule"`, `postsAndComments: [{ "content": "<p>Video description</p>", "attachments": ["PATH"] }]` and `settings: [{ "key": "title", "value": "Product demo" }, { "key": "type", "value": "unlisted" }]`.

**Studio video.** User: "Make a vertical teaser from seconds 4 to 19 of launch.mp4 with the hook 'We shipped exports', and draft it for Bluesky."
1. `studioTemplatesTool` lists `hook-over-clip`. `mediaListTool` with `search: "launch"` gives the video's `id`.
2. Confirm the video, the trim and the hook. On a yes, `studioRenderTool` with `{ "template": "hook-over-clip", "spec": { "input": { "mediaId": "MEDIA_ID" }, "trim": { "start": 4, "end": 19 }, "hook": { "text": "We shipped exports" } } }`.
3. `studioRenderStatusTool` with the `renderId` until `completed`. Then draft the post with `integrationSchedulePostTool` and `attachments: ["PATH"]`, as in the draft example.

**Delete.** User: "Remove tomorrow's Discord post." Call `postsListTool` for tomorrow, show the matching post, get a yes, then `deletePostTool` with its `id` and `confirm: true`.


## Results to reviewed drafts

Use resultsToReviewedDraftsTool for the workflow. Choose a bounded recent period (at most 90 days), explicit timezone and UTC dates. Cite actual permitted post IDs, metric names/values, periods and observation times. Qualify stale/weak samples. With no usable history, say so and propose labeled experiments; do not invent winners, causal growth or revenue.

Read integrationSchema, propose next week's channel-specific text/media/thread/schedule, then use postPreflightTool on that input. INVALID needs correction; UNKNOWN remains unresolved, including live credential readiness, media and unmaterialized short links. Preflight saves nothing and is not publication authority.

Use createPostForReviewTool and report real draft IDs/preview URLs plus IN_REVIEW receipts. If a draft was saved without review submission, use sendPostForReviewTool on that ID; never recreate it or substitute schedule-now. Human approval must match the revision. Analyst reads/checks only; Draft-only cannot edit/review queued content, cancel/resume or publish. Publisher still follows workspace approval/channel/daily-limit policy and never approves.

For cancellation prefer postUnscheduleTool over deletion. For recovery use postResumeTool only as returned: BLOCKED/OUTCOME_UNKNOWN means no retry, never delete/recreate to evade it. A missing receipt, ERROR, timeout or worker restart does not prove unpublished. Confirmed published segments stay intact. Unsupported provider reconciliation remains blocked. Credential revoke/expiry does not implicitly unschedule accepted approved workspace jobs. Generation of media is optional; never claim reviewed/queued means live.

New per-agent credentials receive UNKNOWN for live channel analytics without refresh or provider mutation. Use permitted cached metrics/top posts/best-time history instead; never invent a live value. Legacy workspace keys/OAuth keep their existing live-read behavior.
