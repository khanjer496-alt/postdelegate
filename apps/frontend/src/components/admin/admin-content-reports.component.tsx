'use client';

import { useState } from 'react';
import useSWR from 'swr';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { Button } from '@gitroom/react/form/button';
import { useT } from '@gitroom/react/translation/get.transation.service.client';

type ReportStatus = 'OPEN' | 'RESOLVED' | 'DISMISSED';

type ContentReport = {
  id: string;
  organizationId: string;
  targetType:
    | 'POST'
    | 'MEDIA'
    | 'USER'
    | 'AI_OUTPUT'
    | 'PREVIEW_POST'
    | 'PREVIEW_COMMENT'
    | 'PREVIEW_USER';
  targetId: string | null;
  previewId: string | null;
  source: 'AGENT' | 'STUDIO' | null;
  reason: 'ABUSE' | 'UNSAFE' | 'SPAM' | 'PRIVACY' | 'OTHER';
  details: string | null;
  status: ReportStatus;
  createdAt: string;
  updatedAt: string;
};

const REPORTS_PATH = '/admin/content-reports';
const PAGE_SIZE = 20;

function useAdminContentReports(page: number) {
  const fetch = useFetch();
  return useSWR<{ reports: ContentReport[]; total: number }>(
    `${REPORTS_PATH}?page=${page}`,
    async (path: string) => {
      const response = await fetch(path);
      if (!response.ok) throw new Error('Could not load content reports');
      return response.json();
    }
  );
}

function ContentReportsQueue() {
  const fetch = useFetch();
  const t = useT();
  const [page, setPage] = useState(0);
  const [pendingId, setPendingId] = useState('');
  const [failedId, setFailedId] = useState('');
  const { data, isLoading, error, mutate } = useAdminContentReports(page);

  const statuses = {
    OPEN: t('content_report_status_open', 'Open'),
    RESOLVED: t('content_report_status_resolved', 'Resolved'),
    DISMISSED: t('content_report_status_dismissed', 'Dismissed'),
  };
  const reasons = {
    ABUSE: t('content_report_abuse', 'Harassment or abuse'),
    UNSAFE: t('content_report_unsafe', 'Unsafe or offensive content'),
    SPAM: t('content_report_spam', 'Spam or scam'),
    PRIVACY: t('content_report_privacy', 'Privacy concern'),
    OTHER: t('content_report_other', 'Other'),
  };
  const targets = {
    POST: t('content_report_target_post', 'Post'),
    MEDIA: t('content_report_target_media', 'Media'),
    USER: t('content_report_target_member', 'Workspace member'),
    AI_OUTPUT: t('content_report_target_ai_output', 'AI output'),
    PREVIEW_POST: t('content_report_target_preview_post', 'Shared post'),
    PREVIEW_COMMENT: t(
      'content_report_target_preview_comment',
      'Preview comment'
    ),
    PREVIEW_USER: t('content_report_target_preview_user', 'Preview commenter'),
  };

  const update = async (id: string, status: ReportStatus) => {
    setPendingId(id);
    setFailedId('');
    try {
      const response = await fetch(
        `${REPORTS_PATH}/${encodeURIComponent(id)}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ status }),
        }
      );
      if (!response.ok) throw new Error('Could not update content report');
      await mutate(
        (current) =>
          current && {
            ...current,
            reports: current.reports.map((report) =>
              report.id === id ? { ...report, status } : report
            ),
          },
        { revalidate: false }
      );
    } catch {
      setFailedId(id);
    } finally {
      setPendingId('');
    }
  };

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <h2 className="text-[20px] font-[600]">
        {t('content_reports_admin_title', 'Content reports')}
      </h2>
      {isLoading && <p role="status">{t('loading', 'Loading…')}</p>}
      {error && (
        <div className="flex flex-wrap items-center gap-2">
          <p role="alert">
            {t(
              'content_reports_admin_failed',
              'Could not load content reports.'
            )}
          </p>
          <Button secondary={true} onClick={() => void mutate()}>
            {t('try_again', 'Try again')}
          </Button>
        </div>
      )}
      {data && !data.reports.length && (
        <p>{t('content_reports_empty', 'No content reports yet.')}</p>
      )}
      <ul className="flex min-w-0 flex-col gap-3">
        {data?.reports.map((report) => (
          <li
            key={report.id}
            className="flex min-w-0 flex-col gap-2 rounded-[10px] border border-newBorder p-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-[600]">
                {targets[report.targetType]} · {reasons[report.reason]}
              </h3>
              <span
                role="status"
                className="rounded-[6px] bg-newBgLineColor px-2 py-1 text-sm"
              >
                {statuses[report.status]}
              </span>
            </div>
            <div className="flex flex-wrap gap-x-3 gap-y-1 break-all text-sm text-textItemBlur">
              <time dateTime={report.createdAt}>
                {new Date(report.createdAt).toLocaleString()}
              </time>
              <span>
                {t('workspace', 'Workspace')} {report.organizationId}
              </span>
              {report.targetId && (
                <span>
                  {t('content_report_target_id', 'Target ID')} {report.targetId}
                </span>
              )}
              {report.previewId && (
                <span>
                  {t('content_report_preview_id', 'Preview ID')}{' '}
                  {report.previewId}
                </span>
              )}
              {report.source === 'AGENT' && <span>{t('agent', 'Agent')}</span>}
              {report.source === 'STUDIO' && (
                <span>{t('studio', 'Studio')}</span>
              )}
            </div>
            {report.details && (
              <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">
                {report.details}
              </p>
            )}
            {failedId === report.id && (
              <p role="alert">
                {t(
                  'content_report_update_failed',
                  'Could not update this report. Try again.'
                )}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              {report.status === 'OPEN' ? (
                <>
                  <Button
                    secondary={true}
                    disabled={!!pendingId}
                    onClick={() => void update(report.id, 'RESOLVED')}
                  >
                    {t('content_report_resolve', 'Resolve')}
                  </Button>
                  <Button
                    secondary={true}
                    disabled={!!pendingId}
                    onClick={() => void update(report.id, 'DISMISSED')}
                  >
                    {t('content_report_dismiss', 'Dismiss')}
                  </Button>
                </>
              ) : (
                <Button
                  secondary={true}
                  disabled={!!pendingId}
                  onClick={() => void update(report.id, 'OPEN')}
                >
                  {t('content_report_reopen', 'Reopen')}
                </Button>
              )}
            </div>
          </li>
        ))}
      </ul>
      {data && (page > 0 || data.total > (page + 1) * PAGE_SIZE) && (
        <nav
          className="flex flex-wrap gap-2"
          aria-label={t('content_reports_pagination', 'Content report pages')}
        >
          <Button
            secondary={true}
            disabled={!!pendingId || page === 0}
            onClick={() => setPage(page - 1)}
          >
            {t('previous', 'Previous')}
          </Button>
          <Button
            secondary={true}
            disabled={!!pendingId || data.total <= (page + 1) * PAGE_SIZE}
            onClick={() => setPage(page + 1)}
          >
            {t('next', 'Next')}
          </Button>
        </nav>
      )}
    </div>
  );
}

export function AdminContentReportsComponent() {
  const user = useUser();
  const t = useT();
  if (!user?.isSuperAdmin || user.impersonate) {
    return (
      <p>
        {t(
          'content_reports_admin_only',
          'Only PostDelegate administrators can view content reports.'
        )}
      </p>
    );
  }
  return <ContentReportsQueue />;
}
