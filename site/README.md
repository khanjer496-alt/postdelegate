# PostDelegate marketing site

Astro static marketing site for https://postdelegate.com, maintained beside the Postiz application in this repository.

## Build and preview

Use Node.js 22 and pnpm. From this directory:

    pnpm install --frozen-lockfile
    pnpm run build
    node scripts/serve.mjs 4321
    node scripts/check-urls.mjs

Application source is offered on GitHub at https://github.com/khanjer496-alt/postdelegate-app (AGPL-3.0). The marketing site itself is not packaged for download.

## Deployment

Cloudflare Pages project postdelegate; production branch main; output dist. `wrangler pages deploy` also uploads functions/ (run from this directory, as scripts/deploy.sh does): functions/_middleware.ts runs on every page and reports crawler visits to our analytics, and functions/docs/_middleware.ts serves the Markdown versions of the docs and, through functions/guides/_middleware.ts, of the guides. public/_routes.json leaves out the static files, which stay free and unmetered; every page request counts as a Functions request, and by default Pages fails open to the static files if that quota runs out (check the project's Functions settings). Preview locally with `npx wrangler@4 pages dev dist`; scripts/serve.mjs does not run Functions. Upload a preview branch first and inspect desktop/mobile and interactions. Deploy the same tested build to main only after checks pass. The existing application/VPS stack is independent of this static deployment.

## Documentation

The documentation lives at /docs. Pages are Markdown files in src/pages/docs (rendered by src/layouts/DocsLayout.astro, which builds the on-page contents list from the headings); the sidebar, docs home, previous/next links, llms.txt and llms-full.txt all read the page list in src/data/docs.ts, so add a new page to both. llms-full.txt holds the text of every docs page. llms.txt lists only the pages an assistant needs first, so add a page to the list in src/pages/llms.txt.ts when it belongs there. Technical statements (endpoints, fields, limits, tool names) were written from the application code in apps/backend and libraries/nestjs-libraries; re-check them against the code when that code changes. node scripts/check-urls.mjs checks internal links and anchors, including the docs.

Every docs page and every guide written in Markdown (src/pages/guides/*.md) also has a Markdown version for AI agents at its URL plus .md (/docs.md for the docs home), built by src/data/docs-markdown.ts from the page's own Markdown source. The guides index and the character limits guide have none and always return HTML. The two .astro docs pages (the docs home and Agent files) are written out in that file, so update it when you change them. A request for a docs page or a guide that sends Accept: text/markdown gets the Markdown version from the middleware above; browsers get HTML. llms.txt links to the Markdown versions.

/.well-known/agent-skills/index.json tells agent tools where our SKILL.md is, with the SHA-256 digest of the file. The build computes both from src/data/agent-files.ts, and public/_headers gives them the same short cache so that they do not disagree for long after a change. public/_redirects sends /.well-known/mcp.json and /.well-known/mcp/server-card.json to the MCP server card on app.postdelegate.com.

src/data/lastmod.ts holds the date each page last really changed. The sitemap uses it, and so do the visible date and the dateModified of guides, docs and alternatives pages (a guide or an alternatives page shows the date in its own data when that is later). When you change what a page says, add its path there with the release date.

## Design and content

The page structure, typography, monochrome shell, pill controls, colourful feature panels and channel layout follow the current Postiz website as a visual reference. PostDelegate keeps its own identity, original copy, original interface illustrations and a real screenshot of the current branded app. It does not reuse Postiz testimonials, awards, customer photos or website artwork.

Current product facts refer to the live PostDelegate deployment. Paid plans and the 7-day trial are live; further social connections, AI and agent workflows open in stages. Do not replace these disclosures with unverified launch claims.

The application is based on Postiz under AGPL-3.0; see https://github.com/khanjer496-alt/postdelegate-app. The marketing site is not distributed under AGPL-3.0. Plus Jakarta Sans is redistributed with its SIL Open Font License in public/fonts/OFL.txt. Network glyphs are generated from Simple Icons (CC0); names/logos identify their respective services and imply no endorsement.
