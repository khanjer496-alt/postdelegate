# Landing page rework: design

Date: 2026-12-25 · Branch: `claude/landing-page-20261224` (from `origin/main` 24cb581b) · Approved by the owner in chat.

## Why

The homepage promises "autopilot", but the product's real strength is the opposite: the assistant drafts and a
person approves. It also sends a visitor through 13 links before the first message lands, repeats one screenshot,
shows features as icons, and is 13,486px tall on a phone, a third of it pricing.

The owner's aim is more sign-ups and better conversion. The page is judged on trial clicks per visitor.

## Who it is for

People who already use Claude or a similar assistant. Agencies that need client approval come second.

## Goals

1. Hero: "Your AI drafts the posts. You approve what goes out." with a working sample: one request to Claude,
   three drafts, and an Approve button that puts them on the calendar. After approval the sample offers the trial.
   The assistants' logos stand above the headline, as on the old page.
2. Your AI: use the subscription you already have, and a plain list of which plans can connect. On the owner's request
   (25 December) this part became short, 1,091px to about 500px on a phone, and an OpenAI key is only named as an option in
   pricing and the FAQ. The approval rule is in the sample and the FAQ.
3. Features: client approvals lead. Every feature has a readable picture.
4. Networks: all live networks in one compact block, with the TikTok limit said next to them.
5. Why switch: 10 channels with a team, PostDelegate Team against Buffer Team.
6. Pricing: shorter cards that fold on phones. "Pay now" stays on the pricing page.
7. A clearly shorter phone page (it came out 31% shorter: 9,305px instead of 13,486px), and body text of 15px or more in the FAQ and closing band.

## Non-goals

Prices, plans, colours, logo, dark look, page URLs, the page title and description, and the app itself.
The analytics goal names stay (`trial_clicked`, `demo_opened`, `approval_preview_clicked`, `sample_edit`,
`sample_approve`, `plan_clicked`, `pricing_viewed`), and so do the anchors `#features`, `#pricing`, `#channels`,
`#faq`, `#ai` and `#approval-preview`.

## Anti-goals

- Invented reviews, customer counts or results.
- A claim the product does not back. Approval of assistant posts is a setting, on by default in new workspaces.
  ChatGPT needs a Business, Enterprise or Edu plan to post. TikTok posts from an assistant finish in the TikTok inbox.
- Numbers typed into copy. Counts and prices come from `src/data`.

## Approaches

| | What it means | Trade-off |
| --- | --- | --- |
| Polish the current page | Fix sizes, links and spacing | Quick, but the message and the length stay |
| **Same look, new order and hero (chosen)** | New hero sample, six sections, shared parts get a compact mode | Needs new text in seven languages |
| New visual identity | New palette and type | Breaks from the app and the 540 other pages |

## How it is built

- `ApprovalPreview.astro` becomes the hero sample. It works without JavaScript as a static sample.
- `Pricing.astro` gets `compact`, as `NetworkGrid.astro` already has. The pricing page keeps its layout. Its Pro and
  Ultimate cards now also list the client PDF reports.
- `CtaBand.astro` gets `payNow`. The trial buttons carry a goal location: `hero`, `sample` and `cta_band`.
- `<details data-phone-fold open>` is open everywhere and closed on phones by one small script in `Base.astro`.
  Pricing cards and the footer's link groups use it. Without JavaScript everything stays open.
- `dateLocale` joins `numberLocale` in every locale file, so Arabic dates and weekday names are in Arabic.
- The fallback share image repeats the homepage headline, so it changes with it.

## ChatGPT logo

The owner chose OpenAI's official ChatGPT logo for the row above the headline. The file is OpenAI's own white
version, unchanged, with its clear space. OpenAI's brand page asks makers of plugins to use words, and asks for
permission for other uses (partnercomms@openai.com), so OpenAI may ask us to remove it. To do that, make the ChatGPT
entry of `heroAssistants` in `HomePage.astro` a plain name. The plans table uses words only.

## Check before merging

The page says the launch offer runs until 2026-12-31. A trial gets the discount when it turns into a paid plan, up to
a week later. If the Stripe code `LAUNCH30` or the coupon `LAUNCH30-3M` stops on December 31, trials started in the last days
miss it. Check both end dates in Stripe. If one is set, the code has to work until about January 5.
