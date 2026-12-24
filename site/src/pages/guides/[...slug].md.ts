import type { APIRoute, GetStaticPaths } from 'astro';
import { GUIDE_MARKDOWN, renderDocMarkdown, type DocMarkdown } from '../../data/docs-markdown';
// Markdown twin of every guide written in Markdown: /guides/<slug>.md.
export const getStaticPaths = (() => GUIDE_MARKDOWN
  .map((doc) => ({ params: { slug: doc.href.replace(/^\/guides\//, '') }, props: { doc } }))) satisfies GetStaticPaths;
export const GET: APIRoute<{ doc: DocMarkdown }> = ({ props }) => new Response(renderDocMarkdown(props.doc), { headers: { 'Content-Type': 'text/markdown; charset=utf-8' } });
