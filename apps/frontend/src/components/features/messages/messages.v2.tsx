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
  EmptyV2,
  inputV2,
  PageV2,
} from '@gitroom/frontend/components/features/ui/kit.v2';
import {
  TemplateSender,
  TemplatesPanel,
} from '@gitroom/frontend/components/features/messages/messages.templates';

interface MessageChannel {
  id: string;
  name: string;
  picture: string | null;
  identifier: string;
  windowHours: number | null;
  maxBytes: number | null;
  maxChars: number | null;
  // the channel has message templates (WhatsApp)
  templates: boolean;
  // who bills the channel's messages, shown with it
  notice: { text: string; url?: string; urlLabel?: string } | null;
  // shown before a template is sent
  templateNotice: string | null;
}

interface MessageParticipant {
  id: string;
  name: string;
  username?: string;
}

interface MessageConversation {
  id: string;
  participant: MessageParticipant;
  snippet: string;
  updatedAt: string;
}

interface ConversationsResponse {
  // missing: the channel's token does not hold the messaging permission;
  // blocked: it does, but the platform does not allow messages yet
  access: 'granted' | 'missing' | 'blocked';
  // what the account owner can change on the platform
  hint?: string;
  conversations: MessageConversation[];
}

interface ConversationMessage {
  id: string;
  text: string;
  createdAt: string;
  own: boolean;
  // own messages of stored inboxes: sent, delivered, read or failed
  status?: string;
  error?: string;
}

interface ThreadResponse {
  participant: MessageParticipant;
  messages: ConversationMessage[];
  canReply: boolean;
  closesAt?: string;
  // none of the messages shown is theirs: the window can't be checked here
  unknown?: true;
  windowHours: number | null;
}

// the open thread is read again this often, the list less often: Meta allows
// only a few conversation calls a second per account
const THREAD_REFRESH_MS = 20000;
const LIST_REFRESH_MS = 60000;

const when = (date: string) =>
  new Date(date).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

const bytes = (text: string) => new TextEncoder().encode(text).length;
const chars = (text: string) => [...text].length;
// platform ids go in the URL path
const path = (id: string) => encodeURIComponent(id);

const UNCONFIRMED =
  "We couldn't confirm it was sent. Check the conversation before sending again.";

const personName = (person?: MessageParticipant) =>
  person?.username ? `@${person.username}` : person?.name || '…';

const useJson = <T,>() => {
  const fetch = useFetch();
  return useCallback(
    async (path: string) => {
      const response = await fetch(path);
      if (!response.ok) {
        // the status, so a 403 (not an admin) can be told apart
        throw new Error(String(response.status));
      }
      return (await response.json()) as T;
    },
    [fetch]
  );
};

const useMessageChannels = () =>
  useSWR('/messages/channels', useJson<MessageChannel[]>(), {
    revalidateOnFocus: false,
  });

const useConversations = (channel?: string) =>
  useSWR(
    channel ? `/messages/${path(channel)}/conversations` : null,
    useJson<ConversationsResponse>(),
    { refreshInterval: LIST_REFRESH_MS, revalidateOnFocus: false }
  );

const useThread = (channel?: string, conversation?: string) =>
  useSWR(
    channel && conversation
      ? `/messages/${path(channel)}/conversations/${path(conversation)}`
      : null,
    useJson<ThreadResponse>(),
    { refreshInterval: THREAD_REFRESH_MS }
  );

const MessageBubble: FC<{ message: ConversationMessage }> = ({ message }) => {
  const t = useT();
  return (
    <div className={clsx('flex flex-col max-w-[75%] gap-[2px]', message.own ? 'self-end items-end' : 'self-start items-start')}>
      <div
        className={clsx(
          'px-[12px] py-[8px] rounded-[14px] text-[13px] whitespace-pre-wrap break-words',
          message.own ? 'bg-[#7357ff] text-white' : 'bg-pdSurface2 border border-pdLine'
        )}
      >
        {message.text || (
          <span className="italic opacity-80">
            {t('messages_no_text', 'Attachment, sticker or shared post - open the app to see it')}
          </span>
        )}
      </div>
      <span className="text-[11px] text-pdInk3">
        {when(message.createdAt)}
        {message.status && message.status !== 'failed' && ` · ${message.status}`}
      </span>
      {message.status === 'failed' && (
        <span role="alert" className="text-[11.5px] text-[#ff5a5f] max-w-full break-words">
          {message.error || t('messages_failed', 'Not delivered')}
        </span>
      )}
    </div>
  );
};

export const MessagesV2: FC = () => {
  const t = useT();
  const fetch = useFetch();
  const toaster = useToaster();
  const [picked, setPicked] = useState<string>();
  const [conversation, setConversation] = useState<string>();
  // Drafts live only in this mounted inbox. A delayed reply for one thread
  // must never erase what the user wrote in another one.
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const inFlight = useRef(false);
  const [sending, setSending] = useState(false);
  const [showTemplates, setShowTemplates] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);

  const { data: channels, error: channelsError } = useMessageChannels();
  // the first channel until another one is picked
  const channel = picked || channels?.[0]?.id;
  const current = channels?.find((item) => item.id === channel);
  const draftKey = JSON.stringify([channel, conversation]);
  const message = drafts[draftKey] || '';
  const setMessage = (value: string) => {
    setDrafts((previous) => {
      const next = { ...previous };
      if (value) next[draftKey] = value;
      else delete next[draftKey];
      return next;
    });
  };
  const {
    data: list,
    error: listError,
    isLoading: listLoading,
    mutate: reloadList,
  } = useConversations(channel);
  const { data: thread, error: threadError, mutate } = useThread(channel, conversation);

  const count = thread?.messages.length || 0;
  useEffect(() => {
    bottom.current?.scrollIntoView({ block: 'nearest' });
  }, [conversation, count]);

  // the platform's limits, in characters and in bytes: both apply when both
  // are set; the counter shows the one closest to its limit
  const counts = [
    ...(current?.maxChars ? [{ used: chars(message), limit: current.maxChars }] : []),
    ...(current?.maxBytes ? [{ used: bytes(message), limit: current.maxBytes }] : []),
  ].sort((a, b) => b.used / b.limit - a.used / a.limit);
  const { used, limit } = counts[0] || { used: 0, limit: 0 };
  const tooLong = counts.some((count) => count.used > count.limit);

  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (inFlight.current || !channel || !conversation || !thread?.canReply || !message.trim() || tooLong) return;
    inFlight.current = true;
    setSending(true);
    try {
      const response = await fetch(
        `/messages/${path(channel)}/conversations/${path(conversation)}`,
        { method: 'POST', body: JSON.stringify({ message }) }
      );
      // no answer from the platform: it may have gone out, the thread is
      // read again before anything else
      if (response.status >= 500) throw new Error('Unconfirmed send');
      if (!response.ok) {
        const reason = await response
          .json()
          .then((json: { message?: string | string[] }) =>
            Array.isArray(json.message) ? json.message[0] : json.message
          )
          .catch(() => undefined);
        toaster.show(
          reason || t('messages_send_failed', 'The message was not sent. Try again.'),
          'warning'
        );
        await mutate().catch(() => undefined);
        return;
      }
      const receipt = await response.json();
      if (typeof receipt?.id !== 'string' || !receipt.id.trim()) {
        throw new Error('Unconfirmed send');
      }
      setMessage('');
      await Promise.allSettled([mutate(), reloadList()]);
    } catch (err) {
      // the request itself failed: whether it arrived is unknown
      await Promise.allSettled([mutate(), reloadList()]);
      toaster.show(t('messages_unconfirmed', UNCONFIRMED), 'warning');
    } finally {
      inFlight.current = false;
      setSending(false);
    }
  };

  const selected = list?.conversations.find((item) => item.id === conversation);
  const windowHours = thread?.windowHours || current?.windowHours;

  return (
    <PageV2
      title={t('messages_title', 'Messages')}
      subtitle={t(
        'messages_subtitle',
        'Read and answer the direct messages of your Instagram, Facebook and WhatsApp channels.'
      )}
      actions={
        !!channels?.length && (
          <div className="flex min-w-0 max-w-full flex-wrap items-center gap-[8px]">
          {current?.templates && (
            <button
              type="button"
              className={buttonV2.ghost}
              aria-pressed={showTemplates}
              onClick={() => setShowTemplates(!showTemplates)}
            >
              {showTemplates
                ? t('messages_show_conversations', 'Conversations')
                : t('messages_show_templates', 'Templates')}
            </button>
          )}
          <select
            aria-label={t('messages_channel', 'Channel')}
            className={clsx(inputV2, '!w-auto min-w-0 max-w-full')}
            value={channel || ''}
            onChange={(e) => {
              setPicked(e.target.value);
              setConversation(undefined);
              setShowTemplates(false);
            }}
          >
            {channels.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
          </div>
        )
      }
    >
      {current?.notice && (
        <div
          role="note"
          className="rounded-[10px] border border-pdLine2 bg-pdSurface2 px-[12px] py-[8px] text-[12.5px] text-pdInk3"
        >
          {current.notice.text}{' '}
          {current.notice.url && (
            <a
              href={current.notice.url}
              target="_blank"
              rel="noopener noreferrer"
              className="underline text-pdInk"
            >
              {current.notice.urlLabel || current.notice.url}
            </a>
          )}
        </div>
      )}
      {channelsError?.message === '403' ? (
        <EmptyV2 title={t('messages_admins_only', 'Only workspace admins can read messages')}>
          {t('messages_admins_only_hint', 'Direct messages are private conversations. Ask an admin of this workspace for access.')}
        </EmptyV2>
      ) : channelsError ? (
        <EmptyV2 title={t('messages_error', 'Messages could not be loaded')}>
          {t('messages_error_hint', 'Reload the page to try again.')}
        </EmptyV2>
      ) : channels && !channels.length ? (
        <EmptyV2 title={t('messages_no_channels', 'No channel with messages yet')}>
          {t(
            'messages_no_channels_hint',
            'Connect a channel that supports messages to read and answer them here.'
          )}
        </EmptyV2>
      ) : list?.access === 'blocked' ? (
        <EmptyV2 title={t('messages_blocked', "Messages aren't available for this account yet")}>
          {list.hint ||
            t(
              'messages_blocked_hint',
              "The channel allows messages, but the platform has not allowed this app to message for it yet, or your profile's role on the account can't manage its messages (on a Facebook Page: a role or task with Messages access)."
            )}
        </EmptyV2>
      ) : showTemplates && current?.templates && channel ? (
        <TemplatesPanel
          key={channel}
          channel={channel}
          notice={current.templateNotice}
          onSent={async (sentTo) => {
            setPicked(channel);
            setConversation(sentTo);
            setShowTemplates(false);
            await reloadList().catch(() => undefined);
          }}
        />
      ) : list?.access === 'missing' ? (
        <EmptyV2
          title={t('messages_reconnect', 'Reconnect to allow messages')}
          action={
            <a href="/channels" className={buttonV2.primary}>
              {t('messages_open_channels', 'Open channels')}
            </a>
          }
        >
          {t(
            'messages_reconnect_hint',
            'This channel was connected before messages were allowed, or its login has expired. Reconnect it from Channels and allow messages on the consent screen.'
          )}
          {list.hint && ` ${list.hint}`}
        </EmptyV2>
      ) : (
        <div className="grid grid-cols-[320px_minmax(0,1fr)] tablet:grid-cols-1 gap-[16px] items-start">
          <CardV2 title={t('messages_conversations', 'Conversations')}>
            {listError ? (
              <span className="text-[12.5px] text-pdInk3">
                {t('messages_list_error', 'The conversations could not be read. Trying again shortly.')}
              </span>
            ) : listLoading || !list ? (
              <span className="text-[12.5px] text-pdInk3">{t('messages_loading', 'Loading…')}</span>
            ) : !list.conversations.length ? (
              <span className="text-[12.5px] text-pdInk3">
                {t('messages_no_conversations', 'No messages yet. New conversations show here.')}
              </span>
            ) : (
              <div className="flex flex-col gap-[6px]">
                {list.conversations.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={item.id === conversation}
                    onClick={() => {
                      if (conversation === item.id) return;
                      setPicked(channel);
                      setConversation(item.id);
                    }}
                    className={clsx(
                      'flex flex-col gap-[2px] p-[8px] rounded-[10px] border text-start',
                      item.id === conversation
                        ? 'border-[#7357ff] bg-pdSurface2'
                        : 'border-pdLine hover:border-pdLine2'
                    )}
                  >
                    <span className="flex items-center gap-[6px] text-[12.5px]">
                      <span className="flex-1 min-w-0 truncate font-[700]">
                        {personName(item.participant)}
                      </span>
                      <span className="text-[11px] text-pdInk3 shrink-0">{when(item.updatedAt)}</span>
                    </span>
                    <span className="block text-[12px] text-pdInk3 truncate">
                      {item.snippet || t('messages_no_text_short', 'Attachment')}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </CardV2>

          {!conversation ? (
            <EmptyV2 title={t('messages_pick', 'Pick a conversation')}>
              {t('messages_pick_hint', 'Its messages and the reply box show here.')}
            </EmptyV2>
          ) : (
            <CardV2
              title={personName(thread?.participant || selected?.participant)}
              subtitle={t('messages_live', 'Updates every 20 seconds.')}
            >
              {threadError ? (
                <span className="text-[12.5px] text-pdInk3">
                  {t('messages_thread_error', 'The messages could not be read. Trying again shortly.')}
                </span>
              ) : !thread ? (
                <span className="text-[12.5px] text-pdInk3">{t('messages_loading', 'Loading…')}</span>
              ) : (
                <>
                  <div className="flex flex-col gap-[10px] max-h-[460px] overflow-auto pe-[4px]">
                    {!thread.messages.length ? (
                      <span className="text-[12.5px] text-pdInk3">{t('messages_none', 'No messages to show.')}</span>
                    ) : (
                      thread.messages.map((item) => <MessageBubble key={item.id} message={item} />)
                    )}
                    <div ref={bottom} />
                  </div>
                  {!thread.canReply && (
                    <div
                      role="status"
                      className="rounded-[10px] border border-pdLine2 bg-pdSurface2 px-[12px] py-[8px] text-[12.5px] text-pdInk3"
                    >
                      {thread.closesAt && windowHours
                        ? t(
                            'messages_window_closed',
                            'Replies are closed: more than {{hours}} hours have passed since their last message. The platform only accepts a reply after they message you again.',
                            { hours: windowHours }
                          )
                        : t(
                            'messages_window_none',
                            'Replies are closed: they have not messaged you recently. The platform only accepts a reply after they message you.'
                          )}
                      {current?.templates &&
                        ` ${t(
                          'messages_window_template',
                          'You can still send them an approved template.'
                        )}`}
                    </div>
                  )}
                  {!thread.canReply && current?.templates && channel && (
                    <TemplateSender
                      key={JSON.stringify([channel, conversation, thread.participant.id])}
                      channel={channel}
                      to={thread.participant.id}
                      notice={current.templateNotice}
                      onSent={() => Promise.allSettled([mutate(), reloadList()])}
                    />
                  )}
                  {thread.unknown && (
                    <div
                      role="status"
                      className="rounded-[10px] border border-pdLine2 bg-pdSurface2 px-[12px] py-[8px] text-[12.5px] text-pdInk3"
                    >
                      {t(
                        'messages_window_unknown',
                        "Their last message is older than the messages shown here, so the reply window can't be checked. The platform decides when you send."
                      )}
                    </div>
                  )}
                  <form onSubmit={send} className="flex flex-col gap-[6px]">
                    <div className="flex gap-[8px] items-end">
                      <textarea
                        className={clsx(inputV2, '!h-auto min-h-[60px] py-[8px] resize-y')}
                        value={message}
                        rows={2}
                        disabled={!thread.canReply || sending}
                        aria-label={t('messages_reply_label', 'Reply to {{name}}', {
                          name: personName(thread.participant),
                        })}
                        placeholder={
                          thread.canReply
                            ? t('messages_reply_placeholder', 'Write a reply')
                            : t('messages_reply_closed', 'Replies are closed for this conversation')
                        }
                        onChange={(e) => setMessage(e.target.value)}
                      />
                      <button
                        type="submit"
                        className={buttonV2.primary}
                        disabled={!thread.canReply || sending || !message.trim() || tooLong}
                      >
                        {sending ? t('messages_sending', 'Sending…') : t('messages_send', 'Send')}
                      </button>
                    </div>
                    {thread.canReply && (
                      <span className={clsx('text-[11px]', tooLong ? 'text-[#ff5a5f]' : 'text-pdInk3')}>
                        {thread.closesAt &&
                          t('messages_window_open', 'You can reply until {{date}}.', {
                            date: when(thread.closesAt),
                          })}
                        {!!limit && ` ${used}/${limit}`}
                      </span>
                    )}
                  </form>
                </>
              )}
            </CardV2>
          )}
        </div>
      )}
    </PageV2>
  );
};
