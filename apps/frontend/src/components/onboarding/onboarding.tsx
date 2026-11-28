'use client';

import { FC, useCallback, useEffect, useRef } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import useSWR, { useSWRConfig } from 'swr';
import { useModals } from '@gitroom/frontend/components/layout/new-modal';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { OnboardingModal } from '@gitroom/frontend/components/onboarding/onboarding.modal';
import { useCreatePost } from '@gitroom/frontend/components/launches/new.post';
import { useIntegrationList } from '@gitroom/frontend/components/launches/helpers/use.integration.list';

// same SWR key and loader as the sidebar and the command palette
const useSets = () => {
  const fetch = useFetch();
  const load = useCallback(async () => (await fetch('/sets')).json(), []);
  return useSWR('sets', load, {
    revalidateOnFocus: false,
    revalidateOnReconnect: false,
    revalidateIfStale: false,
    revalidateOnMount: true,
    refreshWhenHidden: false,
    refreshWhenOffline: false,
  });
};

export const Onboarding: FC = () => {
  const query = useSearchParams();
  const modal = useModals();
  const router = useRouter();
  const modalOpen = useRef(false);
  const t = useT();

  // this sits outside the calendar, so the composer gets its channels and
  // sets like the sidebar's New post button does
  const { data: integrations } = useIntegrationList();
  const { data: sets } = useSets();
  const { mutate } = useSWRConfig();
  const reloadCalendarView = useCallback(() => {
    mutate((key: string) => typeof key === 'string' && key.startsWith('/posts-'));
  }, [mutate]);
  const createPost = useCreatePost({
    integrations: integrations || [],
    sets: sets || [],
    reloadCalendarView,
  });
  const latestCreatePost = useRef(createPost);
  latestCreatePost.current = createPost;
  // "Write your first post" opens the composer once the onboarding is closed
  const writeAfterClose = useRef(false);

  const handleClose = useCallback(() => {
    modal.closeAll();
    router.push('/launches');
  }, [modal, router]);

  const writeFirstPost = useCallback(() => {
    writeAfterClose.current = true;
    handleClose();
  }, [handleClose]);

  useEffect(() => {
    const onboarding = query.get('onboarding');
    if (!onboarding) {
      if (modalOpen.current) {
        modalOpen.current = false;
        modal.closeAll();
      }
      if (writeAfterClose.current) {
        writeAfterClose.current = false;
        latestCreatePost.current();
      }
      return;
    }
    if (modalOpen.current) {
      return;
    }
    modalOpen.current = true;
    modal.openModal({
      // title: t('onboarding', 'Welcome to PostDelegate'),
      withCloseButton: true,
      closeOnEscape: false,
      removeLayout: true,
      askClose: true,
      fullScreen: true,
      onClose: handleClose,
      children: (
        <OnboardingModal onClose={handleClose} onWritePost={writeFirstPost} />
      ),
    });
  }, [query, handleClose, writeFirstPost, t]);
  
  return null;
};
