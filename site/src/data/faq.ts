import { API_POSTS_PER_HOUR } from './plans';
// Questions people ask before paying, shown on /pricing (with FAQPage schema). The home page has its own six in src/i18n.
// Every answer is checked against the docs: billing, approvals, API rate limits and the privacy policy.
export const BUYER_FAQ:{q:string;a:string}[]=[
 {q:'Will scheduled posts get less reach than posting by hand?',a:'PostDelegate publishes through each network’s own API or bot integration, the same route other schedulers use. Reach depends on your content, your timing and each network’s algorithm. No scheduler can promise reach, and we do not claim to change it either way.'},
 {q:'Is there a limit on posts?',a:'No. Every plan includes unlimited posts per month. The public API accepts up to '+API_POSTS_PER_HOUR+' post-creation requests per hour per workspace; see <a href="/docs/api#rate-limits">rate limits</a>.'},
 {q:'Can my clients approve posts?',a:'Yes. Share a client approval link and your client sees the post as it will look, then approves it or asks for changes, without creating an account. The post will not publish while it waits. See <a href="/docs/approvals">approvals</a>.'},
 {q:'Is my data safe?',a:'Connection tokens and the credentials you enter are encrypted at rest, the app and media host use HTTPS, and off-site backups are encrypted before they leave the server. Uploaded media is served from public links, so upload only what you intend to publish. Read the <a href="https://app.postdelegate.com/legal/privacy/">privacy policy</a>, the <a href="https://app.postdelegate.com/legal/dpa/">data processing addendum</a>, the list of <a href="https://app.postdelegate.com/legal/subprocessors/">sub-processors</a> and the <a href="/licenses">source code (AGPL-3.0)</a>.'},
];
