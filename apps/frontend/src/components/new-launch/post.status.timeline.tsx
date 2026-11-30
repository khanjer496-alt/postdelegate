'use client';

import { useState } from 'react';
import useSWR from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { fromUtc } from '@gitroom/frontend/components/layout/set.timezone';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import type {
  PostStatusTimelineDto,
  ProviderPublicationStage,
} from '@gitroom/nestjs-libraries/dtos/posts/post.status.timeline.dto';

const WATCH_WINDOW_MS = 30 * 60 * 1000;

function usePostStatusTimeline(postId: string) {
  const fetch = useFetch();

  return useSWR<PostStatusTimelineDto>(
    `/posts/${encodeURIComponent(postId)}/status-timeline`,
    async (path: string) => {
      const response = await fetch(path);
      if (!response.ok) {
        throw new Error('Could not load post status');
      }
      return response.json();
    },
    {
      refreshInterval(latest) {
        if (
          latest?.state !== 'QUEUE' ||
          !latest.liveProgressAvailable ||
          !latest.scheduledFor
        ) {
          return 0;
        }

        const untilScheduled = Date.parse(latest.scheduledFor) - Date.now();
        if (untilScheduled > 0) {
          return Math.max(2000, Math.min(untilScheduled, 60_000));
        }
        return untilScheduled >= -WATCH_WINDOW_MS ? 5_000 : 0;
      },
    }
  );
}

function TimelineTime({ at }: { at: string }) {
  return (
    <time className="shrink-0 text-[12px] text-textItemBlur" dateTime={at}>
      {fromUtc(at).format('D MMM YYYY, HH:mm')}
    </time>
  );
}

function TimelineHistory({ postId }: { postId: string }) {
  const t = useT();
  const { data, error, mutate } = usePostStatusTimeline(postId);

  if (error && !data) {
    return (
      <div className="mt-[12px]" role="alert">
        {t('post_timeline_load_error', 'Could not load the post timeline.')}
        <button
          type="button"
          className="ms-[8px] underline"
          onClick={() => void mutate()}
        >
          {t('try_again', 'Try again')}
        </button>
      </div>
    );
  }
  if (!data) {
    return (
      <div className="mt-[12px]" role="status">
        {t('loading', 'Loading')}
      </div>
    );
  }

  const status = {
    DRAFT: t('draft', 'Draft'),
    QUEUE: t('scheduled', 'Scheduled'),
    ERROR: t('failed', 'Failed'),
    PUBLISHED: data.completionLabel || t('published', 'Published'),
  };

  const stageLabel: Record<ProviderPublicationStage, string> = {
    submitted: t('post_timeline_submitted', 'Accepted by TikTok'),
    uploading: t('post_timeline_uploading', 'Uploading media to TikTok'),
    downloading: t('post_timeline_downloading', 'TikTok is fetching the media'),
    inbox_delivered: t(
      'post_timeline_inbox_delivered',
      'Delivered to the TikTok inbox'
    ),
    published: t(
      'post_timeline_provider_published',
      'TikTok confirmed publication'
    ),
    publicly_available: t(
      'post_timeline_publicly_available',
      'Public on TikTok'
    ),
    refused: t('post_timeline_provider_refused', 'TikTok refused publication'),
  };
  const progressEvents = data.events.filter(
    (event) => event.kind === 'progress'
  );
  const latestProgress = progressEvents[progressEvents.length - 1];
  const activeStatus =
    data.state === 'QUEUE' && latestProgress?.kind === 'progress'
      ? stageLabel[latestProgress.stage]
      : status[data.state];

  return (
    <div className="mt-[12px] flex flex-col gap-[10px]">
      <div className="flex flex-wrap justify-between gap-x-[12px] gap-y-[4px] font-[600]">
        <span>{activeStatus}</span>
        {data.scheduledFor && <TimelineTime at={data.scheduledFor} />}
      </div>
      <ol className="ms-[5px] flex flex-col gap-[10px] border-s border-newTableBorder ps-[12px]">
        {data.events.map((event, index) => (
          <li key={`${event.kind}-${event.at}-${index}`}>
            <div className="flex flex-wrap justify-between gap-x-[12px] gap-y-[4px]">
              <span>
                {event.kind === 'created'
                  ? t('post_timeline_created', 'Post created')
                  : event.kind === 'completed'
                  ? status.PUBLISHED
                  : event.kind === 'progress'
                  ? stageLabel[event.stage]
                  : t('failed', 'Failed')}
              </span>
              {event.at && <TimelineTime at={event.at} />}
            </div>
            {event.kind === 'failed' && (
              <>
                {(event.message || !event.providerReason) && (
                  <p className="mt-[3px] text-textItemBlur">
                    {event.message ||
                      t(
                        'post_publish_error',
                        'An error occurred while publishing this post'
                      )}
                  </p>
                )}
                {event.providerReason && (
                  <p className="mt-[3px] break-words text-textItemBlur">
                    {t('post_timeline_provider_reason', 'Provider refusal')}{' '}
                    <code dir="ltr" className="font-mono break-all">
                      {event.providerReason}
                    </code>
                  </p>
                )}
              </>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}

export function PostStatusTimeline({ postId }: { postId: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);

  return (
    <details
      className="rounded-[10px] border border-newTableBorder p-[12px] text-[14px]"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary className="cursor-pointer font-[600]">
        {t('post_status_timeline', 'Post status timeline')}
      </summary>
      {open && <TimelineHistory postId={postId} />}
    </details>
  );
}
