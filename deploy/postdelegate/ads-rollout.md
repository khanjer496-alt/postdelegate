# Rolling out Ads (boost Facebook and Instagram posts)

The Ads page lets an organization admin boost a published Facebook Page post,
or an Instagram post through the Facebook Page it is linked to, with the
customer's own Meta ad account. Meta bills that ad account directly;
PostDelegate never charges for ads and never handles that money. It also lists
each boost's status, spend, impressions, reach and clicks, with Pause and
Resume.

Everything is behind `PD_FF_ADS`, off by default. With the flag off every
`/ads` route answers 404, the menu item is hidden, the channel delete dialog
does not list boosts, and nothing new runs when a channel or account is
deleted.

Two new tables, `AdAccountLink` and `AdBoost`. No existing column changes.

---

## 1. Back up

Take the usual database backup before the deploy (`backup-postiz`). Nothing
here is destructive.

## 2. Read the schema diff before `db push` runs it

The container entrypoint runs `prisma db push` on every start, without
`--accept-data-loss`. Read what it will run first:

```bash
npx prisma migrate diff --from-url "$DATABASE_URL" --to-schema-datamodel libraries/nestjs-libraries/src/database/prisma/schema.prisma --script
```

Expect only `CREATE TABLE "AdAccountLink"`, `CREATE TABLE "AdBoost"`, their
indexes (`AdAccountLink_integrationId_key`, `AdAccountLink_organizationId_idx`,
`AdBoost_openSlot_key`, `AdBoost_organizationId_idempotencyKey_key`,
`AdBoost_organizationId_integrationId_idx`, `AdBoost_integrationId_postId_idx`)
and four `ADD CONSTRAINT ... FOREIGN KEY` lines to `Organization` and
`Integration`. New, empty tables: no rewrite, no lock on existing rows.

Anything else in the output (a `DROP`, an `ALTER ... TYPE`, any `ALTER TABLE`
that is not one of those four foreign keys) means the branch is not what was
reviewed: stop.

## 3. Deploy with the flag off

Release as usual: staging first, then production, with `PD_FF_ADS` unset.
The release changes nothing a customer can see.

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

```sql
-- boosts that may still spend (pausedAt: PostDelegate paused them last,
-- the platform may say otherwise)
SELECT id, "organizationId", "adAccountId", "campaignId", status, "maxTotal", currency, "endTime", "pausedAt", "stopRequestedAt"
  FROM "AdBoost"
  WHERE "campaignId" IS NOT NULL AND "endTime" > now()
    AND status IN ('creating', 'ready', 'created', 'uncertain');

-- marked by a removal but not paused: the next removal retries them
SELECT id, "organizationId", "adAccountId", "campaignId", "endTime", "stopRequestedAt"
  FROM "AdBoost"
  WHERE "stopRequestedAt" IS NOT NULL AND "pausedAt" IS NULL
    AND "campaignId" IS NOT NULL AND "endTime" > now()
    AND status IN ('creating', 'ready', 'created', 'uncertain');
```

## 6. Rolling back

Turning ads off is the first step and needs no deploy: unset `PD_FF_ADS` and
restart. Running boosts keep running on Meta until their end date, at most
their confirmed total; the customer can still pause them in Meta Ads Manager.
With the flag unset, deleting a channel, an organization or an account no
longer pauses their boosts first: pause or export them (§5 query) before
turning the flag off.

To deploy the previous image, the two tables must go first: the previous
release does not know them, so its `prisma db push` wants to drop them,
refuses without `--accept-data-loss`, and the container does not start.

1. Export the boosts that may still spend (the query in §5) to a file kept
   with the backup, and pause each in Meta while the tokens still work. With
   the flag still on, the fastest way is the Pause button on the Ads page of
   each organization; otherwise the customer pauses them in Meta Ads Manager.
2. Export both tables:

   ```bash
   postiz-compose exec -T postgres pg_dump -U postiz -d postiz -t '"AdBoost"' -t '"AdAccountLink"' < /dev/null > ads-tables-$(date +%F).sql
   ```

3. Drop them, then deploy the previous image:

   ```sql
   DROP TABLE "AdBoost";
   DROP TABLE "AdAccountLink";
   ```

Nothing else references them. Rolling forward again recreates them empty;
the export from step 2 can be restored if the boosts must be listed again.
