'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { HandledResponseError } from '@gitroom/helpers/utils/custom.fetch.func';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import {
  useStudioAi,
  useStudioUsage,
} from '@gitroom/frontend/components/studio/use.studio';
import {
  CAROUSEL_BLUEPRINTS,
  carouselBlueprints,
  type CarouselBlueprint,
} from '@gitroom/nestjs-libraries/dtos/studio/carousel.blueprints';
import {
  CAROUSEL_BRIEF_CHARS,
  CAROUSEL_MIN_SLIDES,
} from '@gitroom/nestjs-libraries/dtos/studio/carousel.limits';

const MAX_DRAFTS = 10;
const CONCURRENT_DRAFTS = 2;

type Draft = {
  blueprint: CarouselBlueprint;
  name: string;
  id?: string;
  status: 'queued' | 'creating' | 'writing' | 'ready' | 'failed' | 'skipped';
  failedStep?: 'create' | 'save' | 'write';
};

type StopReason = 'requested' | 'limited' | 'workspace' | 'plan';

type BatchRun = {
  controller: AbortController;
  stopReason?: StopReason;
};

export function StudioCarouselBatch({
  onChanged,
  onOpenDraft,
  onClose,
}: {
  onChanged: () => void;
  onOpenDraft: (id: string) => void;
  onClose: () => void;
}) {
  const t = useT();
  const fetch = useFetch();
  const user = useUser();
  const workspaceId = user?.orgId;
  const { data: ai } = useStudioAi();
  const {
    data: usage,
    error: usageError,
    isValidating: checkingPlan,
    mutate: revalidateUsage,
  } = useStudioUsage();
  const eligible = usage?.subscribed === true && !usageError && !checkingPlan;
  const connected = !!ai?.connected || !!user?.aiAvailable;
  const briefId = useId();
  const countId = useId();
  const [brief, setBrief] = useState('');
  const [count, setCount] = useState(3);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [running, setRunning] = useState(false);
  const [stopReason, setStopReason] = useState<StopReason>();
  const active = useRef<BatchRun | null>(null);

  // A request can finish on the server after the browser leaves this dialog.
  // The closed dialog must not start another request in that case.
  useEffect(() => () => active.current?.controller.abort(), []);

  const generate = async (event: React.FormEvent) => {
    event.preventDefault();
    const topic = brief.trim();
    if (
      active.current ||
      !connected ||
      !eligible ||
      !workspaceId ||
      topic.length < 3 ||
      topic.length > CAROUSEL_BRIEF_CHARS ||
      !Number.isInteger(count) ||
      count < 1 ||
      count > MAX_DRAFTS
    ) {
      return;
    }

    const run: BatchRun = { controller: new AbortController() };
    const { signal } = run.controller;
    const planned: Draft[] = carouselBlueprints
      .slice(0, count)
      .map((blueprint) => ({
        blueprint,
        name: (
          CAROUSEL_BLUEPRINTS[blueprint].name +
          ' — ' +
          topic.replace(/\s+/g, ' ')
        ).slice(0, 100),
        status: 'queued',
      }));
    active.current = run;
    setDrafts(planned);
    setStopReason(undefined);
    setRunning(true);

    const update = (blueprint: CarouselBlueprint, patch: Partial<Draft>) => {
      if (!signal.aborted) {
        setDrafts((rows) =>
          rows.map((row) =>
            row.blueprint === blueprint ? { ...row, ...patch } : row
          )
        );
      }
    };

    const stopPending = (reason: Exclude<StopReason, 'requested'>) => {
      if (
        signal.aborted ||
        run.stopReason === 'plan' ||
        (run.stopReason && reason !== 'plan')
      ) {
        return;
      }
      run.stopReason = reason;
      setStopReason(reason);
      if (reason === 'plan') {
        void revalidateUsage().catch(() => undefined);
      }
    };

    const request = async (path: string, options: RequestInit) => {
      signal.throwIfAborted();
      const response = await fetch(path, { ...options, signal });
      if (!response.ok) {
        if (response.status === 402 || response.status === 406) {
          stopPending('plan');
        } else if (response.status === 429) {
          stopPending('limited');
        } else if (path === '/studio/projects' && response.status === 409) {
          stopPending('workspace');
        }
        throw new Error('Studio request failed');
      }
      return response;
    };

    const generateDraft = async ({ blueprint, name }: Draft) => {
      let step: Draft['failedStep'] = 'create';
      update(blueprint, { status: 'creating' });
      try {
        const created = await request('/studio/projects', {
          method: 'POST',
          body: JSON.stringify({
            name,
            template: 'carousel',
            expectedWorkspaceId: workspaceId,
          }),
        });
        const { id } = await created.json();
        if (typeof id !== 'string' || !id) {
          throw new Error('Missing project ID');
        }
        update(blueprint, { id });
        const path = '/studio/projects/' + encodeURIComponent(id);
        const guide = CAROUSEL_BLUEPRINTS[blueprint];
        step = 'save';
        await request(path, {
          method: 'PUT',
          body: JSON.stringify({
            spec: {
              ...guide.look,
              blueprint,
              brief: topic,
              count: guide.count,
              readable: true,
              slides: [],
            },
          }),
        });

        step = 'write';
        // Keep the saved draft when another item hit the Studio plan gate
        // during this save. Sending its AI call would open the same dialog.
        if (run.stopReason === 'plan') {
          update(blueprint, { status: 'failed', failedStep: step });
          return;
        }
        update(blueprint, { status: 'writing' });
        const written = await request(path + '/ai-slides', { method: 'POST' });
        const { slides } = await written.json();
        if (!Array.isArray(slides) || slides.length < CAROUSEL_MIN_SLIDES) {
          throw new Error('Missing generated slides');
        }
        update(blueprint, { status: 'ready' });
      } catch (error) {
        if (error instanceof HandledResponseError) {
          stopPending('plan');
        }
        update(blueprint, { status: 'failed', failedStep: step });
      }
    };

    try {
      for (
        let start = 0;
        start < planned.length && !run.stopReason && !signal.aborted;
        start += CONCURRENT_DRAFTS
      ) {
        await Promise.all(
          planned.slice(start, start + CONCURRENT_DRAFTS).map(generateDraft)
        );
      }
    } finally {
      active.current = null;
      if (!signal.aborted) {
        setDrafts((rows) =>
          rows.map((row) =>
            row.status === 'queued' ? { ...row, status: 'skipped' } : row
          )
        );
        setRunning(false);
      }
      onChanged();
    }
  };

  const stop = () => {
    if (active.current && !active.current.stopReason) {
      active.current.stopReason = 'requested';
      setStopReason('requested');
    }
  };

  const status = {
    queued: t('studio_batch_queued', 'Waiting'),
    creating: t('studio_batch_creating', 'Creating draft'),
    writing: t('studio_batch_writing', 'Writing slides'),
    ready: t('studio_batch_ready', 'Draft ready'),
    failed: t('studio_batch_failed', 'Needs attention'),
    skipped: t('studio_batch_skipped', 'Not started'),
  };
  const errors = {
    create: t(
      'studio_batch_create_failed',
      'Could not confirm that the draft was created. Check your Studio projects before trying again.'
    ),
    save: t(
      'studio_batch_save_failed',
      'The draft exists. Open it to check the brief and finish it.'
    ),
    write: t(
      'studio_batch_write_failed',
      'The brief was saved. Open the draft to check the slides and retry writing if needed.'
    ),
  };
  const ready = drafts.filter((draft) => draft.status === 'ready').length;
  const finished = drafts.filter(
    (draft) =>
      draft.status === 'ready' ||
      draft.status === 'failed' ||
      draft.status === 'skipped'
  ).length;

  return (
    <div className="flex flex-col gap-[16px]">
      {drafts.length === 0 && (
        <p className="text-[13px] text-textItemBlur">
          {t(
            'studio_batch_intro',
            'Create up to 10 Studio drafts from one brief. Each uses a different carousel format.'
          )}
        </p>
      )}
      <form onSubmit={generate} className="flex flex-col gap-[12px]">
        <fieldset
          disabled={running}
          className="flex min-w-0 flex-col gap-[12px]"
        >
          <div className="flex flex-col gap-[6px]">
            <label htmlFor={briefId} className="text-[14px] font-[500]">
              {t('studio_batch_brief', 'Topic or product brief')}
            </label>
            <textarea
              id={briefId}
              rows={3}
              maxLength={CAROUSEL_BRIEF_CHARS}
              value={brief}
              onChange={(event) => setBrief(event.target.value)}
              className="w-full resize-y rounded-[8px] border border-newTableBorder bg-newBgColorInner px-[12px] py-[8px] text-[14px] text-textColor focus-visible:ring-2 focus-visible:ring-btnCta"
            />
          </div>
          <div className="flex flex-wrap items-center gap-[10px]">
            <label htmlFor={countId} className="text-[14px] font-[500]">
              {t('studio_batch_count', 'Number of drafts')}
            </label>
            <select
              id={countId}
              value={count}
              onChange={(event) => setCount(Number(event.target.value))}
              className="h-[36px] rounded-[8px] border border-newTableBorder bg-newBgColorInner px-[10px] text-[14px] text-textColor focus-visible:ring-2 focus-visible:ring-btnCta"
            >
              {Array.from({ length: MAX_DRAFTS }, (_, index) => index + 1).map(
                (number) => (
                  <option key={number} value={number}>
                    {number}
                  </option>
                )
              )}
            </select>
          </div>
        </fieldset>
        {!eligible && (
          <p className="text-[13px] text-textItemBlur">
            {usageError
              ? t(
                  'studio_batch_plan_check_failed',
                  'Could not check the Studio plan.'
                )
              : usage?.subscribed === false
              ? t(
                  'studio_batch_needs_plan',
                  'Batch creation needs an active Studio plan.'
                )
              : t('studio_batch_checking_plan', 'Checking the Studio plan…')}
          </p>
        )}
        {!connected && eligible && (
          <p className="text-[13px] text-textItemBlur">
            {ai
              ? t(
                  'studio_batch_connect_ai',
                  'Connect a workspace AI key in Settings to generate drafts.'
                )
              : t(
                  'studio_batch_checking_ai',
                  'Checking the workspace AI connection…'
                )}
          </p>
        )}
        <div className="flex flex-wrap gap-[8px]">
          <button
            type="submit"
            disabled={
              running ||
              !connected ||
              !eligible ||
              !workspaceId ||
              brief.trim().length < 3
            }
            className="h-[40px] rounded-[8px] bg-btnCta px-[14px] text-[14px] font-[600] text-btnCtaText hover:bg-btnCtaHover disabled:opacity-50"
          >
            {t('studio_batch_generate', 'Generate with workspace AI')}
          </button>
          {running && (
            <button
              type="button"
              onClick={stop}
              disabled={!!stopReason}
              className="h-[40px] rounded-[8px] bg-btnSimple px-[14px] text-[14px] text-btnText disabled:opacity-50"
            >
              {t('studio_batch_stop', 'Stop after current drafts')}
            </button>
          )}
        </div>
        {running && (
          <p className="text-[13px] text-textItemBlur">
            {t(
              'studio_batch_keep_open',
              'Keep this dialog open. If you leave, requests already sent can still finish.'
            )}
          </p>
        )}
      </form>
      {drafts.length > 0 && (
        <div className="flex flex-col gap-[8px]">
          <p role="status" className="text-[13px] text-textItemBlur">
            {running
              ? t(
                  'studio_batch_progress',
                  '{{finished}} of {{total}} finished',
                  { finished, total: drafts.length }
                )
              : t(
                  'studio_batch_result',
                  '{{ready}} of {{total}} drafts ready',
                  { ready, total: drafts.length }
                )}
          </p>
          {stopReason === 'limited' && (
            <p className="text-[13px] text-textItemBlur">
              {t(
                'studio_batch_limited',
                'The request limit was reached. Remaining drafts were skipped.'
              )}
            </p>
          )}
          {stopReason === 'plan' && (
            <p className="text-[13px] text-textItemBlur">
              {t(
                'studio_batch_plan_stopped',
                'Studio stopped the batch because of a plan or AI access issue. Saved drafts are still available.'
              )}
            </p>
          )}
          {stopReason === 'workspace' && (
            <p className="text-[13px] text-textItemBlur">
              {t(
                'studio_batch_workspace_changed',
                'The active workspace changed. Remaining drafts were skipped.'
              )}
            </p>
          )}
          <ul className="max-h-[250px] overflow-y-auto rounded-[8px] border border-newTableBorder">
            {drafts.map((draft) => (
              <li
                key={draft.blueprint}
                className="flex flex-wrap items-center justify-between gap-[8px] border-b border-newTableBorder px-[10px] py-[8px] last:border-0"
              >
                <div className="min-w-0 flex-1">
                  <div className="break-words text-[14px] font-[500]">
                    {CAROUSEL_BLUEPRINTS[draft.blueprint].name}
                  </div>
                  <div className="text-[12px] text-textItemBlur">
                    {draft.failedStep
                      ? errors[draft.failedStep]
                      : status[draft.status]}
                  </div>
                </div>
                {!running && draft.id && (
                  <button
                    type="button"
                    onClick={() => onOpenDraft(draft.id!)}
                    className="rounded-[6px] bg-btnSimple px-[8px] py-[5px] text-[12px] text-btnText"
                  >
                    {t('studio_batch_open_draft', 'Open draft')}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {!running && (
        <button
          type="button"
          onClick={onClose}
          className="h-[38px] self-start rounded-[8px] bg-btnSimple px-[12px] text-[13px] text-btnText"
        >
          {t('studio_batch_close', 'Close')}
        </button>
      )}
    </div>
  );
}
