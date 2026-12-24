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
import { channelState, isPostingChannel } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.state';
import { useCalendar } from '@gitroom/frontend/components/launches/calendar.context';
import { useAddProvider } from '@gitroom/frontend/components/launches/add.provider.component';
import { useCreatePost } from '@gitroom/frontend/components/launches/new.post';
import { useIntegrationList } from '@gitroom/frontend/components/launches/helpers/use.integration.list';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import {
  ONBOARDING_ORDER,
  OnboardingState,
  onboardingProgress,
} from './onboarding.steps';

const useOnboarding = () => {
  const fetch = useFetch();
  return useSWR<OnboardingState>(
    '/activation/onboarding',
    async (path: string) => {
      const response = await fetch(path);
      if (!response.ok) throw new Error('onboarding');
      return response.json();
    }
  );
};

export const OnboardingCardV2: FC<{
  continueIntegration: (integration: any) => () => void;
  refreshChannel: (integration: any) => () => void;
}> = ({ continueIntegration, refreshChannel }) => {
  const t = useT();
  const fetch = useFetch();
  const router = useRouter();
  const user = useUser();
  const { integrations, posts } = useCalendar();
  const { mutate: reloadIntegrations } = useIntegrationList();
  const addChannel = useAddProvider(() => reloadIntegrations());
  const createPost = useCreatePost(undefined, true);
  const { data, mutate } = useOnboarding();
  // A disconnected channel is still listed for scheduled posts. A first
  // post needs a destination that can publish without another sign-in.
  const posting = integrations.filter(isPostingChannel);
  const ready = posting.some(
    (channel) => channelState(channel) === 'ready'
  );
  const progress = onboardingProgress(
    data && !data.steps.scheduled && data.steps.channel && !ready
      ? { ...data, steps: { ...data.steps, channel: false } }
      : data
  );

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
      const response = await fetch('/activation/checklist/dismiss', {
        method: 'POST',
      });
      if (!response.ok) mutate();
    } catch {
      mutate();
    }
  }, [data, fetch, mutate]);

  if (!data || !progress.visible) {
    return null;
  }

  const admin = !!user && user.role !== 'USER';
  const unfinished = posting.find(
    (channel) => channelState(channel) === 'incomplete'
  );
  const disconnected = posting.find(
    (channel) => channelState(channel) === 'reconnect'
  );
  const next =
    progress.next === 'scheduled'
      ? {
          title: t('checklist_create_post', 'Create your first post'),
          hint: t(
            'checklist_schedule_hint',
            'Pick a time and add it to the calendar'
          ),
          label: t('create_new_post', 'Create Post'),
          action: createPost,
        }
      : unfinished
      ? {
          title: t('attention_finish_setup', 'Finish setup'),
          hint: unfinished.name,
          label: t('continue', 'Continue'),
          action: continueIntegration(unfinished),
        }
      : disconnected
      ? {
          title: t('reconnect_channel', 'Reconnect channel'),
          hint: disconnected.name,
          label: t('attention_reconnect', 'Reconnect'),
          action: refreshChannel(disconnected),
        }
      : {
          title: t('checklist_connect_channel', 'Connect a channel'),
          hint: t(
            'checklist_connect_channel_hint',
            'Link an account you post to'
          ),
          label: t('add_channel', 'Add Channel'),
          action: addChannel,
        };
  const showAI = admin && !data.steps.ai;
  const showTeam = admin && user.tier?.team_members && !data.steps.approver;

  return (
    <section
      data-pd-onboarding-v2=""
      aria-labelledby="pd-onboarding-v2-title"
      className="min-w-0 rounded-[14px] border border-pdLine bg-gradient-to-br from-[#7357ff1a] via-pdSurface to-pdSurface px-4 pb-3 [overflow-wrap:anywhere] mobile:px-3"
    >
      <div className="flex items-center gap-3">
        <span className="shrink-0 text-[12px] font-semibold text-textItemBlur">
          {t('checklist_progress', '{{done}} of {{total}} done', {
            done: progress.done,
            total: progress.total,
          })}
        </span>
        <div
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={progress.total}
          aria-valuenow={progress.done}
          aria-label={t('checklist_progress_label', 'Getting started progress')}
          className="flex h-[5px] max-w-[160px] flex-1 gap-1"
        >
          {ONBOARDING_ORDER.map((id, index) => (
            <span
              key={id}
              className={clsx(
                'flex-1 rounded-full',
                index < progress.done ? 'bg-btnCta' : 'bg-pdLine2'
              )}
            />
          ))}
        </div>
        <button
          type="button"
          onClick={dismiss}
          aria-label={t('checklist_dismiss', 'Hide the getting started list')}
          className="-me-2 ms-auto grid size-[44px] shrink-0 place-items-center rounded-[8px] text-textItemBlur hover:bg-pdSurface2 hover:text-newTextColor"
        >
          <svg
            aria-hidden="true"
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
          >
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>
      <div
        data-step={progress.next}
        className="flex min-w-0 items-center gap-2 sm:gap-5"
      >
        <div className="min-w-0 flex-1">
          <h2
            id="pd-onboarding-v2-title"
            className="text-[15px] font-bold leading-tight"
          >
            {next.title}
          </h2>
          <p
            dir="auto"
            className="mt-1 text-[13px] leading-snug text-textItemBlur"
          >
            {next.hint}
          </p>
        </div>
        <button
          type="button"
          onClick={next.action}
          className="min-h-[44px] max-w-[44%] rounded-[10px] bg-btnCta px-3 py-2 text-[13px] font-bold text-btnCtaText hover:bg-btnCtaHover"
        >
          {next.label}
        </button>
      </div>
      {(showAI || showTeam) && (
        <details className="mt-1 -mb-2 text-[13px]">
          <summary className="w-fit cursor-pointer py-3 font-semibold text-textItemBlur hover:text-newTextColor">
            {t('more_options', 'More options')}
          </summary>
          <div className="flex flex-wrap gap-x-5 border-t border-pdLine">
            {showAI && (
              <button
                type="button"
                onClick={() => router.push('/settings?tab=agents')}
                className="min-h-[44px] hover:underline"
              >
                {t('connect_your_ai', 'Connect your AI')}
              </button>
            )}
            {showTeam && (
              <button
                type="button"
                onClick={() => router.push('/settings?tab=teams')}
                className="min-h-[44px] hover:underline"
              >
                {t('checklist_invite', 'Invite a teammate')}
              </button>
            )}
          </div>
        </details>
      )}
    </section>
  );
};
