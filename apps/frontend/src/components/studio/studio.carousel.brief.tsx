'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { HandledResponseError } from '@gitroom/helpers/utils/custom.fetch.func';
import { useImportProductBrief } from '@gitroom/frontend/components/launches/generator/use.import.product.brief';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { CAROUSEL_BRIEF_CHARS } from '@gitroom/nestjs-libraries/dtos/studio/carousel.limits';

const inputClass =
  'w-full rounded-[8px] border border-newTableBorder bg-newBgColorInner px-[12px] text-[14px] text-textColor outline-none focus-visible:ring-2 focus-visible:ring-btnPrimary';

export function StudioCarouselBrief({
  label,
  brief,
  placeholder,
  onChange,
  onImportingChange,
  importDisabled,
}: {
  label: string;
  brief: string;
  placeholder?: string;
  onChange: (brief: string) => void;
  onImportingChange: (importing: boolean) => void;
  importDisabled: boolean;
}) {
  const t = useT();
  const linkId = useId();
  const briefId = useId();
  const briefField = useRef<HTMLTextAreaElement>(null);
  const request = useRef<AbortController | null>(null);
  const [link, setLink] = useState('');
  const [feedback, setFeedback] = useState<{
    role: 'alert' | 'status';
    message: string;
  }>();
  const { trigger, isMutating } = useImportProductBrief();

  useEffect(
    () => () => {
      if (request.current) {
        request.current.abort();
        onImportingChange(false);
      }
    },
    [onImportingChange]
  );

  const importBrief = async () => {
    const url = link.trim();
    if (!url || request.current || importDisabled) {
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    request.current = controller;
    onImportingChange(true);
    setFeedback(undefined);
    try {
      const { description } = await trigger({ url, signal });
      const field = briefField.current;
      if (signal.aborted || !field) {
        return;
      }

      // Read the field after the request so edits made while it was pending
      // are still the beginning of the brief.
      const existing = field.value.trimEnd();
      let shortened = false;
      if (!existing.includes(description)) {
        const prefix = existing ? existing + '\n\n' : '';
        const room = Math.max(0, CAROUSEL_BRIEF_CHARS - prefix.length);
        const excerpt = description
          .slice(0, room)
          .replace(/[\uD800-\uDBFF]$/, '')
          .trimEnd();
        if (!excerpt) {
          setFeedback({
            role: 'alert',
            message: t(
              'studio_product_brief_full',
              'The brief is full. Shorten your notes and try again.'
            ),
          });
          return;
        }
        shortened = excerpt.length < description.length;
        onChange(prefix + excerpt);
      }

      setLink('');
      field.focus();
      setFeedback({
        role: 'status',
        message: shortened
          ? t(
              'studio_product_brief_shortened',
              'Product brief added and shortened to fit. You can edit it before generating.'
            )
          : t(
              'product_brief_added',
              'Product brief added. You can edit it before generating.'
            ),
      });
    } catch (error) {
      if (!signal.aborted && !(error instanceof HandledResponseError)) {
        setFeedback({
          role: 'alert',
          message: t(
            'product_brief_import_failed',
            'Could not import a description. Try another public website or App Store link.'
          ),
        });
      }
    } finally {
      request.current = null;
      if (!signal.aborted) {
        onImportingChange(false);
      }
    }
  };

  return (
    <div className="flex min-w-0 flex-col gap-[10px]">
      <div className="flex flex-col gap-[8px] sm:flex-row sm:items-end">
        <div className="flex min-w-0 flex-1 flex-col gap-[6px]">
          <label htmlFor={linkId} className="text-[14px]">
            {t('product_brief_link', 'Website or App Store link')}
          </label>
          <input
            id={linkId}
            inputMode="url"
            autoComplete="url"
            placeholder="https://"
            maxLength={2048}
            value={link}
            disabled={isMutating || importDisabled}
            onChange={(event) => {
              setLink(event.target.value);
              setFeedback(undefined);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                void importBrief();
              }
            }}
            className={inputClass + ' h-[40px] disabled:opacity-50'}
          />
        </div>
        <button
          type="button"
          onClick={importBrief}
          disabled={!link.trim() || isMutating || importDisabled}
          className="h-[40px] shrink-0 rounded-[8px] bg-btnSimple px-[14px] text-[14px] font-[600] text-btnText disabled:opacity-50"
        >
          {isMutating
            ? t('studio_product_brief_importing', 'Importing brief…')
            : t('product_brief_import', 'Import brief')}
        </button>
      </div>
      {feedback && (
        <p role={feedback.role} className="text-[13px] text-textItemBlur">
          {feedback.message}
        </p>
      )}
      <div className="flex flex-col gap-[6px]">
        <label htmlFor={briefId} className="text-[14px]">
          {label}
        </label>
        <textarea
          ref={briefField}
          id={briefId}
          maxLength={CAROUSEL_BRIEF_CHARS}
          rows={3}
          value={brief}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          className={inputClass + ' resize-y py-[10px]'}
        />
      </div>
    </div>
  );
}
