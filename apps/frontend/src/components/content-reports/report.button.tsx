'use client';

import { FormEvent, useId, useRef, useState } from 'react';
import clsx from 'clsx';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { Button } from '@gitroom/react/form/button';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useModals } from '@gitroom/frontend/components/layout/new-modal';

type ReportButtonProps = {
  targetType:
    | 'POST'
    | 'MEDIA'
    | 'USER'
    | 'AI_OUTPUT'
    | 'PREVIEW_POST'
    | 'PREVIEW_COMMENT'
    | 'PREVIEW_USER';
  targetId?: string;
  source?: 'AGENT' | 'STUDIO';
  previewId?: string;
  className?: string;
  label?: string;
};

const REPORT_DETAILS_LIMIT = 1000;

function ReportForm({
  targetType,
  targetId,
  source,
  previewId,
  close,
}: ReportButtonProps & { close: () => void }) {
  const fetch = useFetch();
  const t = useT();
  const id = useId();
  const [reason, setReason] = useState('');
  const [details, setDetails] = useState('');
  const [pending, setPending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState(false);
  const sending = useRef(false);
  const isAiReport = targetType === 'AI_OUTPUT';
  const trimmedDetails = details.trim();
  const canSubmit = !!reason && (!isAiReport || !!trimmedDetails);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canSubmit || sending.current || sent) return;
    sending.current = true;
    setPending(true);
    setError(false);
    try {
      const response = await fetch(
        previewId
          ? `/public/posts/${encodeURIComponent(previewId)}/reports`
          : '/content-reports',
        {
          method: 'POST',
          body: JSON.stringify({
            targetType,
            targetId,
            source,
            reason,
            details: trimmedDetails || undefined,
          }),
        }
      );
      if (!response.ok) throw new Error('Could not submit a content report');
      setSent(true);
    } catch {
      setError(true);
    } finally {
      sending.current = false;
      setPending(false);
    }
  };

  if (sent) {
    return (
      <div className="flex flex-col items-start gap-4">
        <p role="status">
          {t('content_report_received', 'PostDelegate received your report.')}
        </p>
        <Button secondary={true} className="min-h-[44px]" onClick={close}>
          {t('close', 'Close')}
        </Button>
      </div>
    );
  }

  return (
    <form className="flex min-w-0 flex-col gap-4" onSubmit={submit}>
      <label className="flex min-w-0 flex-col gap-2" htmlFor={`${id}-reason`}>
        {t('content_report_reason', 'Reason')}
        <select
          id={`${id}-reason`}
          required
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          className="min-h-[44px] w-full rounded-[8px] border border-newInputBorder bg-newBgColorInner px-3 text-newTextColor"
        >
          <option value="">
            {t('content_report_select_reason', 'Choose a reason')}
          </option>
          <option value="ABUSE">
            {t('content_report_abuse', 'Harassment or abuse')}
          </option>
          <option value="UNSAFE">
            {t('content_report_unsafe', 'Unsafe or offensive content')}
          </option>
          <option value="SPAM">
            {t('content_report_spam', 'Spam or scam')}
          </option>
          <option value="PRIVACY">
            {t('content_report_privacy', 'Privacy concern')}
          </option>
          <option value="OTHER">{t('content_report_other', 'Other')}</option>
        </select>
      </label>
      <label className="flex min-w-0 flex-col gap-2" htmlFor={`${id}-details`}>
        {isAiReport
          ? t('content_report_ai_details', 'What should we review?')
          : t('content_report_details', 'Details (optional)')}
        <textarea
          id={`${id}-details`}
          rows={3}
          maxLength={REPORT_DETAILS_LIMIT}
          required={isAiReport}
          aria-describedby={isAiReport ? `${id}-details-hint` : undefined}
          value={details}
          onChange={(event) => setDetails(event.target.value)}
          className="w-full resize-y rounded-[8px] border border-newInputBorder bg-newBgColorInner p-3 text-newTextColor"
        />
      </label>
      {isAiReport && (
        <p id={`${id}-details-hint`} className="text-sm text-textItemBlur">
          {t(
            'content_report_ai_details_hint',
            'Tell us where to find the output or include a short excerpt you want us to review.'
          )}
        </p>
      )}
      {error && (
        <p role="alert">
          {t('content_report_failed', 'Could not send your report. Try again.')}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <Button secondary={true} className="min-h-[44px]" onClick={close}>
          {t('cancel', 'Cancel')}
        </Button>
        <Button
          type="submit"
          className="min-h-[44px]"
          disabled={!canSubmit || pending}
          loading={pending}
        >
          {t('content_report_send', 'Send report')}
        </Button>
      </div>
    </form>
  );
}

export function ReportButton(props: ReportButtonProps) {
  const t = useT();
  const { openModal } = useModals();
  const labels = {
    POST: t('content_report_post', 'Report post'),
    MEDIA: t('content_report_media', 'Report media'),
    USER: t('content_report_user', 'Report user'),
    AI_OUTPUT: t('content_report_ai_output', 'Report AI output'),
    PREVIEW_POST: t('content_report_post', 'Report post'),
    PREVIEW_COMMENT: t('content_report_comment', 'Report comment'),
    PREVIEW_USER: t('content_report_user', 'Report user'),
  };
  const label = props.label || labels[props.targetType];

  return (
    <button
      type="button"
      aria-haspopup="dialog"
      className={clsx(
        'inline-flex min-h-[36px] items-center rounded-[8px] px-2 py-1 text-start text-sm text-textItemBlur hover:bg-boxHover hover:text-newTextColor mobile:min-h-[44px]',
        props.className
      )}
      onClick={(event) => {
        event.stopPropagation();
        openModal({
          title: label,
          size: 'min(440px, calc(100vw - 24px))',
          closeOnClickOutside: false,
          children: (close) => <ReportForm {...props} close={close} />,
        });
      }}
    >
      {label}
    </button>
  );
}
