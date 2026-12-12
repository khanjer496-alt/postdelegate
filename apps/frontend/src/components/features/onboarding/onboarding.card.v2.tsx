'use client';

// The v2 getting-started card (PD_FF_ONBOARDING_V2): connect a channel,
// schedule a post, optionally connect AI or invite a teammate. Each step is read
// from the workspace (GET /activation/onboarding) and ticks itself off.
import { FC, useCallback, useEffect, useRef } from 'react';
import clsx from 'clsx';
import useSWR from 'swr';
import { useRouter } from 'next/navigation';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { channelState } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.state';
import { useCalendar } from '@gitroom/frontend/components/launches/calendar.context';
import { useAddProvider } from '@gitroom/frontend/components/launches/add.provider.component';
import { useCreatePost } from '@gitroom/frontend/components/launches/new.post';
import { useIntegrationList } from '@gitroom/frontend/components/launches/helpers/use.integration.list';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import {
  ONBOARDING_ORDER,
  OnboardingState,
  OnboardingStepId,
  onboardingProgress,
} from './onboarding.steps';

const Check = () => (
  <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none">
    <path d="M5 12.5l4.5 4.5L19 7.5" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const OnboardingCardV2: FC<{
  continueIntegration: (integration: any) => () => void;
}> = ({ continueIntegration }) => {
  const t = useT();
  const fetch = useFetch();
  const router = useRouter();
  const user = useUser();
  const { integrations, posts } = useCalendar();
  const { mutate: reloadIntegrations } = useIntegrationList();
  const addChannel = useAddProvider(() => reloadIntegrations());
  const createPost = useCreatePost();
  const { data, mutate } = useSWR<OnboardingState>('/activation/onboarding', async (path: string) => {
    const response = await fetch(path);
    if (!response.ok) {
      throw new Error('onboarding');
    }
    return response.json();
  });
  const progress = onboardingProgress(data);

  // a channel was added or a post scheduled: check the steps again
  const calendarState = [
    ...integrations.map((channel) => channel.id + ':' + channelState(channel)),
    ...posts.map((post) => post.id + ':' + post.state),
  ].join(',');
  const last = useRef(calendarState);
  useEffect(() => {
    if (last.current !== calendarState) {
      last.current = calendarState;
      if (progress.visible) mutate();
    }
  }, [calendarState, progress.visible, mutate]);

  const dismiss = useCallback(async () => {
    if (!data) return;
    mutate({ ...data, dismissed: true }, false);
    try {
      const response = await fetch('/activation/checklist/dismiss', { method: 'POST' });
      if (!response.ok) mutate();
    } catch {
      mutate();
    }
  }, [data, fetch, mutate]);

  if (!data || !progress.visible) {
    return null;
  }

  const admin = !!user && user.role !== 'USER';
  const unfinished = integrations.find((channel) => channelState(channel) === 'incomplete');
  const order = [...ONBOARDING_ORDER];
  if (admin) order.push('ai');
  if (admin && user.tier?.team_members) order.push('approver');
  const steps: Record<OnboardingStepId, { title: string; hint: string; cta: string; action: () => void }> = {
    channel: {
      title: t('onboarding_v2_channel', 'Connect a channel'),
      hint: t('onboarding_v2_channel_hint', 'Link an account you post to'),
      cta: unfinished
        ? t('attention_finish_setup', 'Finish setup')
        : t('onboarding_v2_channel_cta', 'Add channel'),
      action: unfinished ? continueIntegration(unfinished) : addChannel,
    },
    ai: {
      title: t('onboarding_v2_ai', 'Connect your AI'),
      hint: t('onboarding_v2_ai_hint', 'Let Claude, ChatGPT or Cursor plan posts for you over MCP'),
      cta: t('onboarding_v2_ai_cta', 'Connect'),
      action: () => router.push('/settings?tab=agents'),
    },
    scheduled: {
      title: t('onboarding_v2_schedule', 'Schedule a post'),
      hint: data.steps.channel
        ? t('onboarding_v2_schedule_hint', 'Write it once, pick a time')
        : t('checklist_needs_channel', 'Connect a channel first'),
      cta: t('onboarding_v2_schedule_cta', 'Create post'),
      action: createPost,
    },
    approver: {
      title: t('onboarding_v2_approver', 'Invite an approver'),
      hint: t('onboarding_v2_approver_hint', 'A teammate or client signs off before posts go out'),
      cta: t('onboarding_v2_approver_cta', 'Invite'),
      action: () => router.push('/settings?tab=teams'),
    },
  };

  return (
    <section
      data-pd-onboarding-v2=""
      aria-labelledby="pd-onboarding-v2-title"
      className="flex min-w-0 flex-col gap-[12px] rounded-[14px] border border-pdLine bg-gradient-to-br from-[#7357ff1a] via-pdSurface to-pdSurface p-[16px] [overflow-wrap:anywhere] mobile:p-[12px]"
    >
      <div className="flex items-center gap-2 sm:gap-3">
        <div className="flex-1 min-w-0">
          <h2 id="pd-onboarding-v2-title" className="text-[15px] font-[700]">
            {t('onboarding_v2_title', 'Set up PostDelegate')}
          </h2>
          <p className="text-[12.5px] text-pdInk3">
            {t('checklist_progress', '{{done}} of {{total}} done', { done: progress.done, total: progress.total })}
          </p>
        </div>
        <div
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progress.percent}
          aria-label={t('onboarding_v2_progress', 'Setup progress')}
          className="h-[6px] w-12 shrink-0 overflow-hidden rounded-full bg-pdSurface2 sm:w-[90px] [@media(min-width:1026px)]:w-[160px]"
        >
          <div className="h-full rounded-full bg-[#c8ff4d] transition-all" style={{ width: `${progress.percent}%` }} />
        </div>
        <span className="shrink-0 text-end text-[12px] font-[700] tabular-nums text-[#c8ff4d]">{progress.percent}%</span>
        <button
          type="button"
          onClick={dismiss}
          aria-label={t('checklist_dismiss', 'Hide the getting started list')}
          title={t('checklist_dismiss', 'Hide the getting started list')}
          className="grid size-[44px] shrink-0 place-items-center rounded-[8px] text-textItemBlur hover:bg-pdSurface2 hover:text-newTextColor sm:size-[28px]"
        >
          <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
      </div>
      <ol className={clsx(
        'grid grid-cols-1 gap-2 sm:grid-cols-2',
        order.length === 3 && '[@media(min-width:1301px)]:grid-cols-3',
        order.length === 4 && '[@media(min-width:1301px)]:grid-cols-4'
      )}>
        {order.map((id, index) => {
          const step = steps[id];
          const done = data.steps[id];
          const blocked = !done && !!progress.blocked(id);
          const isNext = progress.next === id;
          return (
            <li
              key={id}
              data-step={id}
              data-done={done ? '' : undefined}
              className={clsx(
                'grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-[12px] border p-[10px] sm:grid-cols-1 sm:items-start sm:p-[12px]',
                done ? 'border-[#3ddc9740] bg-[#3ddc970d]' : isNext ? 'border-[#7357ff88] bg-pdSurface2' : 'border-pdLine bg-pdSurface'
              )}
            >
              <div className="min-w-0">
                <div className="flex items-start gap-2">
                  <span
                    className={clsx(
                      'grid size-[22px] shrink-0 place-items-center rounded-full text-[11px] font-[700]',
                      done ? 'bg-[#3ddc97] text-[#0a0a0b]' : isNext ? 'bg-[#7357ff] text-white' : 'bg-pdSurface2 text-textItemBlur'
                    )}
                  >
                    {done ? <Check /> : index < progress.total ? index + 1 : '+'}
                  </span>
                  <span
                    className={clsx(
                      'min-w-0 text-[13px] font-[700] leading-[22px]',
                      done && 'text-textItemBlur line-through'
                    )}
                  >
                    {step.title} {index >= progress.total && t('approval_optional', '(optional)')}
                  </span>
                </div>
                <p className="mt-1 text-[12px] text-pdInk3 sm:mt-2 sm:min-h-[32px]">
                  {step.hint}
                </p>
              </div>
              {!done && (
                <button
                  type="button"
                  disabled={blocked}
                  onClick={step.action}
                  className={clsx(
                    'min-h-[44px] max-w-[100px] justify-self-end rounded-[8px] px-[10px] py-1 text-center text-[12px] font-[700] disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-[28px] sm:max-w-full sm:justify-self-start',
                    isNext ? 'bg-[#c8ff4d] text-[#0b0f05]' : 'bg-pdSurface2 border border-pdLine2 text-newTextColor'
                  )}
                >
                  {step.cta}
                </button>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
};
