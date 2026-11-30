// Directory listings shown in the site-wide footer (muted text, plus tiny official
// Launchpadly and Dang.ai badges) and as official badge artwork on /press.
//
// Each `href` is the listing URL we already published — do not change them.
// Do not add rel="nofollow". Large official image badges live on /press. Two stay
// on the homepage footer as well, rendered small, until those listings are approved:
// Launchpadly (official embed with `?ref=badge` and the official image URL; they
// have already verified the badge on the homepage) and Dang.ai (their automatic
// check looks for dang-verified-light.png on the homepage, so the official
// assets.dang.ai image and dang.ai link stay in the footer). Other directory
// badges are on /press only. Neither directory requires the badge on the homepage
// exclusively once approved.
//
// PitchWall, Peerlist, Future Tools, Tech in Asia, Wellfound and G2 stay omitted
// until a public product listing is confirmed.
export interface FeaturedListing {
  name: string;
  href: string;
  /** target/rel (and Launchpadly data attrs) on text links. Official badgeHtml is used as given. */
  linkRel?: string;
  /** Official directory badge snippet for /press. Launchpadly and Dang.ai also render this (small) in the footer. */
  badgeHtml?: string;
  /** When true, the footer renders badgeHtml instead of a text label. */
  footerBadge?: boolean;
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
    footerBadge: true,
    badgeHtml: '<a href="https://launchpadly.co/startup/postdelegate?ref=badge" target="_blank" rel="noopener noreferrer" data-launchpadly-badge="postdelegate" data-launchpadly-badge-variant="listed-on"><img src="https://launchpadly.co/embed/badges/startup/postdelegate.svg?variant=listed-on" alt="Launchpadly Startup Directory" width="260" height="48" /></a>',
  },
  {
    name: 'Dang.ai',
    href: 'https://dang.ai',
    linkRel: 'noopener',
    footerBadge: true,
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
