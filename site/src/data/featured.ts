// Directory listings shown in the site-wide footer as a muted text row, and as
// official badge artwork on /press.
//
// Each `href` is the listing URL we already published — do not change them.
// Do not add rel="nofollow". The footer is text only (no images). Official
// Launchpadly and Dang.ai badge embeds live on /press, a permanent crawlable
// credits page linked from every footer. Launchpadly's free-tier rules allow a
// footer or a permanent credits block and do not require the homepage; keep the
// Launchpadly href exactly as `...?ref=badge`. Dang.ai's crawlable backlink to
// dang.ai is the text link in the footer plus the official badge on /press.
//
// PitchWall, Peerlist, Future Tools, Tech in Asia, Wellfound and G2 stay omitted
// until a public product listing is confirmed.
export interface FeaturedListing {
  name: string;
  href: string;
  /** target/rel on footer text links. Official badgeHtml is used as given on /press. */
  linkRel?: string;
  /** Official directory badge snippet for /press only. */
  badgeHtml?: string;
}

export const FEATURED_ON: FeaturedListing[] = [
  {
    name: 'Fazier',
    href: 'https://fazier.com/launches/postdelegate',
    badgeHtml: '<a href="https://fazier.com/launches/postdelegate" target="_blank"><img src="https://fazier.com/api/v1//public/badges/launch_badges.svg?badge_type=launched&theme=light" width=120 alt="Fazier badge" /></a>',
  },
  {
    name: 'Launchpadly',
    href: 'https://launchpadly.co/startup/postdelegate?ref=badge',
    linkRel: 'noopener noreferrer',
    badgeHtml: '<a href="https://launchpadly.co/startup/postdelegate?ref=badge" target="_blank" rel="noopener noreferrer" data-launchpadly-badge="postdelegate" data-launchpadly-badge-variant="listed-on"><img src="https://launchpadly.co/embed/badges/startup/postdelegate.svg?variant=listed-on" alt="Launchpadly Startup Directory" width="260" height="48" /></a>',
  },
  {
    name: 'Dang.ai',
    href: 'https://dang.ai',
    linkRel: 'noopener',
    badgeHtml: '<a href="https://dang.ai" target="_blank" rel="noopener"><img src="https://assets.dang.ai/badges/dang-verified-light.png" alt="Verified on DANG!" width="260" height="94" /></a>',
  },
  {
    name: 'SaaSHub',
    href: 'https://www.saashub.com/postdelegate',
    linkRel: 'noopener',
    badgeHtml: '<a href="https://www.saashub.com/postdelegate" target="_blank" rel="noopener"><img src="https://cdn-b.saashub.com/img/badges/approved-color.png?v=1" alt="Listed on SaaSHub" width="200" height="60" /></a>',
  },
  {
    name: 'Uneed',
    href: 'https://www.uneed.best/tool/postdelegate',
    linkRel: 'noopener',
  },
  {
    name: 'Glama',
    href: 'https://glama.ai/mcp/connectors/com.postdelegate/postdelegate',
    linkRel: 'noopener',
  },
  {
    name: 'Indie Hackers',
    href: 'https://www.indiehackers.com/product/postdelegate',
    linkRel: 'noopener',
  },
];
