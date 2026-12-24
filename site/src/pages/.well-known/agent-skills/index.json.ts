import type { APIRoute } from 'astro';
import { createHash } from 'node:crypto';
import { SKILL_MD } from '../../../data/agent-files';
// Agent Skills index, for tools that look for a site's skills from its domain alone. The format is
// https://github.com/cloudflare/agent-skills-discovery-rfc, version 0.2.0 (a draft). Installers refuse
// a SKILL.md that does not match the digest, so public/_headers gives both files the same short cache.
const field = (name: string) => {
  const value = new RegExp(`^${name}:\\s*(.+)$`, 'm').exec(SKILL_MD)?.[1]?.trim();
  if (!value) throw new Error(`Missing ${name} in SKILL.md`);
  return value.replace(/^(['"])(.*)\1$/, '$2');
};
const description = field('description');
if (description.length > 1024) throw new Error(`The SKILL.md description has ${description.length} characters; the limit is 1024`);
export const GET: APIRoute = () => new Response(`${JSON.stringify({
  $schema: 'https://schemas.agentskills.io/discovery/0.2.0/schema.json',
  skills: [{
    name: field('name'),
    type: 'skill-md',
    description,
    url: '/agents/postdelegate/SKILL.md',
    digest: `sha256:${createHash('sha256').update(SKILL_MD, 'utf8').digest('hex')}`,
  }],
}, null, 2)}\n`, { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
