'use client';

import { useId, useState } from 'react';
import useSWR from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useModals } from '@gitroom/frontend/components/layout/new-modal';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { ReportButton } from './report.button';

type ReportableMembers = { members: { id: string; name: string }[] };

function useReportableMembers() {
  const fetch = useFetch();
  const user = useUser();
  return useSWR<ReportableMembers>(
    user?.orgId ? (['/content-reports/members', user.orgId] as const) : null,
    async ([path]) => {
      const response = await fetch(path);
      if (!response.ok) throw new Error('Could not load reportable members');
      return response.json();
    }
  );
}

function ReportMemberPicker() {
  const t = useT();
  const id = useId();
  const [memberId, setMemberId] = useState('');
  const { data, error, isLoading, mutate } = useReportableMembers();
  if (error) {
    return (
      <div className="flex flex-col items-start gap-2">
        <p role="alert">
          {t(
            'content_report_members_failed',
            'Could not load workspace members.'
          )}
        </p>
        <button
          type="button"
          className="min-h-[44px] underline"
          onClick={() => void mutate()}
        >
          {t('try_again', 'Try again')}
        </button>
      </div>
    );
  }
  if (isLoading || !data)
    return <p role="status">{t('loading', 'Loading…')}</p>;
  if (!data.members.length) {
    return (
      <p>
        {t(
          'content_report_no_members',
          'There are no other members in this workspace.'
        )}
      </p>
    );
  }
  return (
    <div className="flex min-w-0 flex-col items-start gap-3">
      <label htmlFor={id}>
        {t('content_report_workspace_member', 'Workspace member')}
      </label>
      <select
        id={id}
        value={memberId}
        onChange={(event) => setMemberId(event.target.value)}
        className="min-h-[44px] w-full rounded-[8px] border border-newInputBorder bg-newBgColorInner px-3 text-newTextColor"
      >
        <option value="">
          {t('content_report_select_member', 'Choose a member')}
        </option>
        {data.members.map((member, index) => (
          <option key={member.id} value={member.id}>
            {member.name ||
              t('content_report_unnamed_member', 'Unnamed member {{number}}', {
                number: index + 1,
              })}
          </option>
        ))}
      </select>
      {data.members.some((member) => member.id === memberId) && (
        <ReportButton targetType="USER" targetId={memberId} />
      )}
    </div>
  );
}

export function ReportMemberButton() {
  const t = useT();
  const { openModal } = useModals();
  const label = t('content_report_member', 'Report a workspace member');
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      className="mb-3 inline-flex min-h-[44px] items-center self-start text-start text-sm underline hover:text-textItemFocused"
      onClick={() =>
        openModal({
          title: label,
          size: 'min(440px, calc(100vw - 24px))',
          withCloseButton: true,
          children: <ReportMemberPicker />,
        })
      }
    >
      {label}
    </button>
  );
}
