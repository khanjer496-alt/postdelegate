import React, { FC, useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useIntegrationList } from '@gitroom/frontend/components/launches/helpers/use.integration.list';
import { IntegrationContext } from '@gitroom/frontend/components/launches/helpers/use.integration';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { continueProviderList } from '@gitroom/frontend/components/new-launch/providers/continue-provider/list';
import { newDayjs } from '@gitroom/frontend/components/layout/set.timezone';
import { useModals } from '@gitroom/frontend/components/layout/new-modal';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { errorMessage } from '@gitroom/frontend/components/launches/import/import.posts.modal';
export const Null: FC<{
  onSave: (data: any) => Promise<void>;
  existingId: string[];
}> = () => null;
export const ContinueProvider: FC = () => {
  const { data: integrations, mutate } = useIntegrationList();
  const searchParams = useSearchParams();
  const added = searchParams.get('added');
  const continueId = searchParams.get('continue');
  const router = useRouter();
  // Clear the picker on cancellation too. Otherwise a second attempt with
  // the same URL never remounts the modal.
  const clearContinuation = useCallback(() => {
    const url = new URL(window.location.href);
    url.searchParams.delete('added');
    url.searchParams.delete('continue');
    router.replace(url.pathname + url.search + url.hash);
  }, [router]);
  const Provider = useMemo(() => {
    if (!added) {
      return Null;
    }
    return (
      continueProviderList[added as keyof typeof continueProviderList] || Null
    );
  }, [added]);

  if (!added || !continueId || !integrations) {
    return null;
  }

  return (
    <ContinueModal
      refreshList={mutate}
      onClose={clearContinuation}
      added={added}
      continueId={continueId}
      integrations={integrations.map((p: any) => p.internalId)}
      provider={Provider}
    />
  );
};

const ModalContent: FC<{
  continueId: string;
  added: any;
  provider: any;
  closeModal: () => void;
  integrations: string[];
}> = ({ continueId, added, provider: Provider, closeModal, integrations }) => {
  const fetch = useFetch();
  const toaster = useToaster();
  const t = useT();
  const [isSaving, setIsSaving] = useState(false);

  // the modal stays open on a failure, so the page can be picked again
  const onSave = useCallback(
    async (data: any) => {
      setIsSaving(true);
      try {
        const response = await fetch(
          `/integrations/provider/${continueId}/connect`,
          {
            method: 'POST',
            body: JSON.stringify(data),
          }
        );
        if (!response.ok) {
          toaster.show(
            await errorMessage(
              response,
              t('error_occurred', 'An error occurred. Please try again.')
            ),
            'warning'
          );
          return;
        }
        closeModal();
      } catch (e) {
        toaster.show(
          t('error_occurred', 'An error occurred. Please try again.'),
          'warning'
        );
      } finally {
        setIsSaving(false);
      }
    },
    [continueId, closeModal, toaster, t]
  );

  return (
    <IntegrationContext.Provider
      value={{
        date: newDayjs(),
        value: [],
        allIntegrations: [],
        integration: {
          editor: 'normal',
          additionalSettings: '',
          display: '',
          time: [
            {
              time: 0,
            },
          ],
          id: continueId,
          type: '',
          name: '',
          picture: '',
          inBetweenSteps: true,
          changeNickName: false,
          changeProfilePicture: false,
          identifier: added,
        },
      }}
    >
      <Provider
        onSave={onSave}
        existingId={integrations}
        isSaving={isSaving}
      />
    </IntegrationContext.Provider>
  );
};

const ContinueModal: FC<{
  continueId: string;
  added: any;
  provider: any;
  integrations: string[];
  refreshList: () => void;
  onClose: () => void;
}> = (props) => {
  const modals = useModals();

  useEffect(() => {
    modals.openModal({
      title: 'Configure Channel',
      onClose: props.onClose,
      children: (close) => (
        <ModalContent
          {...props}
          closeModal={() => {
            props.refreshList();
            close();
          }}
        />
      ),
    });
  }, []);

  return null;
};
