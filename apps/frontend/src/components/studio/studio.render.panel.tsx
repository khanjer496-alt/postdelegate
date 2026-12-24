'use client';

import { ReportButton } from '@gitroom/frontend/components/content-reports/report.button';

import React, { FC, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import { zipSync } from 'fflate';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { useVariables } from '@gitroom/react/helpers/variable.context';
import { useModals } from '@gitroom/frontend/components/layout/new-modal';
import { fromUtc } from '@gitroom/frontend/components/layout/set.timezone';
import { AddEditModal } from '@gitroom/frontend/components/new-launch/add.edit.modal';
import { isPostingChannel } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.state';
import { useIntegrationList } from '@gitroom/frontend/components/launches/helpers/use.integration.list';
import {
  FINAL_RENDER_STATUSES,
  StudioRender,
  useStudioRender,
  useStudioUsage,
} from '@gitroom/frontend/components/studio/use.studio';
import { STUDIO_MAX_SECONDS } from '@gitroom/nestjs-libraries/dtos/studio/studio.clip.dto';

const localSlideFile = /^\d{4}\/\d{2}\/\d{2}\/[a-f0-9]+\.jpe?g$/i;
const bucketSlideFile = /^[a-z0-9]{10}\.jpe?g$/i;

function slideDownloadUrls(
  images: NonNullable<StudioRender['images']>,
  frontEndUrl: string,
  cloudflareUrl: string
) {
  const origin = window.location.origin;
  const app = new URL(frontEndUrl || origin, origin);
  const bucket = cloudflareUrl ? new URL(cloudflareUrl, origin) : undefined;
  const trimTrailingSlashes = (path: string) => path.replace(/\/+$/, '');
  const uploadPrefix = trimTrailingSlashes(app.pathname) + '/uploads/';
  const bucketPrefix = bucket ? trimTrailingSlashes(bucket.pathname) + '/' : '';

  return images.map(({ path }) => {
    const url = new URL(path, origin);
    const pathname = url.pathname.replace(/\/{2,}/g, '/');
    const isLocal =
      url.origin === app.origin &&
      pathname.startsWith(uploadPrefix) &&
      localSlideFile.test(pathname.slice(uploadPrefix.length));
    const isBucket =
      url.origin === bucket?.origin &&
      pathname.startsWith(bucketPrefix) &&
      bucketSlideFile.test(pathname.slice(bucketPrefix.length));

    if (
      (url.protocol !== 'https:' && url.protocol !== 'http:') ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      (!isLocal && !isBucket)
    ) {
      throw new Error('Invalid slide URL');
    }
    return url.href;
  });
}

// Opens the composer with the rendered video attached, like turning an idea
// into a post
const useOpenComposer = () => {
  const t = useT();
  const fetch = useFetch();
  const modal = useModals();
  const toaster = useToaster();
  const { data: channels } = useIntegrationList();
  const integrations = useMemo(() => channels?.filter(isPostingChannel), [channels]);

  const open = useCallback(
    async (render: StudioRender, content = '') => {
      if (!integrations?.length) {
        toaster.show(
          t(
            'studio_no_channels',
            'Connect a channel in the calendar first, then post this video.'
          ),
          'warning'
        );
        return;
      }
      const date = (await (await fetch('/posts/find-slot')).json()).date;
      modal.openModal({
        id: 'add-edit-modal',
        closeOnClickOutside: false,
        removeLayout: true,
        closeOnEscape: false,
        withCloseButton: false,
        askClose: true,
        fullScreen: true,
        classNames: {
          modal: 'w-[100%] max-w-[1400px] text-textColor',
        },
        children: (
          <AddEditModal
            allIntegrations={integrations.map((p: any) => ({ ...p }))}
            integrations={integrations}
            reopenModal={() => open(render, content)}
            mutate={() => {}}
            date={fromUtc(date)}
            onlyValues={[
              {
                content,
                // the pictures of a carousel all go in the one post, in order
                image: render.images?.length
                  ? render.images.map((image) => ({
                      id: image.id,
                      path: image.path,
                    }))
                  : [
                      {
                        id: render.mediaId!,
                        path: render.path!,
                        ...(render.thumbnail
                          ? {
                              thumbnail: render.thumbnail,
                              thumbnailTimestamp: 0,
                            }
                          : {}),
                      },
                    ],
              },
            ]}
          />
        ),
        size: '80%',
        title: ``,
      });
    },
    [integrations, modal, t]
  );

  return open;
};

const useStatusLabel = () => {
  const t = useT();
  return (render: StudioRender) =>
    ({
      queued: t('studio_status_queued', 'Waiting for its turn…'),
      generating: t(
        'studio_status_generating',
        'Your AI is making the voice and stills…'
      ),
      rendering: t('studio_status_rendering', 'Rendering…'),
      uploading: t('studio_status_uploading', 'Saving to your media library…'),
      completed: t('studio_status_completed', 'Ready'),
      failed: t('studio_status_failed', 'Failed'),
      cancelled: t('studio_status_cancelled', 'Cancelled'),
    }[render.status]);
};

// What is left of the fair use, in a sentence
export const StudioUsageNote: FC = () => {
  const t = useT();
  const { data: usage } = useStudioUsage();
  if (!usage) {
    return null;
  }

  return (
    <div className="text-[12px] text-textItemBlur leading-[1.5]">
      {!usage.subscribed && (
        <div className="text-textColor font-[600] mb-[2px]">
          {t(
            'studio_needs_plan',
            'Studio needs an active plan. Pick one in Billing to render videos.'
          )}
        </div>
      )}
      {usage.trial && (
        <div className="text-textColor font-[600] mb-[2px]">
          {t('studio_trial_left', '{{left}} of {{total}} trial videos left', {
            left: Math.max(0, usage.trialRenders - usage.trialUsed),
            total: usage.trialRenders,
          })}
        </div>
      )}
      {t(
        'studio_fair_use',
        'Fair use: one video at a time, up to {{day}} videos a day, {{seconds}} seconds each. {{used}} rendered in the last 24 hours.',
        {
          day: usage.maxPerDay,
          seconds: usage.maxSeconds,
          used: usage.usedToday,
        }
      )}
    </div>
  );
};

export const StudioRenderPanel: FC<{
  projectId: string;
  latest?: StudioRender;
  // what is still needed before a render, nothing when it can start
  missing?: string;
  tooLong: boolean;
  save: () => Promise<boolean>;
  onRendered: () => void;
  // the text the composer opens with (the post text of an AI script)
  content?: string;
  // what the template makes, a video unless it is pictures
  output?: 'video' | 'images';
  reportAiOutput?: boolean;
}> = ({
  projectId,
  latest,
  missing,
  tooLong,
  save,
  onRendered,
  content,
  output = 'video',
  reportAiOutput,
}) => {
  const t = useT();
  const fetch = useFetch();
  const toaster = useToaster();
  const { frontEndUrl, cloudflareUrl } = useVariables();
  const statusLabel = useStatusLabel();
  const openComposer = useOpenComposer();
  const { mutate: mutateUsage } = useStudioUsage();
  const [renderId, setRenderId] = useState(latest?.id);
  const [starting, setStarting] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const { data: render, mutate } = useStudioRender(renderId);
  const active = !!render && !FINAL_RENDER_STATUSES.includes(render.status);

  useEffect(() => {
    setRenderId(latest?.id);
  }, [projectId]);

  // the media library and the project list learn about the new video once
  useEffect(() => {
    if (render?.status === 'completed') {
      onRendered();
      mutateUsage();
    }
  }, [render?.status]);

  const start = useCallback(async () => {
    if (missing) {
      return;
    }
    setStarting(true);
    try {
      if (!(await save())) {
        return;
      }
      const response = await fetch(`/studio/projects/${projectId}/render`, {
        method: 'POST',
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        toaster.show(
          typeof data?.message === 'string'
            ? data.message
            : Array.isArray(data?.message)
            ? data.message.join('. ')
            : t('studio_render_failed_start', 'The render could not start'),
          'warning'
        );
        return;
      }
      setRenderId(data.id);
      mutateUsage();
    } finally {
      setStarting(false);
    }
  }, [projectId, save, missing]);

  const cancel = useCallback(async () => {
    if (!render) {
      return;
    }
    await fetch(`/studio/renders/${render.id}/cancel`, { method: 'POST' });
    mutate();
  }, [render]);

  const downloadSlides = useCallback(async () => {
    if (
      render?.status !== 'completed' ||
      !render.images?.length ||
      downloading
    ) {
      return;
    }

    const request = new AbortController();
    setDownloading(true);
    try {
      const urls = slideDownloadUrls(render.images, frontEndUrl, cloudflareUrl);
      // Render outputs are already compressed JPEGs, so store the original bytes.
      const slides = await Promise.all(
        urls.map(async (path, index) => {
          // Same-origin uploads can sit behind the deployment's Basic Auth.
          // Browser credentials stay on the app origin.
          const response = await globalThis.fetch(path, {
            credentials: 'same-origin',
            redirect: 'error',
            signal: request.signal,
          });
          if (!response.ok) {
            throw new Error('Slide download failed');
          }
          const bytes = new Uint8Array(await response.arrayBuffer());
          if (bytes[0] !== 0xff || bytes[1] !== 0xd8) {
            throw new Error('Invalid slide image');
          }
          const number = String(index + 1).padStart(2, '0');
          return ['slide-' + number + '.jpg', bytes] as const;
        })
      );
      const archive = zipSync(Object.fromEntries(slides), { level: 0 });
      const url = URL.createObjectURL(
        new Blob([archive], { type: 'application/zip' })
      );
      const link = document.createElement('a');
      link.href = url;
      link.download = 'carousel-slides.zip';
      try {
        document.body.appendChild(link);
        link.click();
      } finally {
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } catch {
      request.abort();
      toaster.show(
        t(
          'studio_download_slides_failed',
          'Could not download the slides. Try again.'
        ),
        'warning'
      );
    } finally {
      setDownloading(false);
    }
  }, [cloudflareUrl, downloading, frontEndUrl, render, t, toaster]);

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <button
        type="button"
        disabled={!!missing || tooLong || active || starting}
        aria-describedby={missing ? `${projectId}-missing` : undefined}
        onClick={start}
        className={clsx(
          'min-h-11 rounded-[10px] px-4 py-2 text-[15px] font-semibold leading-snug disabled:opacity-50',
          render?.status === 'completed'
            ? 'border border-newTableBorder bg-btnSimple text-btnText hover:bg-boxHover'
            : 'bg-btnCta text-btnCtaText shadow-cta hover:bg-btnCtaHover disabled:hover:bg-btnCta'
        )}
      >
        {starting
          ? t('studio_starting', 'Starting…')
          : output === 'images'
          ? t('studio_render_images', 'Make the pictures')
          : t('studio_render', 'Render video')}
      </button>
      {!!missing && !active && (
        <div
          id={`${projectId}-missing`}
          className="text-[13px] text-textItemBlur"
        >
          {missing}
        </div>
      )}
      {tooLong && (
        <div className="text-[13px] text-red-400">
          {t(
            'studio_too_long',
            'Videos are {{seconds}} seconds at most. Trim the clip or speed it up.',
            { seconds: STUDIO_MAX_SECONDS }
          )}
        </div>
      )}
      <StudioUsageNote />

      {!!render && (
        <div className="flex min-w-0 flex-col gap-3 rounded-[10px] border border-newTableBorder bg-newBgColorInner p-3">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-sm">
            <span className="font-semibold" role="status">
              {statusLabel(render)}
            </span>
            {active && (
              <span className="tabular-nums text-textItemBlur">
                {render.progress}%
              </span>
            )}
          </div>
          {active && (
            <>
              <div
                className="h-[6px] rounded-full bg-newBgLineColor overflow-hidden"
                role="progressbar"
                aria-label={t('studio_render_progress', 'Render progress')}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={render.progress}
              >
                <div
                  className="h-full bg-btnCta transition-[width] motion-reduce:transition-none"
                  style={{ width: `${Math.max(3, render.progress)}%` }}
                />
              </div>
              <button
                type="button"
                onClick={cancel}
                className="min-h-11 rounded-lg bg-btnSimple px-3 py-2 text-sm text-btnText hover:bg-boxHover"
              >
                {t('studio_cancel', 'Cancel')}
              </button>
            </>
          )}
          {render.status === 'failed' && !!render.error && (
            <div className="text-[13px] text-red-400">{render.error}</div>
          )}
          {render.status === 'completed' && !!render.path && (
            <>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => openComposer(render, content)}
                  className="min-h-11 grow basis-40 rounded-lg bg-btnCta px-3 py-2 text-sm font-semibold leading-snug text-btnCtaText hover:bg-btnCtaHover"
                >
                  {t('studio_open_composer', 'Open in composer')}
                </button>
                {!!render.images?.length && (
                  <button
                    type="button"
                    disabled={downloading}
                    aria-busy={downloading}
                    onClick={downloadSlides}
                    className="min-h-11 grow basis-40 rounded-lg bg-btnSimple px-3 py-2 text-sm font-semibold leading-snug text-btnText hover:bg-boxHover disabled:opacity-50"
                  >
                    {downloading
                      ? t('studio_downloading_slides', 'Downloading…')
                      : t('studio_download_all_slides', 'Download all slides')}
                  </button>
                )}
                {reportAiOutput && <ReportButton targetType="AI_OUTPUT" source="STUDIO" />}
              </div>
              {render.images?.length ? (
                <ol
                  aria-label={t('studio_rendered_slides', 'Rendered slides')}
                  className="grid min-w-0 grid-flow-col auto-cols-[minmax(5.25rem,29%)] snap-x snap-proximity gap-2 overflow-x-auto overscroll-x-contain px-1 pb-2 pt-1"
                >
                  {render.images.map((image, index) => (
                    <li key={image.id} className="min-w-0 list-none snap-start">
                      <a
                        href={image.path}
                        target="_blank"
                        rel="noreferrer"
                        className="block rounded-[6px] overflow-hidden bg-newBgLineColor focus-visible:ring-2 focus-visible:ring-btnPrimary outline-none"
                      >
                        <img
                          src={image.path}
                          alt={t('studio_picture_n', 'Picture {{n}}', {
                            n: index + 1,
                          })}
                          loading="lazy"
                          className="w-full h-auto block"
                        />
                      </a>
                    </li>
                  ))}
                </ol>
              ) : (
                <video
                  src={render.path}
                  poster={render.thumbnail || undefined}
                  controls
                  playsInline
                  className="aspect-[9/16] w-full max-w-[200px] self-center rounded-lg bg-newBgLineColor"
                />
              )}
              <Link
                href="/media"
                className="flex min-h-11 items-center justify-center self-center px-2 text-center text-[13px] text-textItemBlur underline underline-offset-2 hover:text-textColor"
              >
                {t('media_library', 'Media Library')}
              </Link>
            </>
          )}
        </div>
      )}
    </div>
  );
};
