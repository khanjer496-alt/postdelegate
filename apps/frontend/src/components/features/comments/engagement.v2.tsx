'use client';

import { FC, FormEvent, useCallback, useState } from 'react';
import useSWR from 'swr';
import clsx from 'clsx';
import Link from 'next/link';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useToaster } from '@gitroom/react/toaster/toaster';
import {
  buttonV2,
  CardV2,
  EmptyV2,
  inputV2,
} from '@gitroom/frontend/components/features/ui/kit.v2';

// Mentions and public search of a channel, and replying to what they find
// (PD_FF_ENGAGEMENT). Shown as tabs of the Comments page.

interface EngagementChannel {
  id: string;
  name: string;
  picture: string | null;
  identifier: string;
  mentions: boolean;
  search: boolean;
  reply: boolean;
  replyMaxLength: number;
  searchLimitHint: string | null;
}

interface PlatformPost {
  id: string;
  text: string;
  username: string;
  createdAt: string;
  permalink?: string;
  mediaType?: string;
}

const when = (date: string) =>
  new Date(date).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

// the backend's message (a permission to reconnect for, a daily quota) is
// what the customer reads, so it travels in the error with the status
class EngagementError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

const useJson = <T,>() => {
  const fetch = useFetch();
  return useCallback(
    async (path: string) => {
      const response = await fetch(path);
      if (!response.ok) {
        const message = await response
          .json()
          .then((json: { message?: string | string[] }) =>
            Array.isArray(json.message) ? json.message[0] : json.message
          )
          .catch(() => undefined);
        throw new EngagementError(message || '', response.status);
      }
      return (await response.json()) as T;
    },
    [fetch]
  );
};

const useEngagementChannels = () =>
  useSWR('/comments/engagement/channels', useJson<EngagementChannel[]>(), {
    revalidateOnFocus: false,
  });

const useMentions = (channel?: string) =>
  useSWR<PlatformPost[], EngagementError>(
    channel ? `/comments/engagement/${channel}/mentions` : null,
    useJson<PlatformPost[]>(),
    { revalidateOnFocus: false, shouldRetryOnError: false }
  );

// every search counts against the platform's daily quota: it runs once per
// submit, never again on focus, reconnect or an error
const useSearchResults = (path: string | null) =>
  useSWR<PlatformPost[], EngagementError>(path, useJson<PlatformPost[]>(), {
    revalidateOnFocus: false,
    revalidateOnReconnect: false,
    revalidateIfStale: false,
    shouldRetryOnError: false,
  });

// 409: the channel needs a reconnect (a missing permission or an expired
// token), its fix is on the Channels page
const ErrorNotice: FC<{ error: EngagementError; fallback: string }> = ({
  error,
  fallback,
}) => {
  const t = useT();
  return (
    <div className="flex flex-wrap items-center gap-[8px] text-[12.5px] text-pdInk3">
      <span className="flex-1 min-w-[200px]">{error.message || fallback}</span>
      {error.status === 409 && (
        <Link href="/channels" className={buttonV2.ghost}>
          {t('engagement_open_channels', 'Open Channels')}
        </Link>
      )}
    </div>
  );
};

const PostRow: FC<{
  post: PlatformPost;
  channel: EngagementChannel;
}> = ({ post, channel }) => {
  const t = useT();
  const fetch = useFetch();
  const toaster = useToaster();
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const user = useUser();
  const canReply = channel.reply && (user?.role === 'ADMIN' || user?.role === 'SUPERADMIN');
  const [uncertain, setUncertain] = useState(false);
  const warning = t('engagement_unknown_reply', 'Check the conversation before sending again. Your reply may have gone through.');
  const [sent, setSent] = useState<string | null>(null);

  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || !canReply || uncertain || !message.trim()) return;
    setBusy(true);
    try {
      const response = await fetch(
        `/comments/engagement/${channel.id}/posts/${post.id}/reply`,
        { method: 'POST', body: JSON.stringify({ message }) }
      );
      const json = await response.json().catch(() => ({}));
      if (response.status >= 500 || (response.ok && (typeof json?.id !== 'string' || !json.id.trim()))) {
        setUncertain(true);
        return;
      }
      if (!response.ok) {
        toaster.show(
          (Array.isArray(json.message) ? json.message[0] : json.message) ||
            t('engagement_reply_failed', 'The reply was not sent. Try again.'),
          'warning'
        );
        return;
      }
      setSent(json.url || '');
      setMessage('');
      setOpen(false);
      toaster.show(t('engagement_reply_sent', 'Reply posted'), 'success');
    } catch {
      setUncertain(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-[6px]">
      <div className="flex items-start gap-[8px]">
        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-[6px] text-[12px]">
            <span className="font-[700]">@{post.username || '…'}</span>
            <span className="text-pdInk3">{when(post.createdAt)}</span>
            {sent !== null && (
              <span className="px-[6px] rounded-full bg-[#3ddc9726] text-[#3ddc97]">
                {t('engagement_replied', 'replied')}
              </span>
            )}
          </div>
          <p className="text-[13px] whitespace-pre-wrap break-words mt-[2px]">
            {post.text}
          </p>
        </div>
        <div className="flex gap-[6px] shrink-0">
          {post.permalink && (
            <a
              href={post.permalink}
              target="_blank"
              rel="noopener"
              className={buttonV2.ghost}
            >
              {t('engagement_open', 'Open')}
            </a>
          )}
          {canReply && (
            <button
              type="button"
              className={buttonV2.ghost}
              aria-expanded={open}
              disabled={busy}
              onClick={() => setOpen(!open)}
            >
              {t('comments_reply', 'Reply')}
            </button>
          )}
        </div>
      </div>
      {open && canReply && (
        <form onSubmit={send} className="flex flex-col gap-[8px]">
          <span className="text-[13px] font-semibold">
            {t('engagement_reply_placeholder', 'Reply as {{channel}}', { channel: channel.name })}
          </span>
          <div className="flex min-w-0 gap-[8px]">
            <input
              className={clsx(inputV2, 'min-w-0 flex-1')}
              value={message}
              disabled={busy}
              maxLength={channel.replyMaxLength}
              required
              autoFocus
              aria-label={t('comments_reply_label', 'Reply to @{{username}}', {
                username: post.username,
              })}
              placeholder={t(
                'engagement_reply_placeholder',
                'Reply as {{channel}}',
                { channel: channel.name }
              )}
              onChange={(e) => setMessage(e.target.value)}
            />
            <button
              type="submit"
              className={buttonV2.primary}
              disabled={busy || uncertain || !message.trim()}
            >
              {t('comments_send', 'Send')}
            </button>
          </div>
          {uncertain && (
            <div role="alert" className="flex flex-wrap items-center gap-2 text-[13px]">
              {warning}
              <button type="button" className={buttonV2.ghost} onClick={() => setUncertain(false)}>
                {t('engagement_reply_checked', 'I checked the conversation')}
              </button>
            </div>
          )}
        </form>
      )}
    </div>
  );
};

const PostList: FC<{
  posts: PlatformPost[];
  channel: EngagementChannel;
}> = ({ posts, channel }) => (
  <div className="flex flex-col gap-[14px]">
    {posts.map((post) => (
      <PostRow key={JSON.stringify([channel.id, post.id])} post={post} channel={channel} />
    ))}
  </div>
);

// the channels that can do this, and the one picked (the first until
// another one is picked)
const usePickedChannel = (can: 'mentions' | 'search') => {
  const { data, error } = useEngagementChannels();
  const [picked, setPicked] = useState<string>();
  const channels = data?.filter((item) => item[can]);
  const channel =
    channels?.find((item) => item.id === picked) || channels?.[0];
  return { channels, channel, error, setPicked };
};

const ChannelSelect: FC<{
  channels: EngagementChannel[];
  value?: string;
  onChange: (id: string) => void;
}> = ({ channels, value, onChange }) => {
  const t = useT();
  if (channels.length < 2) return null;
  return (
    <select
      aria-label={t('comments_channel', 'Channel')}
      className={clsx(inputV2, '!w-auto')}
      value={value || ''}
      onChange={(e) => onChange(e.target.value)}
    >
      {channels.map((item) => (
        <option key={item.id} value={item.id}>
          {item.name}
        </option>
      ))}
    </select>
  );
};

const NoChannel: FC<{ error?: Error }> = ({ error }) => {
  const t = useT();
  return error ? (
    <EmptyV2 title={t('comments_error', 'Comments could not be loaded')}>
      {t('comments_error_hint', 'Reload the page to try again.')}
    </EmptyV2>
  ) : (
    <EmptyV2 title={t('engagement_no_channels', 'No channel for this yet')}>
      {t(
        'engagement_no_channels_hint',
        'Connect a channel whose network shares mentions or public search, with those permissions allowed, to use this tab.'
      )}
    </EmptyV2>
  );
};

export const MentionsSection: FC = () => {
  const t = useT();
  const { channels, channel, error, setPicked } = usePickedChannel('mentions');
  const mentions = useMentions(channel?.id);

  if (!channels) {
    return error ? (
      <NoChannel error={error} />
    ) : (
      <span className="text-[12.5px] text-pdInk3">
        {t('comments_loading', 'Loading…')}
      </span>
    );
  }
  if (!channel) return <NoChannel />;

  return (
    <CardV2
      title={t('engagement_mentions_title', 'Mentions of {{channel}}', {
        channel: channel.name,
      })}
      subtitle={t(
        'engagement_mentions_hint',
        'Public posts where another account tagged this channel.'
      )}
      actions={
        <div className="flex gap-[8px]">
          <ChannelSelect
            channels={channels}
            value={channel.id}
            onChange={setPicked}
          />
          <button
            type="button"
            className={buttonV2.ghost}
            disabled={mentions.isValidating}
            onClick={() => mentions.mutate()}
          >
            {t('engagement_refresh', 'Refresh')}
          </button>
        </div>
      }
    >
      {mentions.error ? (
        <ErrorNotice
          error={mentions.error}
          fallback={t(
            'engagement_mentions_error',
            'The mentions could not be read. Try again in a moment.'
          )}
        />
      ) : !mentions.data ? (
        <span className="text-[12.5px] text-pdInk3">
          {t('comments_loading', 'Loading…')}
        </span>
      ) : !mentions.data.length ? (
        <span className="text-[12.5px] text-pdInk3">
          {t('engagement_no_mentions', 'No mentions yet.')}
        </span>
      ) : (
        <PostList posts={mentions.data} channel={channel} />
      )}
    </CardV2>
  );
};

export const SearchSection: FC = () => {
  const t = useT();
  const { channels, channel, error, setPicked } = usePickedChannel('search');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<'top' | 'recent'>('top');
  const [mode, setMode] = useState<'keyword' | 'topic'>('keyword');
  const [search, setSearch] = useState<{ channel: string; path: string } | null>(null);
  const path = search && search.channel === channel?.id ? search.path : null;
  const results = useSearchResults(path);

  if (!channels) {
    return error ? (
      <NoChannel error={error} />
    ) : (
      <span className="text-[12.5px] text-pdInk3">
        {t('comments_loading', 'Loading…')}
      </span>
    );
  }
  if (!channel) return <NoChannel />;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const q = query.trim();
    if (!q) return;
    const next = `/comments/engagement/${channel.id}/search?${new URLSearchParams(
      { q, sort, mode }
    ).toString()}`;
    // the same search again (after an error, or for fresh results) runs once
    // more, a new one runs by its new key
    if (next === path) {
      results.mutate();
    } else {
      setSearch({ channel: channel.id, path: next });
    }
  };

  return (
    <div className="flex flex-col gap-[16px] min-w-0">
      <CardV2
        title={t('engagement_search_title', 'Search public posts')}
        subtitle={channel.searchLimitHint || undefined}
        actions={
          <ChannelSelect
            channels={channels}
            value={channel.id}
            onChange={(id) => {
              setPicked(id);
              setSearch(null);
            }}
          />
        }
      >
        <form
          onSubmit={submit}
          className="grid grid-cols-[minmax(0,1fr)_auto_auto_auto] mobile:grid-cols-1 gap-[8px]"
        >
          <input
            className={inputV2}
            value={query}
            maxLength={100}
            required
            aria-label={t('engagement_search_query', 'Keyword or topic')}
            placeholder={t(
              'engagement_search_placeholder',
              'A keyword or a topic, e.g. coffee'
            )}
            onChange={(e) => setQuery(e.target.value)}
          />
          <select
            aria-label={t('engagement_search_mode', 'Search by')}
            className={clsx(inputV2, '!w-auto')}
            value={mode}
            onChange={(e) => setMode(e.target.value as 'keyword' | 'topic')}
          >
            <option value="keyword">{t('engagement_keyword', 'Keyword')}</option>
            <option value="topic">{t('engagement_topic', 'Topic tag')}</option>
          </select>
          <select
            aria-label={t('engagement_search_sort', 'Sort')}
            className={clsx(inputV2, '!w-auto')}
            value={sort}
            onChange={(e) => setSort(e.target.value as 'top' | 'recent')}
          >
            <option value="top">{t('engagement_top', 'Top')}</option>
            <option value="recent">{t('engagement_recent', 'Recent')}</option>
          </select>
          <button
            type="submit"
            className={buttonV2.primary}
            disabled={results.isValidating || !query.trim()}
          >
            {t('engagement_search', 'Search')}
          </button>
        </form>
      </CardV2>

      {path && (
        <CardV2 title={t('engagement_results', 'Results')}>
          {results.error ? (
            <ErrorNotice
              error={results.error}
              fallback={t(
                'engagement_search_error',
                'The search did not work. Try again in a moment.'
              )}
            />
          ) : !results.data ? (
            <span className="text-[12.5px] text-pdInk3">
              {t('comments_loading', 'Loading…')}
            </span>
          ) : !results.data.length ? (
            <span className="text-[12.5px] text-pdInk3">
              {t('engagement_no_results', 'No public posts found.')}
            </span>
          ) : (
            <PostList posts={results.data} channel={channel} />
          )}
        </CardV2>
      )}
    </div>
  );
};
