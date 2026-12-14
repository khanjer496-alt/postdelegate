'use client';

import { FC, useState } from 'react';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { Button } from '@gitroom/react/form/button';

// The delete confirmation of a published post whose channel can delete it on
// the network too (PD_FF_ENGAGEMENT): deleting it there is opt-in, unticked
// by default, so the usual delete still only removes it from PostDelegate.
export const DeletePublishedPost: FC<{
  network: string;
  onAnswer: (answer: { onPlatform: boolean } | false) => void;
}> = ({ network, onAnswer }) => {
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
            {t('delete_on_platform', 'Also delete it on {{network}}', {
              network,
            })}
          </span>
          <span className="text-[13px] text-textItemBlur">
            {t(
              'delete_on_platform_hint',
              'Removes the post from {{network}}, with the thread replies PostDelegate published under it. This cannot be undone.',
              { network }
            )}
          </span>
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
