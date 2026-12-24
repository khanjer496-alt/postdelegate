# PostDelegate: instructions for coding agents

Guidance for Codex, Cursor, Claude Code and other coding agents that use PostDelegate's REST API or MCP server from a codebase. Drop this file into a repository as `AGENTS.md`, or append it to an existing one. Latest version: {{site}}/agents/AGENTS.md. Full docs: {{site}}/docs.

PostDelegate is a social media scheduler. Its API lists channels, uploads media, renders Studio videos and creates, reads and deletes posts in one workspace.

## Connect

{{connect}}

### REST from code

- Read the key from the environment, for example `POSTDELEGATE_API_KEY`. Never hard-code it, ship it in front-end code, or print it. Browsers on other sites are blocked by CORS anyway, so call the API from a server, script or job.
- Check the key: `GET /is-connected` returns `{ "connected": true }`. `GET /me` shows the workspace.

```bash
curl {{rest_base}}/integrations \
  -H "Authorization: $POSTDELEGATE_API_KEY"
```

### MCP in your agent

| Client | Setup |
| --- | --- |
| Codex | `~/.codex/config.toml`: `[mcp_servers.postdelegate]` with `url = "{{mcp_oauth}}"`, then `codex mcp login postdelegate` |
| Claude Code | `claude mcp add postdelegate --transport http "{{mcp_oauth}}"`, then `/mcp` to authenticate |
| Cursor | `.cursor/mcp.json`: `{ "mcpServers": { "postdelegate": { "url": "{{mcp_cursor}}" } } }` |
| Other clients | {{site}}/docs/mcp/clients |

MCP tool names: `integrationList`, `groupList`, `integrationSchema`, `triggerTool`, `integrationSchedulePostTool`, `postsListTool`, `postUpdateTool`, `postSettingsTool`, `deletePostTool`, `postPreflightTool`, `createPostForReviewTool`, `sendPostForReviewTool`, `draftSpreadTool`, `postUnscheduleTool`, `postResumeTool`, `analyticsMetricsTool`, `analyticsTopPostsTool`, `bestTimeToPostTool`, `channelAnalyticsTool`, `resultsToReviewedDraftsTool`, `productBriefFromLinkTool`, `uploadFromUrlTool`, `mediaListTool`, `mediaStatusTool`, `uploadWidgetTool`, `uploadWidgetStatusTool`, `studioTemplatesTool`, `studioSaveCarouselDraftsTool`, `studioRenderTool`, `studioRenderStatusTool`, `studioCancelTool`. The tools that change data are `integrationSchedulePostTool`, `postUpdateTool`, `postSettingsTool`, `deletePostTool` (only with `confirm: true`), `createPostForReviewTool`, `sendPostForReviewTool`, `postUnscheduleTool`, `postResumeTool`, `studioSaveCarouselDraftsTool`, `triggerTool` (may refresh a channel's login; a failed refresh disconnects the channel; pass `dataSchema: []` when the helper takes no input), the upload tools, `studioRenderTool` and `studioCancelTool` (they make or stop a video in the media library, never a post). `ask_postdelegate` hands a request to PostDelegate's own agent, which runs on the workspace's OpenAI key and can schedule, change and delete posts. Use the tools above instead, unless the user asks for it by name. Reference: {{site}}/docs/mcp/tools.

## REST endpoints

All paths are relative to `{{rest_base}}`.

| Area | Endpoints |
| --- | --- |
| Channels | `GET /integrations` (`?group=`), `GET /groups`, `GET /integration-settings/:id`, `POST /integration-trigger/:id`, `GET /social/:integration`, `DELETE /integrations/:id` |
| Posts | `POST /posts`, `GET /posts` (`startDate`, `endDate`, `customer`), `DELETE /posts/:id`, `DELETE /posts/group/:group`, `PUT /posts/:id/status`, `PUT /posts/:id/settings`, `PUT /posts/:id/release-id`, `GET /posts/:id/missing` |
| Media | `POST /upload` (multipart `file`, optional `adjust=true`), `POST /upload-from-url` (`{ "url", "adjust" }`), `GET /media` (`page`, `search`), `GET /media/:id/status` |
| Studio | `GET /studio/templates`, `POST /studio/renders`, `GET /studio/renders/:id`, `POST /studio/renders/:id/cancel` |
| Other | `GET /analytics/:integration` (`date` = days), `GET /analytics/post/:postId`, `GET /notifications`, `GET /find-slot/:id`, `GET /is-connected`, `GET /me` |

`DELETE /integrations/:id` removes a channel and its posts permanently. Never call it, or `DELETE /posts/*`, without an explicit request from the user.

`DELETE /posts/:id` deletes that post with its comments or thread replies, on that one channel. Each channel in a request gets its own post id, so delete each one you mean to remove.

## Creating a post

1. `GET /integrations`. Use a channel's `id` and `identifier`. Skip channels with `disabled: true`, which are paused.
2. `GET /integration-settings/:id` returns `rules`, `maxLength`, a JSON schema of `settings` and helper `tools`. For ids, call `POST /integration-trigger/:id` with `{ "methodName": "...", "data": {} }`.
3. Upload media first and keep `id` and `path`. With `adjust`, poll `GET /media/:id/status` until `ready`.
4. `POST /posts`:

```json
{
  "type": "draft",
  "date": "2027-03-02T14:00:00.000Z",
  "shortLink": false,
  "tags": [],
  "posts": [
    {
      "integration": { "id": "CHANNEL_ID" },
      "value": [
        { "content": "<p>Hello from the API.</p>", "image": [{ "id": "MEDIA_ID", "path": "MEDIA_PATH" }] }
      ],
      "settings": {}
    }
  ]
}
```

- `type`: `draft`, `schedule`, `now` (publishes immediately) or `update` (with existing `value[].id`). Always send it: a missing or unknown `type` is treated as `schedule`. Default to `draft` in code you write, unless the user asked for something else.
- `date` is UTC ISO 8601 and applies to every channel in the request. Channels that share a date belong in one request. Different dates need separate requests. With `schedule`, a date that has already passed publishes right away, so check the date before you send it.
- `settings` is an object of network fields. Use `{}` for networks without settings. Do not send `__type`.
- `value[0]` is the post and later entries are follow-ups. `content` is a small HTML subset: `p`, `br`, `strong`, `u`, `a`, `ul`, `li`, `h1`, `h2`, `h3`, `span`, `img`. Wrap lines in `<p>`.
- The response is `[{ "postId", "integration" }]`, plus `"approvalStatus": "IN_REVIEW"` on items held for approval. Preview: `https://app.postdelegate.com/p/POST_ID?share=true`.
- Drafts are only checked for empty content. `schedule` and `now` get the app's full checks: settings, media rules and length. So a draft can still need fixes before it is scheduled.
- If the workspace requires approval for API posts, the response item includes `"approvalStatus": "IN_REVIEW"` and the post waits in the Review inbox (approvals) until a teammate approves it. Do not resubmit.

## Rendering a Studio video

1. `GET /studio/templates` lists the templates, each with a `schema`: the JSON schema of the `spec`. Read it rather than hard-coding a shape, new templates appear by themselves.
2. Media are ids from `GET /media` or an upload, never URLs. A `path` in the spec is replaced with the stored one.
3. `POST /studio/renders` with `{ "template", "spec", "name"? }` returns `{ "id", "projectId" }`. For a template with `"captions": true`, send `captions.script` and leave `captions.words` out.

Video templates (`identifier`): `hook-over-clip`, `talking-head-captions`, `image-slideshow`, `before-after`, `top-n-list`, `quote-card` and `ai-ugc`. `carousel` makes 2 to 10 pictures instead, returned in order in `images`. For `ai-ugc`, write `script` (`hook`, `lines`, `cta`) yourself and leave `voiceover` at its default `false`: it renders with no AI key. `voiceover: true` needs the workspace's own OpenAI key, and `stills` need `voiceover: true` (refused otherwise). `music.assetId` must be a music already uploaded in Studio that no other project uses; music used by another project is refused, so the user uploads it again in Studio. There is no music upload or list API yet.
4. Poll `GET /studio/renders/:id` every few seconds until `status` is `completed`, `failed` or `cancelled`. On `completed`, `mediaId` and `path` are the new video. Post it with `POST /posts` (`image: [{ "id": mediaId, "path": path }]`), as a draft unless the user asked otherwise.

```bash
curl -X POST {{rest_base}}/studio/renders \
  -H "Authorization: $POSTDELEGATE_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{ "template": "hook-over-clip", "spec": { "input": { "mediaId": "MEDIA_ID" }, "trim": { "start": 4, "end": 19 }, "hook": { "text": "We shipped exports" } } }'
```

A render only creates media, never a post. Fair use: one render at a time per workspace with up to 3 waiting, 30 videos a day, 90 seconds per video, 10 videos in total on the trial. Reference: {{site}}/docs/api/studio.

## Networks you can connect today

{{networks}}

{{own_apps}} require your own developer apps. Reddit is for personal, non-commercial use. X bills your developer account for API use. Check the connected channels before offering to post.

Networks that support follow-ups include {{followup_names}}. Check the connected channel’s settings and permissions first. {{analytics_coverage}} Report a lifetime snapshot separately from gains in a date range.

## Errors and limits

| Status | Meaning |
| --- | --- |
| `401` | `No API Key found`, `Invalid API key`, `Invalid OAuth token` or `No subscription found`. `This credential is only valid for MCP.` means the key starts with `mca_`, a limited key for one assistant. Use it over MCP at `{{mcp_oauth}}`. Do not switch to the workspace API key, which has full access, unless the user asks you to |
| `400` | Validation failed. Post errors name the `provider`, or return a `message` array that gives the position of the entry, such as `posts.0`. Malformed bodies also return a `message` array |
| `402` | Plan limit reached (channels or posts). The body has a billing `url` |
| `404` | `Integration not found`, `Tool not found` or `Render not found` |
| `406` | Studio needs an active plan, or the trial's Studio videos are used |
| `429` | `POST /posts` is limited to 30 requests per workspace per hour. Back off and batch. `POST /studio/renders` is limited to 30 requests per workspace per hour, and Studio fair use limits also answer `429` with a readable `message` |

Read `message` or `msg`. Don't retry a `400` unchanged. When a `429` has a `Retry-After` header, retry only after that many seconds. A Studio fair use `429` has no such header, so read its `message` and try later. For publish events, use webhooks ({{site}}/docs/webhooks) instead of polling.

## Rules for agents

{{safety}}
- In code, make destructive calls (`now`, `DELETE`) explicit and opt-in. Never hide them behind defaults or tests that hit the live API.


## Results to reviewed drafts

Use resultsToReviewedDraftsTool for the workflow. Choose a bounded recent period (at most 90 days), explicit timezone and UTC dates. Cite actual permitted post IDs, metric names/values, periods and observation times. Qualify stale/weak samples. With no usable history, say so and propose labeled experiments; do not invent winners, causal growth or revenue.

Read integrationSchema, propose next week's channel-specific text/media/thread/schedule, then use postPreflightTool on that input. INVALID needs correction; UNKNOWN remains unresolved, including live credential readiness, media and unmaterialized short links. Preflight saves nothing and is not publication authority.

Use createPostForReviewTool and report real draft IDs/preview URLs plus IN_REVIEW receipts. If a draft was saved without review submission, use sendPostForReviewTool on that ID; never recreate it or substitute schedule-now. Human approval must match the revision. Analyst reads/checks only; Draft-only cannot edit/review queued content, cancel/resume or publish. Publisher still follows workspace approval/channel/daily-limit policy and never approves.

For cancellation prefer postUnscheduleTool over deletion. For recovery use postResumeTool only as returned: BLOCKED/OUTCOME_UNKNOWN means no retry, never delete/recreate to evade it. A missing receipt, ERROR, timeout or worker restart does not prove unpublished. Confirmed published segments stay intact. Unsupported provider reconciliation remains blocked. Credential revoke/expiry does not implicitly unschedule accepted approved workspace jobs. Generation of media is optional; never claim reviewed/queued means live.

New per-agent credentials receive UNKNOWN for live channel analytics without refresh or provider mutation. Use permitted cached metrics/top posts/best-time history instead; never invent a live value. Legacy workspace keys/OAuth keep their existing live-read behavior.
