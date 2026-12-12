'use client';

import { useEffect, useState } from 'react';
import type { Post } from '@prisma/client';
import clsx from 'clsx';
import { useRefreshActivation } from '@gitroom/frontend/components/activation/activation.hooks';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { HandledResponseError } from '@gitroom/helpers/utils/custom.fetch.func';
import { stripHtmlValidation } from '@gitroom/helpers/utils/strip.html.validation';
import { Button } from '@gitroom/react/form/button';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { getTimezone } from '@gitroom/frontend/components/layout/set.timezone';
import {
  DRAFT_SPREAD_LIMIT,
  type DraftSpreadPreview,
  type DraftSpreadResult,
} from '@gitroom/nestjs-libraries/dtos/posts/draft.spread.dto';
import { useCalendar } from './calendar.context';

type SelectablePost = Pick<Post, 'id' | 'state' | 'approvalStatus' | 'content'> & {
  integration: { name?: string };
};

export const useDraftSpread = (
  requested?: { workspaceKey: string; drafts: DraftSpreadPreview[] }
) => {
  const fetch = useFetch();
  const refreshActivation = useRefreshActivation();
  const { listState, listPosts, reloadCalendarView } = useCalendar();
  const [selected, setSelected] = useState(
    () =>
      new Map<string, string>(
        requested?.drafts.map((draft) => [
          draft.id,
          [draft.channelName, draft.text].filter(Boolean).join(' · '),
        ])
      )
  );
  const [spreading, setSpreading] = useState(false);
  const [unconfirmed, setUnconfirmed] = useState(false);
  const [result, setResult] = useState<DraftSpreadResult[]>([]);
  const enabled = !!requested || listState === 'draft';

  useEffect(() => {
    if (!enabled) {
      setSelected(new Map());
      setUnconfirmed(false);
      setResult([]);
    }
  }, [enabled]);

  const submit = async () => {
    setSpreading(true);
    setUnconfirmed(false);
    setResult([]);
    try {
      const response = await fetch('/posts/spread-drafts', {
        method: 'POST',
        body: JSON.stringify({
          postIds: [...selected.keys()],
          timezone: getTimezone(),
          ...(requested ? { workspaceKey: requested.workspaceKey } : {}),
        }),
      });
      if (!response.ok) {
        throw new Error();
      }
      const { posts }: { posts: DraftSpreadResult[] } = await response.json();
      if (posts.some((post) => post.status !== 'skipped')) refreshActivation();
      setResult(posts);
      setSelected(
        new Map(
          posts.flatMap<[string, string]>((post) =>
            post.status === 'skipped' ? [[post.id, selected.get(post.id) || '']] : []
          )
        )
      );
    } catch (error) {
      setUnconfirmed(!(error instanceof HandledResponseError));
    } finally {
      reloadCalendarView();
      setSpreading(false);
    }
  };

  const select = (id: string, label: string, checked: boolean) =>
    setSelected((current) => {
      const next = new Map(current);
      if (checked) {
        next.set(id, label);
      } else {
        next.delete(id);
      }
      return next;
    });

  return {
    enabled,
    selected,
    spreading,
    unconfirmed,
    result,
    visible:
      enabled &&
      !!(requested?.drafts.length || listPosts.length || selected.size || result.length || unconfirmed),
    submit,
    select,
    clear: () => {
      setSelected(new Map());
      setResult([]);
    },
  };
};

type DraftSpread = ReturnType<typeof useDraftSpread>;

export const DraftSpreadCheckbox = ({
  spread,
  post,
}: {
  spread: DraftSpread;
  post: SelectablePost;
}) => {
  const t = useT();
  if (
    !spread.enabled ||
    post.state !== 'DRAFT' ||
    !['NONE', 'APPROVED'].includes(post.approvalStatus)
  ) {
    return null;
  }
  const caption = stripHtmlValidation('normal', post.content || '', true)
    .trim()
    .slice(0, 80);
  const label = [post.integration?.name, caption].filter(Boolean).join(' · ');
  const selected = spread.selected.has(post.id);

  return (
    <label className="inline-grid h-8 min-w-5 shrink-0 cursor-pointer place-items-center">
      <input
        type="checkbox"
        aria-label={t(
          'calendar_spread_row_label',
          'Select draft {{draft}} for scheduling',
          { draft: label }
        )}
        className="size-4"
        checked={selected}
        disabled={
          spread.spreading || (!selected && spread.selected.size >= DRAFT_SPREAD_LIMIT)
        }
        onChange={(event) =>
          spread.select(post.id, label, event.currentTarget.checked)
        }
      />
    </label>
  );
};

export const DraftSpreadToolbar = ({
  spread,
  className,
}: {
  spread: DraftSpread;
  className?: string;
}) => {
  const t = useT();
  if (!spread.visible) {
    return null;
  }
  const skipped = spread.result.filter((post) => post.status === 'skipped');

  return (
    <div
      className={clsx(
        'flex shrink-0 flex-col gap-2 rounded-lg border border-pdLine bg-pdSurface px-3 py-2 text-textColor',
        className
      )}
    >
      <div className="flex flex-wrap items-center gap-2">
        <Button
          className="rounded-md"
          disabled={!spread.selected.size || spread.spreading}
          loading={spread.spreading}
          onClick={spread.submit}
        >
          {t('calendar_spread_week', 'Spread across the week')}
        </Button>
        <span className="text-sm text-textItemBlur">
          {spread.selected.size
            ? t('calendar_spread_selected', '{{count}} selected', {
                count: spread.selected.size,
              })
            : t(
                'calendar_spread_select',
                'Select drafts to schedule over the next 7 days.'
              )}
        </span>
        {!!spread.selected.size && (
          <button
            type="button"
            className="rounded px-2 py-1 text-sm underline disabled:opacity-50"
            disabled={spread.spreading}
            onClick={spread.clear}
          >
            {t('calendar_spread_clear', 'Clear selection')}
          </button>
        )}
      </div>
      {spread.unconfirmed && (
        <p role="alert" className="text-sm">
          {t(
            'calendar_spread_unconfirmed',
            'Could not confirm the result. Check the calendar before trying again.'
          )}
        </p>
      )}
      {!!spread.result.length && (
        <div role="status" className="flex max-h-32 flex-col gap-1 overflow-auto text-sm">
          <p>
            {t(
              'calendar_spread_result',
              '{{scheduled}} scheduled, {{inReview}} sent for approval, {{skipped}} skipped.',
              {
                scheduled: spread.result.filter((post) => post.status === 'scheduled').length,
                inReview: spread.result.filter((post) => post.status === 'in_review').length,
                skipped: skipped.length,
              }
            )}
          </p>
          {!!skipped.length && (
            <ul className="list-disc ps-5">
              {skipped.map(({ id, message }) => (
                <li key={id}>
                  {spread.selected.get(id) && `${spread.selected.get(id)} · `}{message}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
};
