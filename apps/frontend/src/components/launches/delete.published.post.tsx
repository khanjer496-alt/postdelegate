'use client';

import { FC, useCallback, useState } from 'react';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { Button } from '@gitroom/react/form/button';
import { useModals } from '@gitroom/frontend/components/layout/new-modal';
import { networkName } from '@gitroom/frontend/components/new-layout/v2/network.names';

// Whether deleting a post may also delete it on its network
// (PD_FF_ENGAGEMENT): a published post, a channel whose provider can delete
// there with its permission requested (deleteOnPlatform from the channel
// list), and an admin, like the admin-only route. A token granted without
// the permission is told to reconnect when the delete runs. Never for a
// repeating post: only its latest copy on the network is known.
export const offersDeleteOnPlatform = ({
  engagementOn,
  role,
  state,
  channel,
  repeats,
}: {
  engagementOn: boolean;
  role?: string;
  state?: string;
  channel?: { deleteOnPlatform?: boolean };
  repeats?: boolean;
}) =>
  engagementOn &&
  !!role &&
  role !== 'USER' &&
  state === 'PUBLISHED' &&
  !repeats &&
  !!channel?.deleteOnPlatform;

// the delete call: here only, or here and on the network
export const deletePostPath = (group: string, onPlatform: boolean) =>
  `/posts/${group}${onPlatform ? '/on-platform' : ''}`;

// Capture this before waiting for the confirmation. Never replace it with
// a fresh calendar row while the person is deciding.
export const publicationReceipt = (post: {
  id: string;
  releaseId?: string | null;
  updatedAt?: string | Date;
}) => JSON.stringify({
  postId: post.id,
  releaseId: post.releaseId,
  expectedUpdatedAt: post.updatedAt,
});

export const deleteConfirmed = (receipt: unknown, postId: string) =>
  !!postId && !!receipt && typeof receipt === 'object' &&
  'id' in receipt && receipt.id === postId;

export const UNKNOWN_DELETE =
  'Could not confirm removal. Check the network and refresh the calendar before trying again.';

// opens the confirmation below, the calendar card and the editor share it
export const useConfirmDeletePublished = () => {
  const modal = useModals();
  const t = useT();
  return useCallback(
    (channel: {
      identifier: string;
      deleteOnPlatformNotice?: string;
      deleteOnPlatformLabel?: string;
      deleteOnPlatformHint?: string;
    }) =>
      new Promise<{ onPlatform: boolean } | false>((resolve) => {
        const answer = (value: { onPlatform: boolean } | false) => {
          modal.closeById('delete-published-post');
          resolve(value);
        };
        modal.openModal({
          id: 'delete-published-post',
          title: t('are_you_sure', 'Are you sure?'),
          askClose: false,
          destructive: true,
          onClose: () => resolve(false),
          children: (
            <DeletePublishedPost
              network={networkName(channel.identifier)}
              notice={channel.deleteOnPlatformNotice}
              label={channel.deleteOnPlatformLabel}
              hint={channel.deleteOnPlatformHint}
              onAnswer={answer}
            />
          ),
        });
      }),
    [modal, t]
  );
};

// The delete confirmation of a published post whose channel can delete it on
// the network too (PD_FF_ENGAGEMENT): deleting it there is opt-in, unticked
// by default, so the usual delete still only removes it from PostDelegate.
export const DeletePublishedPost: FC<{
  network: string;
  // the channel's own note, e.g. an API cost (deleteOnPlatformNotice)
  notice?: string;
  // the channel's own words when its network does something else than
  // delete, e.g. unpublish (deleteOnPlatformLabel / deleteOnPlatformHint)
  label?: string;
  hint?: string;
  onAnswer: (answer: { onPlatform: boolean } | false) => void;
}> = ({ network, notice, label, hint, onAnswer }) => {
  const t = useT();
  const [onPlatform, setOnPlatform] = useState(false);
  return (
    <div className="flex flex-col gap-[16px] max-w-[600px]">
      <div>
        {t(
          'are_you_sure_you_want_to_delete_post',
          'Are you sure you want to delete post?'
        )}
      </div>
      <label className="flex items-start gap-[10px] cursor-pointer">
        <input
          type="checkbox"
          className="size-4 shrink-0 mt-[3px]"
          checked={onPlatform}
          onChange={(e) => setOnPlatform(e.target.checked)}
        />
        <span className="flex flex-col">
          <span className="font-[600]">
            {label ||
              t('delete_on_platform', 'Also delete it on {{network}}', {
                network,
              })}
          </span>
          <span className="text-[13px] text-textItemBlur">
            {hint ||
              t(
                'delete_on_platform_hint',
                'Removes the post from {{network}}, with the thread replies that were scheduled with it in PostDelegate. Other replies, such as automatic ones, may stay. This cannot be undone.',
                { network }
              )}
          </span>
          {!!notice && (
            <span className="text-[13px] text-textItemBlur">{notice}</span>
          )}
        </span>
      </label>
      <div className="flex gap-[12px]">
        <Button
          className="!bg-red-800 text-white"
          onClick={() => onAnswer({ onPlatform })}
        >
          {t('yes_delete_it', 'Yes, delete it!')}
        </Button>
        <Button onClick={() => onAnswer(false)}>
          {t('no_cancel', 'No, cancel!')}
        </Button>
      </div>
    </div>
  );
};
