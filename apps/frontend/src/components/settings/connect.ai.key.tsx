'use client';

import type { FC } from 'react';
import Link from 'next/link';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { useVariables } from '@gitroom/react/helpers/variable.context';
import { useModals } from '@gitroom/frontend/components/layout/new-modal';
import { AiSettings } from '@gitroom/frontend/components/settings/ai.settings.component';
import { ConnectAiSection } from '@gitroom/frontend/components/public-api/public.component';

const setupRow =
  'grid min-w-0 grid-cols-1 items-center gap-3 px-4 py-4 sm:px-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,12rem)] lg:gap-6';
const setupAction =
  'flex min-h-[44px] min-w-0 w-full items-center justify-center rounded-[10px] px-4 py-2 text-center text-sm font-[600] whitespace-normal transition-colors focus-visible:ring-2 focus-visible:ring-btnPrimary';
const primary = 'bg-btnCta text-btnCtaText hover:bg-btnCtaHover';
const secondary = 'bg-btnSimple text-btnText hover:bg-boxHover';

export const ConnectAiKey: FC<{
  title?: string;
  description?: string;
  mcp?: boolean;
}> = ({ title, description, mcp }) => {
  const t = useT();
  const user = useUser();
  const { isGeneral } = useVariables();
  const modals = useModals();

  const connectLabel = t('ai_setup_connect_chat', 'Connect Claude or ChatGPT');
  const keyLabel = t('agent_connect_key_button', 'Add your OpenAI key');
  const keyTitle = t(
    'agent_connect_key_title',
    'Connect your OpenAI key to start'
  );
  const keyDescription = t(
    'agent_connect_key_description',
    'The Agent runs on your own OpenAI account, so usage is billed to you by OpenAI, not by PostDelegate.'
  );

  const openConnectorSetup = () => {
    modals.openModal({
      id: 'quick-assistant-connection',
      title: connectLabel,
      size: 520,
      closeOnEscape: true,
      children: (
        <div className="flex min-w-0 flex-col gap-4 p-4 sm:p-5">
          {isGeneral && user?.tier && !user.tier.public_api && (
            <p className="text-sm text-textItemBlur">
              {t(
                'ai_setup_api_plan',
                'Connecting an assistant uses the API access included in paid PostDelegate plans.'
              )}{' '}
              <Link
                href="/billing"
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-textItemFocused underline"
              >
                {t('ai_setup_view_plans', 'View plans')}
              </Link>
            </p>
          )}
          <ConnectAiSection compact />
          {isGeneral && user?.tier?.public_api && user.publicApi && (
            <Link
              href="/settings?tab=agents"
              target="_blank"
              rel="noopener noreferrer"
              className="w-fit text-sm font-semibold text-textItemFocused underline underline-offset-4"
            >
              {t('ai_setup_more_clients', 'Set up another assistant')}
            </Link>
          )}
        </div>
      ),
    });
  };

  const openKeySetup = () => {
    const workspaceId = user?.orgId;
    if (!workspaceId || user?.role === 'USER') return;
    modals.openModal({
      id: 'quick-openai-key-connection',
      title: keyLabel,
      size: 460,
      closeOnEscape: true,
      children: (close) => (
        <div className="min-w-0 p-4 sm:p-5">
          <AiSettings setup={{ workspaceId, onConnected: close }} />
        </div>
      ),
    });
  };

  const keyAction = (appearance: string) => {
    if (user?.role === 'USER') {
      return (
        <p className="text-sm text-textItemBlur">
          {t(
            'agent_connect_key_ask_admin',
            'Ask your workspace admin to add a key'
          )}
        </p>
      );
    }
    if (!user?.orgId) {
      return (
        <Link
          href="/settings?tab=ai"
          className={`${setupAction} ${appearance}`}
        >
          {keyLabel}
        </Link>
      );
    }
    return (
      <button
        type="button"
        onClick={openKeySetup}
        className={`${setupAction} ${appearance}`}
      >
        {keyLabel}
      </button>
    );
  };

  if (!title) {
    return (
      <div className="min-w-0 flex-1 bg-newBgColorInner p-3 [overflow-wrap:anywhere] sm:p-5">
        <div className="mx-auto w-full max-w-[760px] divide-y divide-newBorder rounded-[12px] border border-newBorder">
          <section
            className={setupRow}
            aria-labelledby="agent-subscription-title"
          >
            <div className="min-w-0">
              <h2
                id="agent-subscription-title"
                className="text-[16px] font-[600] leading-snug"
              >
                {t(
                  'agent_connect_subscription_title',
                  'Use your Claude or ChatGPT subscription'
                )}
              </h2>
              <p className="mt-1 max-w-[55ch] text-sm leading-relaxed text-textItemBlur">
                {t(
                  'ai_setup_agent_chat_description',
                  'Draft and schedule posts from your chat using the PostDelegate connector.'
                )}
              </p>
            </div>
            <button
              type="button"
              onClick={openConnectorSetup}
              className={`${setupAction} ${primary}`}
            >
              {t('agent_connect_subscription_button', 'Connect your AI')}
            </button>
          </section>
          <section
            className={setupRow}
            aria-labelledby="agent-openai-key-title"
          >
            <div className="min-w-0">
              <h2
                id="agent-openai-key-title"
                className="text-[16px] font-[600] leading-snug"
              >
                {keyTitle}
              </h2>
              <p className="mt-1 max-w-[55ch] text-sm leading-relaxed text-textItemBlur">
                {keyDescription}
              </p>
            </div>
            {keyAction(secondary)}
          </section>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-w-0 flex-1 flex-col items-start gap-3 bg-newBgColorInner p-4 sm:p-5">
      <h2 className="text-lg font-[600]">{title}</h2>
      <p className="max-w-[58ch] text-sm leading-relaxed text-textItemBlur">
        {description || keyDescription}
      </p>
      <div className="grid w-full min-w-0 gap-2 min-[480px]:w-auto min-[480px]:grid-flow-col">
        {mcp && (
          <button
            type="button"
            onClick={openConnectorSetup}
            className={`${setupAction} ${primary}`}
          >
            {connectLabel}
          </button>
        )}
        {keyAction(mcp ? secondary : primary)}
      </div>
      {mcp && (
        <p className="text-xs leading-relaxed text-textItemBlur">
          {t(
            'ai_setup_studio_chat_hint',
            'Use the connector to create Studio drafts from your chat.'
          )}
        </p>
      )}
    </div>
  );
};
