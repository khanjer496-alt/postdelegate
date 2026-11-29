'use client';

import { useState } from 'react';
import useSWR from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { fromUtc } from '@gitroom/frontend/components/layout/set.timezone';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import type { PostStatusTimelineDto } from '@gitroom/nestjs-libraries/dtos/posts/post.status.timeline.dto';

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
    }
  );
}

function TimelineTime({ at }: { at: string }) {
  return (
    <time
      className="shrink-0 text-[12px] text-textItemBlur"
      dateTime={at}
    >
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
    return <div className="mt-[12px]" role="status">{t('loading', 'Loading')}</div>;
  }

  const status = {
    DRAFT: t('draft', 'Draft'),
    QUEUE: t('scheduled', 'Scheduled'),
    ERROR: t('failed', 'Failed'),
    PUBLISHED: data.completionLabel || t('published', 'Published'),
  };

  return (
    <div className="mt-[12px] flex flex-col gap-[10px]">
      <div className="flex flex-wrap justify-between gap-x-[12px] gap-y-[4px] font-[600]">
        <span>{status[data.state]}</span>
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
                  : t('failed', 'Failed')}
              </span>
              {event.at && <TimelineTime at={event.at} />}
            </div>
            {event.kind === 'failed' && (
              <>
                {(event.message || !event.providerReason) && (
                  <p className="mt-[3px] text-textItemBlur">
                    {event.message ||
                      t('post_publish_error', 'An error occurred while publishing this post')}
                  </p>
                )}
                {event.providerReason && (
                  <p className="mt-[3px] break-words text-textItemBlur">
                    {t('post_timeline_provider_reason', 'Provider refusal')}{' '}
                    <code dir="ltr" className="font-mono break-all">{event.providerReason}</code>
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
