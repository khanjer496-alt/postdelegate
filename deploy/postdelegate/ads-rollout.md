# Rolling out Ads (boost Facebook and Instagram posts)

The Ads page lets an organization admin boost a published Facebook Page post,
or an Instagram post through the Facebook Page it is linked to, with the
customer's own Meta ad account. Meta bills that ad account directly;
PostDelegate never charges for ads and never handles that money. It also lists
each boost's status, spend, impressions, reach and clicks, with Pause and
Resume.

The Ads page and ad API are disabled by default. Workspace erasure still
references the ad tables. Apply the additive schema before running the new
application even when all feature switches are off.

## 1. Back up

Record the current production and staging image digests and source revisions.
Keep the production backup from `backup-postiz`, verify its checksums, and
back up staging separately. Preserve the installed policy and settings.

## 2. Preview the schema

Compare each environment with the reviewed release using the pinned Prisma
CLI in the release environment. Keep database connection strings in its
environment and out of the shell transcript.

```sh
schema=libraries/nestjs-libraries/src/database/prisma/schema.prisma
pnpm exec prisma migrate diff --from-schema-datasource "$schema" --to-schema-datamodel "$schema" --script
```

For an upgrade from the December 12 release, expect new DirectMessage,
AdAccountLink and AdBoost tables with their indexes and foreign keys.
Existing tables gain only nullable Integration.messagingConnectedAt,
Integration.messagingGeneration and Post.publishedMediaCount fields.
If an environment already has part of this schema, review that smaller
diff separately. Stop on unexpected changes or possible data loss.
Never force a destructive schema update.

## 3. Stage with switches off

Keep `PD_FF_ADS`, `PD_FF_ENGAGEMENT`, `PD_FF_MESSAGES` and
`PD_FF_WHATSAPP` unset. Confirm the old app can restart with the additive
schema as described under rollback. Release staging first. Verify its schema
matches, the private routes are unavailable, and an authenticated workspace
can still use the calendar, media and analytics. Promote the exact tested
image. Recheck the orchestrator and Temporal worker after the swap.

## 4. Settings (`/etc/postiz/runtime.env`)

| Setting | Value | What it does |
|---|---|---|
| `FACEBOOK_OPTIONAL_SCOPES` | add `ads_management,ads_read,pages_manage_ads` (and `business_management` to find Pages of business portfolios; `instagram_basic` to boost Instagram posts) | The only place the ads permissions are asked. Channels connected before must reconnect to grant them. Until Meta App Review approves them, only app roles (admins, developers, testers) can grant them. |
| `PD_FF_ADS` | unset, `optin` or `on` | `optin` opens Ads only to the organizations listed in `PD_FF_ADS_ORGS`; the opt-in cookie alone never opens the money endpoints. `on` opens it to every organization. |
| `PD_FF_ADS_ORGS` | organization ids, comma or space separated | Used with `optin`. Start with our own test organization and the App Review test account. |
| `OWNER_ALERT_EMAILS` | owner addresses, comma separated (already set for the #247 owner alerts) | Where a boost that could not be paused before a removal is emailed. Needs the email provider too. Unset sends nothing, and the log line is then the only record. |
| `ADS_MAX_DAILY_MULTIPLE` | default `1000` | The highest daily budget PostDelegate accepts, as a multiple of the ad account's Meta minimum (about $1,000 a day on a $1 minimum). Above it the customer is sent to Meta Ads Manager. |

Restart the `postiz` container after changing the file.

Rollout order:

1. `PD_FF_ADS=optin`, `PD_FF_ADS_ORGS=<our test org>`, ads scopes in
   `FACEBOOK_OPTIONAL_SCOPES`. Reconnect our Facebook Page, link a Meta
   sandbox ad account (Meta for Developers, Marketing API, Tools), boost a
   post, pause it, resume it, delete the channel and check the boost is
   paused in Ads Manager. Never boost with a real ad account while testing.
2. Record the App Review screencasts with that organization.
3. After Meta grants Advanced Access: `PD_FF_ADS=on`.

## 5. Watch

Every Meta call has a 20 second timeout, and a boost has 90 seconds in all;
nothing is created with less than 20 seconds left. A boost is created
paused, its ids are saved, and only then is it turned on, at the latest 105
seconds after it was confirmed. Removing a channel, an account or an
organization first marks its open boosts with its own time
(`stopRequestedAt`, also over an earlier removal's), so a boost request still
running stops instead of turning on, then pauses every boost it marked within
30 seconds in all, whatever `pausedAt` says (a boost may have been resumed in
Meta Ads Manager, for example after the channel was reconnected). An
organization removal pauses its boosts once, not again for each channel. A
pause that failed leaves `pausedAt` empty; the next removal in the
organization retries it. When the removal does not happen (refused, or it
failed after the pause), its marker is cleared and the boosts may be resumed
from the Ads page; a boost whose channel is already deleted stays stopped.
`pausedAt` is otherwise only what the Ads view shows. These need a person:

- A row with status `uncertain`, and the log lines `ads: boost could not be
  saved or stopped` or `ads: boost outcome not saved`: a campaign exists that
  could not be stopped or saved. The campaign id is on the row (`campaignId`)
  or in the log. Pause it, or Discard it (stops it on Meta and frees the
  post), from the Ads page, or stop it in Meta Ads Manager.
- The owner alert email "Ad boost not paused: campaign ..." and the log line
  `ads: live boost not paused before removal {...}`: a channel, an
  organization or an account was deleted, and this campaign could not be
  paused first. Both hold the organization, ad account, campaign, maximum
  total and end date. The email goes to `OWNER_ALERT_EMAILS` past the hourly
  alert cap, once per failed boost (a retry that fails again is only logged).
  For an erased organization it is the only record left: pause the campaign
  in Meta Ads Manager (the customer's account, so ask them or their Meta
  support).
- A customer whose channel is gone and who discards a boost with a campaign
  gets the campaign name and id to pause in Meta Ads Manager themselves.

Use the scoped Prisma client in a restricted operator session to review
campaigns that may still spend. Verify status in the original ad account.
Do not send campaign data or credentials to public logs.

```ts
const campaigns = await prisma.adBoost.findMany({
  where: {
    organizationId,
    campaignId: { not: null },
    endTime: { gt: new Date() },
    status: { in: ['creating', 'ready', 'created', 'uncertain'] },
  },
  select: {
    campaignId: true, adAccountId: true, status: true, maxTotal: true,
    currency: true, endTime: true, pausedAt: true, stopRequestedAt: true,
  },
});
const needsFollowup = campaigns.filter(row => row.stopRequestedAt && !row.pausedAt);
```

## 6. Rollback without removing data

Check outstanding campaigns and pause them before switching off ad access.
Turning off the flag or rolling back the app does not stop spending on Meta.
Check every unconfirmed pause in Ads Manager.

The previous app runs Prisma synchronization at startup. Before an upgrade,
prepare a separate rollback image from the last healthy binary with the
**new additive schema** at the same schema path. Verify the schema checksum,
keep its original compiled client and test that it starts with the upgraded
schema in staging. Preserve all tables, inbox records and receipts on rollback.
Keep the original release and its source archive available. Recheck the
worker, health endpoints, database diff and privacy document after recovery.
