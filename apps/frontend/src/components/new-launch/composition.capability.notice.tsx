'use client';

import { useT } from '@gitroom/react/translation/get.transation.service.client';

// notices: what the picked channels' providers say up front (composerNotice)
export const CompositionCapabilityNotice = ({ commentsUnavailable, analyticsUnavailable, notices = [] }: {
  commentsUnavailable: boolean;
  analyticsUnavailable: boolean;
  notices?: string[];
}) => {
  const t = useT();
  if (!commentsUnavailable && !analyticsUnavailable && !notices.length) return null;
  return (
    <div role="status" className="rounded-[8px] bg-newSettings p-[12px] text-[13px] text-textColor">
      {notices.map((notice) => <p key={notice}>{notice}</p>)}
      {analyticsUnavailable && <p>{t('composition_analytics_unavailable', 'Analytics are off for this selection.')}</p>}
      {commentsUnavailable && <p>{t('composition_replies_unavailable', 'New replies are off; saved entries remain editable.')}</p>}
    </div>
  );
};
