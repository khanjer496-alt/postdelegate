'use client';

import React, { FC, useState } from 'react';
import useSWR from 'swr';
import Link from 'next/link';
import { useModals } from '@gitroom/frontend/components/layout/new-modal';
import { isPostingChannel } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.state';
import { useCanOpenMessages } from '@gitroom/frontend/components/features/feature.flags.client';
import clsx from 'clsx';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import SafeImage from '@gitroom/react/helpers/safe.image';
import {
  AddProviderComponent,
  isAvailableProviderList,
} from '@gitroom/frontend/components/launches/add.provider.component';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { useVariables } from '@gitroom/react/helpers/variable.context';
import type { Integrations } from '@gitroom/frontend/components/launches/calendar.context';
import { useIntegrationList } from '@gitroom/frontend/components/launches/helpers/use.integration.list';
import {
  ConnectAiSection,
  CopyButton,
} from '@gitroom/frontend/components/public-api/public.component';

const useAvailableProviders = () => {
  const fetch = useFetch();
  return useSWR('get-all-integrations-onboarding', async () => {
    const response = await fetch('/integrations/available');
    const result = response.ok ? await response.json() : null;
    if (!isAvailableProviderList(result)) throw new Error('providers');
    return result;
  });
};

const ChannelPicker: FC = () => {
  const { data, error, mutate } = useAvailableProviders();
  const t = useT();
  if (!data) {
    return error ? (
      <div
        role="alert"
        className="flex flex-wrap items-center justify-between gap-2 text-[14px]"
      >
        {t('error_occurred', 'An error occurred. Please try again.')}
        <button
          type="button"
          onClick={() => mutate()}
          className="min-h-[44px] rounded-[10px] bg-btnSimple px-4 font-semibold"
        >
          {t('try_again', 'Try again')}
        </button>
      </div>
    ) : (
      <p role="status" className="text-[14px]">
        {t('loading', 'Loading')}…
      </p>
    );
  }

  return (
    <AddProviderComponent
      invite={false}
      social={data.social}
      article={data.article || []}
      onboarding
    />
  );
};

const primary =
  'min-h-[46px] rounded-[10px] bg-btnCta px-5 py-3 text-[15px] font-bold text-btnCtaText transition-colors hover:bg-btnCtaHover';

interface OnboardingModalProps {
  onClose: () => void;
  onWritePost: () => void;
  onFinishSetup: (identifier: string, id: string) => void;
}

export const OnboardingModal: FC<OnboardingModalProps> = ({
  onClose,
  onWritePost,
  onFinishSetup,
}) => {
  const t = useT();
  const [agents, setAgents] = useState(false);
  const [adding, setAdding] = useState(false);
  const { data: channels } = useIntegrationList();
  const canOpenMessages = useCanOpenMessages();
  const { closeById } = useModals();
  const destinations: Integrations[] = (channels || []).filter(isPostingChannel);
  const inbox = canOpenMessages && (channels || []).some(
    (channel: Integrations) => channel.messagingOnly && channel.state === 'ready'
  );
  // Only the server's ready state means this destination can publish now.
  const ready = destinations.filter((channel) => channel.state === 'ready');
  const pending = destinations.find(
    (channel) => channel.state === 'incomplete'
  );
  const canWrite = ready.length > 0;

  return (
    <div className="mx-auto flex min-h-full w-full max-w-[1160px] flex-col justify-start p-3 sm:p-6">
      <style>{`#support-discord {display: none}`}</style>
      <div
        data-pd-welcome=""
        className={clsx(
          'm-auto flex w-full min-w-0 flex-col gap-4 rounded-[20px] border border-newBorder bg-newBgColorInner p-4 text-newTextColor [overflow-wrap:anywhere] sm:gap-5 sm:p-7',
          !agents && (canWrite && !adding ? 'max-w-[560px]' : 'max-w-[940px]')
        )}
      >
        <div className="flex min-w-0 items-center justify-between gap-2">
          {agents ? (
            <button
              type="button"
              onClick={() => setAgents(false)}
              className="min-h-[44px] rounded-[10px] bg-btnSimple px-4 text-[14px] font-semibold"
            >
              {t('back', 'Back')}
            </button>
          ) : (
            <h2 className="text-[22px] font-bold leading-tight sm:text-[28px]">
              {canWrite
                ? t('connected_channels', 'Connected Channels')
                : t('checklist_connect_channel', 'Connect a channel')}
            </h2>
          )}
          <button
            type="button"
            aria-label={t('close', 'Close')}
            onClick={onClose}
            className="grid size-[44px] shrink-0 place-items-center rounded-full bg-btnSimple hover:bg-boxHover"
          >
            <svg
              aria-hidden="true"
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            >
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>

        {agents ? (
          <AgentSetup
            onNext={onClose}
            onWritePost={canWrite ? onWritePost : undefined}
          />
        ) : (
          <>
            {canWrite && (
              <>
                <ul className="flex max-h-[156px] flex-col gap-2 overflow-y-auto">
                  {ready.map((channel) => (
                    <li
                      key={channel.id}
                      className="flex min-w-0 items-center gap-3 rounded-[12px] bg-newTableHeader p-3"
                    >
                      <SafeImage
                        src={channel.picture}
                        className="rounded-full"
                        alt=""
                        width={36}
                        height={36}
                      />
                      <div className="min-w-0 flex-1">
                        <bdi className="block truncate text-[15px] font-semibold">
                          {channel.name}
                        </bdi>
                        <span
                          dir="ltr"
                          className="text-[13px] capitalize text-textItemBlur"
                        >
                          {channel.identifier}
                        </span>
                      </div>
                      <svg
                        aria-hidden="true"
                        width="20"
                        height="20"
                        viewBox="0 0 24 24"
                        fill="none"
                        className="shrink-0 text-green-700 dark:text-green-400"
                      >
                        <path
                          d="m5 12 4 4L19 6"
                          stroke="currentColor"
                          strokeWidth="2.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                    </li>
                  ))}
                </ul>
                <button type="button" onClick={onWritePost} className={primary}>
                  {t('checklist_create_post', 'Create your first post')}
                </button>
              </>
            )}
            {inbox && (
              <Link
                href="/messages"
                replace
                onClick={() => closeById('welcome')}
                className="flex min-h-[44px] items-center justify-center rounded-[10px] bg-btnSimple px-4 text-[14px] font-semibold hover:bg-boxHover"
              >
                {t('messages', 'Messages')}
              </Link>
            )}
            {pending && (
              <button
                type="button"
                onClick={() => onFinishSetup(pending.identifier, pending.id)}
                className="min-h-[44px] rounded-[10px] bg-btnSimple px-3 py-2 text-[14px] font-semibold"
              >
                {t('attention_finish_setup', 'Finish setup')} ·{' '}
                <bdi>{pending.name}</bdi>
              </button>
            )}
            <div className="flex flex-wrap items-center gap-x-4 border-y border-newBorder py-1 text-[13px] font-semibold">
              {canWrite && (
                <button
                  type="button"
                  aria-expanded={adding}
                  onClick={() => setAdding(!adding)}
                  className="min-h-[44px] hover:underline"
                >
                  {t('add_channel', 'Add Channel')}
                </button>
              )}
              <button
                type="button"
                onClick={() => setAgents(true)}
                className="min-h-[44px] hover:underline"
              >
                {t('connect_your_ai', 'Connect your AI')}{' '}
                <span className="font-normal text-textItemBlur">
                  {t('approval_optional', '(optional)')}
                </span>
              </button>
              <button
                type="button"
                onClick={onClose}
                className="ms-auto min-h-[44px] hover:underline"
              >
                {t('go_to_calendar', 'Go to the calendar')}
              </button>
            </div>
            {(!canWrite || adding) && <ChannelPicker />}
          </>
        )}
      </div>
    </div>
  );
};

// Not an agent, a tab showing the raw API key for people integrating by hand
const apiTab = 'API' as const;
const connectTab = 'AI' as const;
type OnboardingTab = typeof connectTab | typeof apiTab;

const AgentSetup: FC<{
  onNext: () => void;
  onWritePost?: () => void;
}> = ({ onNext, onWritePost }) => {
  const t = useT();
  const user = useUser();
  const { backendUrl } = useVariables();
  const [tab, setTab] = useState<OnboardingTab>(connectTab);
  const [revealed, setRevealed] = useState(false);
  const apiKey = user?.publicApi || '';
  const available = !!apiKey && !!user?.tier?.public_api;
  const apiBase = `${backendUrl}/public/v1`;

  const maskedApiKey = revealed ? apiKey : '*'.repeat(apiKey.length);

  const apiSection = (
    <>
      <div className="bg-newTableHeader rounded-[12px] border border-newBorder px-[20px] py-[14px] flex flex-col gap-[8px]">
        <div className="text-[15px] font-[600]">
          {t('api_base_url', 'API base URL')}
        </div>
        <div className="text-[13px] text-textItemBlur">
          {t(
            'api_onboarding_description',
            'Use the PostDelegate API from your own code or any automation tool'
          )}
        </div>
        <pre className="bg-newBgColorInner border border-newBorder rounded-[8px] p-[12px] text-[12px] whitespace-pre-wrap break-all overflow-x-auto leading-[1.5]">
          {apiBase}
        </pre>
        <div className="flex gap-[8px]">
          <CopyButton text={apiBase} label={t('copy_url', 'Copy URL')} />
        </div>
      </div>
      <div className="bg-newTableHeader rounded-[12px] border border-newBorder overflow-hidden">
        <div className="bg-newBgColorInner px-[20px] py-[14px] border-b border-newBorder">
          <div className="text-[15px] font-[600]">
            {t('api_key', 'API Key')}
          </div>
          <div className="text-[13px] text-textItemBlur mt-[2px]">
            {t(
              'api_key_onboarding_description',
              'Send it as the Authorization header on every request'
            )}
          </div>
        </div>
        <div className="p-[20px] flex flex-col gap-[8px]">
          <pre className="bg-newBgColorInner border border-newBorder rounded-[8px] p-[12px] text-[12px] whitespace-pre-wrap break-all overflow-x-auto leading-[1.5]">
            {maskedApiKey}
          </pre>
          <div className="flex gap-[8px]">
            <button
              type="button"
              onClick={() => setRevealed(!revealed)}
              className="cursor-pointer px-[16px] h-[36px] bg-btnSimple hover:bg-boxHover transition-colors rounded-[8px] text-[13px] font-[600] flex items-center gap-[6px]"
            >
              {revealed ? t('hide', 'Hide') : t('reveal', 'Reveal')}
            </button>
            <CopyButton text={apiKey} label={t('copy', 'Copy')} />
          </div>
        </div>
      </div>
    </>
  );

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex gap-[4px] flex-col text-center">
        <div className="text-[24px] font-semibold">
          {t('connect_your_ai_agent', 'Connect Your AI Agent')}
        </div>
        <div className="text-[14px] text-textItemBlur">
          {t(
            'connect_agent_description',
            'Pick the agent you use and let it create and schedule posts for you'
          )}
        </div>
      </div>

      {available ? (
        <div className="flex flex-col gap-[16px] w-full max-w-[1100px] mx-auto">
          <div className="flex flex-wrap justify-center gap-[6px]">
            {[connectTab, apiTab].map((item) => (
              <button
                key={item}
                type="button"
                className={clsx(
                  'cursor-pointer px-[14px] h-[36px] text-[13px] font-[500] rounded-[8px] transition-colors',
                  tab === item
                    ? 'bg-btnPrimary text-white'
                    : 'bg-btnSimple text-textItemBlur hover:bg-boxHover hover:text-textColor'
                )}
                onClick={() => setTab(item)}
              >
                {item === connectTab
                  ? t('connect_your_ai', 'Connect your AI')
                  : t('api', 'API')}
              </button>
            ))}
          </div>
          {tab === apiTab ? apiSection : <ConnectAiSection />}
        </div>
      ) : (
        <div className="bg-newTableHeader rounded-[8px] p-[16px] text-[14px] text-textItemBlur text-center w-full max-w-[860px] mx-auto">
          {t(
            'agent_access_unavailable',
            'Agent access is not available for your current plan or role. You can set it up later under Settings > Agents / Dev.'
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-end gap-3">
        <button
          type="button"
          onClick={onNext}
          className="min-h-[44px] text-[14px] font-semibold hover:underline"
        >
          {t('go_to_calendar', 'Go to the calendar')}
        </button>
        {onWritePost && (
          <button type="button" onClick={onWritePost} className={primary}>
            {t('checklist_create_post', 'Create your first post')}
          </button>
        )}
      </div>
    </div>
  );
};
