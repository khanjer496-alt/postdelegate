'use client';

import { useId, type FC } from 'react';
import clsx from 'clsx';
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
  const sectionId = useId();

  const connectLabel = t('ai_setup_connect_chat', 'Connect an AI assistant');
  const codexLabel = t('ai_setup_connect_codex', 'Set up Codex');
  const keyLabel = t('ai_workflow_add_api_key', 'Add OpenAI API key');
  const keyDescription = t(
    'ai_workflow_agent_description',
    'Use a workspace OpenAI API key to run the built-in Agent.'
  );

  const openConnectorSetup = (client: 'Claude' | 'Codex') => {
    modals.openModal({
      id: 'quick-assistant-connection',
      title: t('ai_setup_modal_title', 'Connect an AI assistant'),
      size: 520,
      closeOnEscape: true,
      children: (
        <div className="flex min-w-0 flex-col gap-4 p-4 sm:p-5">
          {isGeneral && user?.tier && !user.tier.public_api && (
            <p className="text-sm text-textItemBlur">
              {t(
                'ai_setup_api_plan',
                'Connecting an assistant uses the API access included in paid PostDelegate plans.'
              )}
            </p>
          )}
          <ConnectAiSection compact initialClient={client} />
          {isGeneral && user?.tier?.public_api && user.publicApi && (
            <Link
              href="/settings?tab=agents"
              target="_blank"
              rel="noopener noreferrer"
              className="w-fit text-sm font-semibold text-textItemFocused underline underline-offset-4"
            >
              {t('ai_setup_more_clients', 'See all assistants and developer options')}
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

  if (!title || mcp) {
    return (
      <div
        className={clsx(
          'min-w-0 bg-newBgColorInner [overflow-wrap:anywhere]',
          !title && 'flex-1 p-3 sm:p-5'
        )}
      >
        <div
          className={clsx(
            'divide-y divide-newBorder',
            !title &&
              'mx-auto w-full max-w-[760px] rounded-[12px] border border-newBorder'
          )}
        >
          <section className={setupRow} aria-labelledby={sectionId + '-chat'}>
            <div className="min-w-0">
              <h2
                id={sectionId + '-chat'}
                className="text-[16px] font-[600] leading-snug"
              >
                {t(
                  'ai_workflow_chat_title',
                  'Use PostDelegate from your AI assistant'
                )}
              </h2>
              <p className="mt-1 max-w-[55ch] text-sm leading-relaxed text-textItemBlur">
                {t(
                  'ai_workflow_chat_description',
                  'Connect Claude, ChatGPT, Codex, Grok, OpenBot, Hermes or another MCP client. Available actions depend on your plan and workspace permissions.'
                )}
              </p>
            </div>
            <div className="flex min-w-0 flex-col gap-2">
              <button
                type="button"
                onClick={() => openConnectorSetup('Claude')}
                className={`${setupAction} ${primary}`}
              >
                {connectLabel}
              </button>
              <button
                type="button"
                onClick={() => openConnectorSetup('Codex')}
                className={`${setupAction} ${secondary}`}
              >
                {codexLabel}
              </button>
            </div>
          </section>
          <section className={setupRow} aria-labelledby={sectionId + '-native'}>
            <div className="min-w-0">
              <h2
                id={sectionId + '-native'}
                className="text-[16px] font-[600] leading-snug"
              >
                {t('ai_workflow_native_title', 'Use AI inside PostDelegate')}
              </h2>
              <p className="mt-1 max-w-[55ch] text-sm leading-relaxed text-textItemBlur">
                {description || keyDescription}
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
      {keyAction(primary)}
    </div>
  );
};
