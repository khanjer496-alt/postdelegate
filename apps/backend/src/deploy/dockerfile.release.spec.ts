import { readFileSync } from 'fs';
import { join } from 'path';

// deploy/postdelegate/Dockerfile.release starts from the PINNED upstream image,
// whose node_modules belong to upstream's own release. It has to install this
// repo's package.json and pnpm-lock.yaml in their place: a version bumped here
// does not reach production otherwise - which is how the @sentry security
// upgrade nearly shipped as a no-op. This spec is what notices when a library
// is added by hand again or a manifest is missing from the install.

const root = join(__dirname, '..', '..', '..', '..');
const read = (...path: string[]) => readFileSync(join(root, ...path), 'utf8');

// one entry per instruction, without the comments
const steps = read('deploy', 'postdelegate', 'Dockerfile.release')
  .replace(/^#.*\n/gm, '')
  .replace(/\\\n\s*/g, '')
  .split('\n')
  .filter(Boolean);
const install = steps.findIndex((step) => step.includes('pnpm install'));

// every workspace project the lockfile was written for
const projects = [
  ...read('pnpm-lock.yaml').matchAll(/^ {2}((?:apps|libraries)\/[\w-]+):/gm),
].map(([, name]) => name);

describe('the release image libraries', () => {
  it('come from a frozen install that replaces the ones of the pinned image', () => {
    expect(steps[install]).toMatch(
      /^RUN rm -rf \/app\/node_modules .*&& pnpm install --frozen-lockfile /
    );
  });

  // besides the scripts of package.json, no other command of a package manager
  it('are not added by hand', () => {
    const commands = steps
      .filter((step) => step.startsWith('RUN'))
      .flatMap((step) => step.match(/\b(npm|npx|pnpm|yarn)\b[^&|;)]*/g) || [])
      .map((command) => command.trim())
      .filter((command) => !/ run /.test(command));

    expect(commands).toEqual([
      'pnpm install --frozen-lockfile --ignore-scripts',
      'pnpm store path',
    ]);
  });

  // the pinned image holds the manifests of its own release in these places, and
  // sources copied this early would have every release install all libraries again
  it('are installed with the manifests of the lockfile in place and nothing else', () => {
    const copied = steps
      .slice(0, install)
      .filter((step) => /^(COPY|ADD) (?!deploy\/)/.test(step));

    expect(copied.sort()).toEqual(
      [
        'COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc /app/',
        ...projects.map((name) => `COPY ${name}/package.json /app/${name}/`),
      ].sort()
    );
  });
});
