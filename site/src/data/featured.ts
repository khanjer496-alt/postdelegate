// "Featured on" badges in the footer of every page. Each `html` is the directory's own snippet
// when they provide one, pasted as given: some listings stay listed only while their badge is
// in the server-rendered HTML, with a followed link. Do not add rel="nofollow".
// Official image badges: Fazier, Launchpadly (required for the free listing), Dang.ai
// (required crawlable backlink to dang.ai) and SaaSHub. Text links are used where we have a
// live listing but no official badge artwork (Uneed, Glama, Indie Hackers).
// PitchWall, Peerlist, Future Tools, Tech in Asia, Wellfound and G2 are omitted until a
// public product listing is confirmed — do not display a "featured on" mark we cannot verify.
export interface FeaturedBadge { name: string; html: string }

export const FEATURED_ON: FeaturedBadge[] = [
  {
    name: 'Fazier',
    html: '<a href="https://fazier.com/launches/postdelegate" target="_blank"><img src="https://fazier.com/api/v1//public/badges/launch_badges.svg?badge_type=launched&theme=light" width=120 alt="Fazier badge" /></a>',
  },
  {
    name: 'Launchpadly',
    html: '<a href="https://launchpadly.co/startup/postdelegate?ref=badge" target="_blank" rel="noopener noreferrer" data-launchpadly-badge="postdelegate" data-launchpadly-badge-variant="listed-on"><img src="https://launchpadly.co/embed/badges/startup/postdelegate.svg?variant=listed-on" alt="Launchpadly Startup Directory" width="260" height="48" /></a>',
  },
  {
    name: 'Dang.ai',
    html: '<a href="https://dang.ai" target="_blank" rel="noopener"><img src="https://assets.dang.ai/badges/dang-verified-light.png" alt="Verified on DANG!" width="260" height="94" /></a>',
  },
  {
    name: 'SaaSHub',
    html: '<a href="https://www.saashub.com/postdelegate" target="_blank" rel="noopener"><img src="https://cdn-b.saashub.com/img/badges/approved-color.png?v=1" alt="Listed on SaaSHub" width="200" height="60" /></a>',
  },
  {
    name: 'Uneed',
    html: '<a href="https://www.uneed.best/tool/postdelegate" target="_blank" rel="noopener">Uneed</a>',
  },
  {
    name: 'Glama',
    html: '<a href="https://glama.ai/mcp/connectors/com.postdelegate/postdelegate" target="_blank" rel="noopener">Glama</a>',
  },
  {
    name: 'Indie Hackers',
    html: '<a href="https://www.indiehackers.com/product/postdelegate" target="_blank" rel="noopener">Indie Hackers</a>',
  },
];
