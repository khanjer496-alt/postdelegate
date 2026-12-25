# Build PostDelegate

The release recipe is [Dockerfile.release](Dockerfile.release). It rebuilds the
NestJS backend, Temporal publishing orchestrator and Next.js frontend from this
source tree. It starts from the digest-pinned official Postiz v2.25.3 image,
replaces the libraries in it with a frozen install of this repository's
`package.json` and `pnpm-lock.yaml`, regenerates the Prisma client, and includes
the media tools, fonts and operator commands.

## Requirements

- Docker with BuildKit and access to GHCR, Debian package repositories and the
  npm registry.
- The complete source tree, including `apps/`, `libraries/`, `package.json`,
  `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `.npmrc`, `tsconfig.base.json`,
  `i18n.json` and `deploy/postdelegate/fonts/`.
- Enough memory for the Node build's 4 GiB heap plus Docker and other running
  services, and disk space for the base image and new layers.

Run from the source root, whether it is a Git checkout or an extracted source
archive. A host-side Node installation, dependency install or application
credential is not needed for this Docker build. To upgrade a library, change
`package.json` and the lockfile: the image installs exactly that lockfile, and
the recipe adds nothing by hand. Node, pnpm and pm2 come from the pinned image,
the Prisma CLI from the version in the `package.json` scripts.

The installed libraries are one layer of several GB. A release that changes a
manifest or the lockfile builds it again, so check the free disk space first.

## Build from a checkout or source archive

```sh
docker build --progress=plain \
  -f deploy/postdelegate/Dockerfile.release \
  --build-arg SOURCE_REVISION=local-source-build \
  -t postdelegate-postiz:local-source-build .
```

For a release from a Git checkout, record the exact revision in the image label
and use the tag expected by the staging release helper:

```sh
release_revision=$(git rev-parse HEAD)
release_tag=release-$(git rev-parse --short=8 HEAD)
docker build --progress=plain \
  -f deploy/postdelegate/Dockerfile.release \
  --build-arg SOURCE_REVISION="$release_revision" \
  -t "postdelegate-postiz:$release_tag" .
docker image inspect "postdelegate-postiz:$release_tag" \
  --format '{{index .Config.Labels "org.opencontainers.image.revision"}}'
```

The printed label must match `release_revision`. For a release built from an
archive, supply the revision associated with that archive instead of using Git;
the published deployment records its revision at `/source/REVISION`.

A successful build includes backend/orchestrator/frontend compilation and the
recipe's ffmpeg, ffprobe, encoder, filter and font checks. It does not establish
runtime health, authentication, publishing or billing. Follow [STAGING.md](STAGING.md)
and the [release runbook](README.md) for staging checks, backups, production
promotion, rollback and publishing the matching source archive.

The recipe's build-time URLs target `app.postdelegate.com`; adapt them for
another installation. Staging's documented startup wrapper rewrites the baked
frontend URL for its own host. Supply runtime secrets separately; never include
credential files in the build context or image.

`Dockerfile.branding` is the older frontend-only recipe: it keeps the libraries of
the pinned image and does not rebuild the backend or orchestrator. The
application's Source code offer includes the source, assets, license, dependency
declarations and release recipe needed for the full build. Ignored runtime
credentials and private backup/evidence files are excluded.
