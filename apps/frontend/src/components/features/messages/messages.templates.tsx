'use client';

import { FC, FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import useSWR from 'swr';
import clsx from 'clsx';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useToaster } from '@gitroom/react/toaster/toaster';
import {
  buttonV2,
  CardV2,
  inputV2,
} from '@gitroom/frontend/components/features/ui/kit.v2';

// Message templates of a channel (WhatsApp) in the Messages inbox: their
// review status, a form to submit a text template for review, and sending one
// approved template to one person. Never a list of recipients.

export interface MessageTemplate {
  id: string;
  name: string;
  language: string;
  category: string;
  status: string;
  body: string;
  variables: number;
  rejectedReason?: string;
}

const LANGUAGES = ['en_US', 'en_GB', 'es', 'pt_BR', 'fr', 'de', 'it', 'ar', 'nl', 'tr', 'id', 'hi'];

const errorMessage = async (response: Response) =>
  response
    .json()
    .then((json: { message?: string | string[] }) =>
      Array.isArray(json.message) ? json.message[0] : json.message
    )
    .catch(() => undefined);

export const useMessageTemplates = (channel?: string) => {
  const fetch = useFetch();
  const load = useCallback(
    async (path: string) => {
      const response = await fetch(path);
      if (!response.ok) {
        throw new Error((await errorMessage(response)) || String(response.status));
      }
      return (await response.json()) as MessageTemplate[];
    },
    [fetch]
  );
  return useSWR(channel ? `/messages/${encodeURIComponent(channel)}/templates` : null, load, {
    revalidateOnFocus: false,
  });
};

// the template sendable from the inbox: approved and without variables
export const sendable = (template: MessageTemplate) =>
  template.status === 'APPROVED' && !template.variables;

const statusColor = (status: string) =>
  status === 'APPROVED'
    ? 'bg-[#3ddc9726] text-[#3ddc97]'
    : status === 'REJECTED' || status === 'DISABLED' || status === 'PAUSED'
    ? 'bg-[#ff5a5f26] text-[#ff5a5f]'
    : 'bg-pdSurface2 text-pdInk3';

// sends one approved template to `to`, after saying that the platform charges it
export const TemplateSender: FC<{
  channel: string;
  to?: string;
  notice?: string | null;
  onSent: (conversationId: string) => void;
}> = ({ channel, to, notice, onSent }) => {
  const t = useT();
  const fetch = useFetch();
  const toaster = useToaster();
  const { data: templates, error } = useMessageTemplates(channel);
  const [picked, setPicked] = useState('');
  const [number, setNumber] = useState('');
  const [sending, setSending] = useState(false);
  const inFlight = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const approved = (templates || []).filter(sendable);
  const template = approved.find((item) => `${item.name}|${item.language}` === picked);

  const unconfirmed = () => {
    toaster.show(
      t(
        'messages_unconfirmed',
        "We couldn't confirm it was sent. Check the conversation before sending again."
      ),
      'warning'
    );
    if (!mounted.current) return;
    setPicked('');
    if (to) onSent(to);
  };

  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (inFlight.current || !template || !(to || number.trim())) return;
    inFlight.current = true;
    setSending(true);
    try {
      const response = await fetch(`/messages/${encodeURIComponent(channel)}/templates/send`, {
        method: 'POST',
        body: JSON.stringify({
          to: to || number,
          name: template.name,
          language: template.language,
        }),
      });
      // it may have gone out: never offered as a plain retry
      if (response.status >= 500) {
        unconfirmed();
        return;
      }
      if (!response.ok) {
        toaster.show(
          (await errorMessage(response)) ||
            t('messages_template_failed', 'The template was not sent. Try again.'),
          'warning'
        );
        return;
      }
      const sent = await response.json();
      if (typeof sent?.id !== 'string' || !sent.id.trim() ||
          typeof sent?.conversationId !== 'string' || !sent.conversationId.trim()) {
        unconfirmed();
        return;
      }
      if (!mounted.current) return;
      toaster.show(t('messages_template_sent', 'Template sent'), 'success');
      setPicked('');
      setNumber('');
      onSent(sent.conversationId);
    } catch (err) {
      unconfirmed();
    } finally {
      inFlight.current = false;
      if (mounted.current) setSending(false);
    }
  };

  if (error) {
    return (
      <span className="text-[12.5px] text-pdInk3">
        {t('messages_templates_error', 'The templates could not be read.')}
      </span>
    );
  }
  if (templates && !approved.length) {
    return (
      <span className="text-[12.5px] text-pdInk3">
        {t(
          'messages_no_approved_templates',
          'No approved template without variables yet. Create one below and wait for Meta to approve it.'
        )}
      </span>
    );
  }
  return (
    <form onSubmit={send} className="flex flex-col gap-[8px]">
      <div className="flex flex-wrap gap-[8px]">
        {!to && (
          <input
            className={clsx(inputV2, '!w-[200px]')}
            value={number}
            required
            inputMode="tel"
            aria-label={t('messages_template_to', 'Phone number with country code')}
            placeholder={t('messages_template_to', 'Phone number with country code')}
            disabled={sending}
            onChange={(e) => {
              setPicked('');
              setNumber(e.target.value);
            }}
          />
        )}
        <select
          className={clsx(inputV2, '!w-auto min-w-0 max-w-full')}
          disabled={sending}
          value={picked}
          required
          aria-label={t('messages_template_pick', 'Approved template')}
          onChange={(e) => setPicked(e.target.value)}
        >
          <option value="">{t('messages_template_pick', 'Approved template')}</option>
          {approved.map((item) => (
            <option key={item.id} value={`${item.name}|${item.language}`}>
              {item.name} ({item.language})
            </option>
          ))}
        </select>
        {(to || number.trim()) && (
          <span className="basis-full text-[13px] font-semibold [overflow-wrap:anywhere]">
            {t('top_title_send_a_message_to', 'Send a message to {{name}}', {
              name: to || number.trim(), interpolation: { escapeValue: false },
            })}
          </span>
        )}
        <button
          type="submit"
          className={buttonV2.primary}
          disabled={sending || !template || (!to && !number.trim())}
        >
          {sending ? t('messages_sending', 'Sending…') : t('messages_send_template', 'Send template')}
        </button>
      </div>
      {template && (
        <p className="text-[12.5px] whitespace-pre-wrap break-words rounded-[10px] bg-pdSurface2 border border-pdLine px-[12px] py-[8px]">
          {template.body}
        </p>
      )}
      {notice && <span className="text-[11.5px] text-pdInk3">{notice}</span>}
      {!to && (
        <span className="text-[11.5px] text-pdInk3">
          {t(
            'messages_template_optin',
            'Only message people who agreed to hear from your business on WhatsApp. One person at a time.'
          )}
        </span>
      )}
    </form>
  );
};

export const TemplatesPanel: FC<{
  channel: string;
  notice?: string | null;
  onSent: (conversationId: string) => void;
}> = ({ channel, notice, onSent }) => {
  const t = useT();
  const fetch = useFetch();
  const toaster = useToaster();
  const { data: templates, error, mutate } = useMessageTemplates(channel);
  const [name, setName] = useState('');
  const [language, setLanguage] = useState('en_US');
  const [category, setCategory] = useState<'UTILITY' | 'MARKETING'>('UTILITY');
  const [body, setBody] = useState('');
  const [saving, setSaving] = useState(false);

  const create = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const response = await fetch(`/messages/${encodeURIComponent(channel)}/templates`, {
        method: 'POST',
        body: JSON.stringify({ name, language, category, body }),
      });
      if (!response.ok) {
        toaster.show(
          (await errorMessage(response)) ||
            t('messages_template_create_failed', 'The template was not submitted. Try again.'),
          'warning'
        );
        return;
      }
      toaster.show(
        t('messages_template_submitted', 'Submitted. Meta reviews it, usually within minutes.'),
        'success'
      );
      setName('');
      setBody('');
      await mutate();
    } catch (err) {
      toaster.show(t('messages_template_create_failed', 'The template was not submitted. Try again.'), 'warning');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="grid grid-cols-2 tablet:grid-cols-1 gap-[16px] items-start">
      <CardV2
        title={t('messages_templates', 'Message templates')}
        subtitle={t(
          'messages_templates_hint',
          'Outside the 24-hour window WhatsApp only delivers templates Meta approved.'
        )}
        actions={
          <button type="button" className={buttonV2.ghost} onClick={() => mutate()}>
            {t('messages_refresh', 'Refresh')}
          </button>
        }
      >
        {error ? (
          <span className="text-[12.5px] text-pdInk3">{error.message}</span>
        ) : !templates ? (
          <span className="text-[12.5px] text-pdInk3">{t('messages_loading', 'Loading…')}</span>
        ) : !templates.length ? (
          <span className="text-[12.5px] text-pdInk3">{t('messages_no_templates', 'No templates yet.')}</span>
        ) : (
          <div className="flex flex-col gap-[8px] max-h-[260px] overflow-auto">
            {templates.map((item) => (
              <div key={item.id} className="flex flex-col gap-[2px] text-[12.5px]">
                <span className="flex flex-wrap items-center gap-[6px]">
                  <span className="font-[700]">{item.name}</span>
                  <span className="text-pdInk3">{item.language} · {item.category.toLowerCase()}</span>
                  <span className={clsx('px-[6px] rounded-full text-[11px]', statusColor(item.status))}>
                    {item.status.toLowerCase()}
                  </span>
                  {!!item.variables && (
                    <span className="px-[6px] rounded-full bg-pdSurface2 text-pdInk3 text-[11px]">
                      {t('messages_template_variables', 'has variables')}
                    </span>
                  )}
                </span>
                <span className="text-pdInk3 truncate">{item.body}</span>
                {item.rejectedReason && (
                  <span className="text-[#ff5a5f] text-[11.5px]">{item.rejectedReason}</span>
                )}
              </div>
            ))}
          </div>
        )}
        <form onSubmit={create} className="flex flex-col gap-[8px] border-t border-pdLine pt-[12px]">
          <span className="text-[12.5px] font-[700]">{t('messages_template_new', 'New text template')}</span>
          <div className="grid grid-cols-[minmax(0,1fr)_110px_130px] mobile:grid-cols-1 gap-[8px]">
            <input
              className={inputV2}
              value={name}
              required
              maxLength={512}
              pattern="[a-z0-9_]+"
              aria-label={t('messages_template_name', 'Name (lowercase_with_underscores)')}
              placeholder={t('messages_template_name', 'Name (lowercase_with_underscores)')}
              onChange={(e) => setName(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '_'))}
            />
            <select
              className={inputV2}
              value={language}
              aria-label={t('messages_template_language', 'Language')}
              onChange={(e) => setLanguage(e.target.value)}
            >
              {LANGUAGES.map((code) => (
                <option key={code} value={code}>
                  {code}
                </option>
              ))}
            </select>
            <select
              className={inputV2}
              value={category}
              aria-label={t('messages_template_category', 'Category')}
              onChange={(e) => setCategory(e.target.value as 'UTILITY' | 'MARKETING')}
            >
              <option value="UTILITY">{t('messages_template_utility', 'Utility')}</option>
              <option value="MARKETING">{t('messages_template_marketing', 'Marketing')}</option>
            </select>
          </div>
          <textarea
            className={clsx(inputV2, '!h-auto min-h-[70px] py-[8px] resize-y')}
            value={body}
            required
            maxLength={1024}
            aria-label={t('messages_template_body', 'Message text')}
            placeholder={t('messages_template_body_hint', 'Message text, without {{variables}}')}
            onChange={(e) => setBody(e.target.value)}
          />
          <div>
            <button type="submit" className={buttonV2.primary} disabled={saving || !name || !body.trim()}>
              {t('messages_template_submit', 'Submit for review')}
            </button>
          </div>
        </form>
      </CardV2>
      <CardV2
        title={t('messages_template_contact', 'Message someone new')}
        subtitle={t(
          'messages_template_contact_hint',
          'Start a conversation with one approved template. Their reply opens the 24-hour window.'
        )}
      >
        <TemplateSender channel={channel} notice={notice} onSent={onSent} />
      </CardV2>
    </div>
  );
};
