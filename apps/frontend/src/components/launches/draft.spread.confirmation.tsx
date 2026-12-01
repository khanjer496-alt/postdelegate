'use client';

import Link from 'next/link';
import useSWR from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { newDayjs } from '@gitroom/frontend/components/layout/set.timezone';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import type { DraftSpreadPreview } from '@gitroom/nestjs-libraries/dtos/posts/draft.spread.dto';
import { DraftSpreadToolbar, useDraftSpread } from './draft.spread';

const useDraftSpreadPreview = (workspaceKey: string, postIds: string[]) => {
  const fetch = useFetch();
  return useSWR(
    postIds.length ? ['/posts/spread-drafts/preview', workspaceKey, postIds] as const : null,
    async ([path, workspaceKey, postIds]): Promise<{
      drafts: DraftSpreadPreview[];
      workspaceMismatch?: boolean;
    }> => {
      const response = await fetch(path, {
        method: 'POST',
        body: JSON.stringify({ workspaceKey, postIds }),
      });
      if (!response.ok) {
        throw new Error('Could not load the selected drafts.');
      }
      return response.json();
    },
    { revalidateOnFocus: false, revalidateOnReconnect: false, shouldRetryOnError: false }
  );
};

const SelectedDrafts = ({ workspaceKey, drafts }: {
  workspaceKey: string;
  drafts: DraftSpreadPreview[];
}) => {
  const spread = useDraftSpread({ workspaceKey, drafts });
  return (
    <>
      <ul className="divide-y divide-pdLine rounded-lg border border-pdLine bg-pdSurface">
        {drafts.map((draft) => {
          const label = [draft.channelName, draft.text].filter(Boolean).join(' · ');
          const completed = spread.result.some(
            (post) => post.id === draft.id && post.status !== 'skipped'
          );
          return (
            <li key={draft.id}>
              <label className="flex min-h-11 items-center gap-3 px-4 py-3">
                <input
                  type="checkbox"
                  className="size-4 shrink-0"
                  checked={spread.selected.has(draft.id)}
                  disabled={spread.spreading || completed}
                  onChange={(event) => spread.select(draft.id, label, event.target.checked)}
                />
                <span className="min-w-0 break-words">
                  <span className="font-medium">{draft.channelName}</span>
                  <time dateTime={draft.publishDate} className="ms-2 text-sm text-textItemBlur">
                    {newDayjs(draft.publishDate).format('MMM D, HH:mm')}
                  </time>
                  {draft.text && <span className="block text-sm text-textItemBlur">{draft.text}</span>}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
      <DraftSpreadToolbar spread={spread} />
    </>
  );
};

export const DraftSpreadConfirmation = ({ workspaceKey, postIds }: {
  workspaceKey: string;
  postIds: string[];
}) => {
  const t = useT();
  const { data, error, isLoading } = useDraftSpreadPreview(workspaceKey, postIds);
  const unavailable = data && postIds.length - data.drafts.length;

  return (
    <section className="mx-auto flex w-full max-w-2xl flex-col gap-4 px-4 py-6">
      <Link href="/launches?display=list" className="w-fit text-sm underline">
        {t('calendar_back', 'Back to Calendar')}
      </Link>
      <h1 className="text-xl font-semibold">
        {t('calendar_spread_review', 'Confirm weekly draft scheduling')}
      </h1>
      {isLoading && <p role="status">{t('calendar_spread_loading', 'Loading selected drafts…')}</p>}
      {data?.workspaceMismatch ? (
        <p role="alert">
          {t('calendar_spread_workspace', 'Switch to the workspace that created this selection, then reopen the link.')}
        </p>
      ) : error || !postIds.length || (data && !data.drafts.length) ? (
        <p role="alert">
          {t('calendar_spread_not_available', 'This selection is unavailable. Choose your drafts again in Calendar.')}
        </p>
      ) : data && (
        <>
          <p className="text-sm text-textItemBlur">
            {t('calendar_spread_review_help', 'Review the selected drafts. Spreading chooses available posting times over the next seven days and applies your workspace’s approval rules.')}
          </p>
          {!!unavailable && (
            <p role="status" className="text-sm">
              {t('calendar_spread_preview_skipped', 'Unavailable drafts in this selection ({{count}})', { count: unavailable })}
            </p>
          )}
          <SelectedDrafts
            key={JSON.stringify([workspaceKey, postIds])}
            workspaceKey={workspaceKey}
            drafts={data.drafts}
          />
        </>
      )}
    </section>
  );
};
