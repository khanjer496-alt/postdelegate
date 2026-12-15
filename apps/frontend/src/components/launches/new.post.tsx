'use client';

import React, { useCallback, useRef } from 'react';
import Link from 'next/link';
import { useModals } from '@gitroom/frontend/components/layout/new-modal';
import { fromUtc } from '@gitroom/frontend/components/layout/set.timezone';
import {
  Integrations,
  useCalendar,
} from '@gitroom/frontend/components/launches/calendar.context';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { SetSelectionModal } from '@gitroom/frontend/components/launches/calendar';
import { AddEditModal } from '@gitroom/frontend/components/new-launch/add.edit.modal';
import { HandledResponseError } from '@gitroom/helpers/utils/custom.fetch.func';
import {
  isChannelConnected,
  isChannelReady,
  isPostingChannel,
} from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.state';
import { useCanOpenMessages } from '@gitroom/frontend/components/features/feature.flags.client';
import { Button } from '@gitroom/react/form/button';

// Opens the composer on the next free slot. The Create Post button and the
// getting started checklist read channels, sets and reload from the calendar;
// the quick menu lives outside the calendar and passes its own.
export const useCreatePost = (
  source?: {
    integrations: Integrations[];
    sets: { name: string; id: string; content: string[] }[];
    reloadCalendarView: () => void;
  },
  firstPost = false
) => {
  const fetch = useFetch();
  const { openModal, closeAll } = useModals();
  const calendar = useCalendar();
  const { integrations, sets, reloadCalendarView } = source || calendar;
  const t = useT();

  const canOpenMessages = useCanOpenMessages();
  const loadingSlot = useRef(false);
  const createAPost = useCallback(async () => {
    if (loadingSlot.current) return;

    // A reconnecting channel still accepts drafts in the normal composer.
    // The first-post action should only suggest a ready destination.
    const posting = integrations.filter(isPostingChannel);
    const connected = posting.filter(
      (channel) => channel.id && isChannelConnected(channel)
    );
    const ready = connected.filter(isChannelReady);
    if (!connected.length || (firstPost && !ready.length)) {
      openModal({
        title: t('create_new_post', 'Create Post'),
        size: '420px',
        children: (close) => (
          <div className="flex flex-col gap-[16px]">
            <p role="alert">
              {connected.length
                ? t('reconnect_channel', 'Reconnect channel')
                : t('checklist_needs_channel', 'Connect a channel first')}
            </p>
            <Link
              href="/channels"
              onClick={close}
              className="inline-flex items-center justify-center min-h-[44px] rounded-[8px] bg-btnCta text-btnCtaText font-[600]"
            >
              {t('channels', 'Channels')}
            </Link>
            {canOpenMessages && integrations.some((channel) => channel.messagingOnly) && (
              <Link href="/messages" onClick={close} className="min-h-[44px] text-center underline">
                {t('messages', 'Messages')}
              </Link>
            )}
          </div>
        ),
      });
      return;
    }

    const set: any = !sets.length
      ? undefined
      : await new Promise((resolve) => {
          openModal({
            title: t('select_set', 'Select a Set'),
            closeOnClickOutside: true,
            closeOnEscape: true,
            withCloseButton: false,
            onClose: () => resolve('exit'),
            classNames: {
              modal: 'text-textColor',
            },
            children: (
              <SetSelectionModal
                sets={sets}
                onSelect={(selectedSet) => {
                  resolve(selectedSet);
                  closeAll();
                }}
                onContinueWithoutSet={() => {
                  resolve(undefined);
                  closeAll();
                }}
              />
            ),
          });
        });

    if (set === 'exit') return;

    // A set already selects its own channels. Selecting the same id twice
    // toggles it off, and a second channel must never be added implicitly.
    const selected =
      firstPost && !set && connected.length === 1 ? ready[0] : undefined;
    loadingSlot.current = true;
    try {
      const response = await fetch(
        selected
          ? `/posts/find-slot/${encodeURIComponent(selected.id)}`
          : '/posts/find-slot'
      );
      // fromUtc(undefined) means now, which could publish a scheduled post
      // immediately. A failed slot lookup must never open that composer.
      const date = response.ok ? (await response.json())?.date : undefined;
      const slot = typeof date === 'string' ? fromUtc(date) : null;
      if (
        !slot?.isValid() ||
        slot.valueOf() <= Date.now() ||
        // The API returns a UTC timestamp. Reject a missing time or a date
        // dayjs normalized into a different month, such as February 31.
        slot.utc().format('YYYY-MM-DDTHH:mm:ss') !== date.slice(0, 19)
      ) {
        throw new Error('No future posting time');
      }

      openModal({
        id: 'add-edit-modal',
        closeOnClickOutside: false,
        removeLayout: true,
        closeOnEscape: false,
        withCloseButton: false,
        askClose: true,
        fullScreen: true,
        classNames: {
          modal: 'w-[100%] max-w-[1400px] text-textColor',
        },
        children: (
          <AddEditModal
            allIntegrations={posting.map((p) => ({
              ...p,
            }))}
            {...(set?.content ? { set: JSON.parse(set.content) } : {})}
            selectedChannels={selected ? [selected.id] : undefined}
            reopenModal={createAPost}
            mutate={reloadCalendarView}
            integrations={posting}
            date={slot}
          />
        ),
        size: '80%',
        title: ``,
      });
    } catch (error) {
      if (error instanceof HandledResponseError) return;
      openModal({
        title: t('create_new_post', 'Create Post'),
        size: '420px',
        children: (close) => (
          <div className="flex flex-col gap-[16px]">
            <p role="alert">{t('error_occurred', 'An error occurred. Please try again.')}</p>
            <Button
              type="button"
              className="min-h-[44px] rounded-[8px]"
              onClick={() => {
                close();
                void createAPost();
              }}
            >
              {t('try_again', 'Try again')}
            </Button>
          </div>
        ),
      });
    } finally {
      loadingSlot.current = false;
    }
  }, [integrations, sets, reloadCalendarView, firstPost, fetch, openModal, closeAll, t, canOpenMessages]);

  return createAPost;
};

export const NewPost = () => {
  const createAPost = useCreatePost();
  const t = useT();
  return (
    <button
      onClick={createAPost}
      className="text-btnCtaText font-[600] flex-1 pt-[12px] pb-[14px] ps-[16px] pe-[20px] group-[.sidebar]:p-0 min-h-[44px] max-h-[44px] rounded-[10px] bg-btnCta shadow-cta hover:bg-btnCtaHover transition-colors flex justify-center items-center gap-[5px] outline-none"
    >
      <svg
        xmlns="http://www.w3.org/2000/svg"
        width="21"
        height="20"
        viewBox="0 0 21 20"
        fill="none"
        className="min-w-[21px] min-h-[20px]"
      >
        <path
          d="M10.5001 4.16699V15.8337M4.66675 10.0003H16.3334"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <div className="flex-1 text-start text-[14px] group-[.sidebar]:hidden">
        {t('create_new_post', 'Create Post')}
      </div>
    </button>
  );
};
