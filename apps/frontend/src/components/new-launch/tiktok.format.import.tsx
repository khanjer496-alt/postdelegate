'use client';

import { FormEvent, useId, useState } from 'react';
import { escape } from 'lodash';
import useSWRMutation from 'swr/mutation';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { HandledResponseError } from '@gitroom/helpers/utils/custom.fetch.func';
import { Button } from '@gitroom/react/form/button';
import { useT } from '@gitroom/react/translation/get.transation.service.client';

interface TikTokPreview {
  playerUrl: string;
  postUrl: string;
}

interface WritingFormat {
  name: string;
  pattern: string;
}

async function postImport<Result>(
  fetch: ReturnType<typeof useFetch>,
  path: string,
  body: Record<string, string>
) {
  const response = await fetch(path, {
    method: 'POST',
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => null);
    throw new Error(typeof error?.message === 'string' ? error.message : '');
  }
  return (await response.json()) as Result;
}

function useTikTokPreview() {
  const fetch = useFetch();
  return useSWRMutation(
    '/signatures/templates/tiktok/preview',
    (path, { arg }: { arg: string }) =>
      postImport<TikTokPreview>(fetch, path, { url: arg })
  );
}

function useTikTokWritingFormat() {
  const fetch = useFetch();
  return useSWRMutation(
    '/signatures/templates/tiktok/generate',
    (path, { arg }: { arg: string }) =>
      postImport<WritingFormat>(fetch, path, { caption: arg })
  );
}

const fieldClass =
  'w-full min-w-0 rounded-[8px] border border-newTableBorder bg-newBgColorInner px-3 py-2 text-sm text-textColor';

export function TikTokFormatImport({
  saveTemplate,
}: {
  saveTemplate: (name: string, content: string) => Promise<boolean>;
}) {
  const t = useT();
  const id = useId();
  const previewRequest = useTikTokPreview();
  const formatRequest = useTikTokWritingFormat();
  const [url, setUrl] = useState('');
  const [preview, setPreview] = useState<TikTokPreview | null>(null);
  const [caption, setCaption] = useState('');
  const [format, setFormat] = useState<WritingFormat | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const busy = previewRequest.isMutating || formatRequest.isMutating || saving;

  function showError(error: unknown, fallback: string) {
    if (!(error instanceof HandledResponseError)) {
      setError((error instanceof Error && error.message) || fallback);
    }
  }

  async function loadPreview(event: FormEvent) {
    event.preventDefault();
    if (busy || !url.trim()) return;
    setError('');
    setPreview(null);
    setFormat(null);
    try {
      setPreview(await previewRequest.trigger(url.trim()));
    } catch (error) {
      showError(
        error,
        t('tiktok_format_preview_failed', 'Could not load the TikTok preview.')
      );
    }
  }

  async function generateFormat(event: FormEvent) {
    event.preventDefault();
    if (busy || !preview || !caption.trim()) return;
    setError('');
    setFormat(null);
    try {
      setFormat(await formatRequest.trigger(caption.trim()));
    } catch (error) {
      showError(
        error,
        t(
          'tiktok_format_generate_failed',
          'Could not generate a writing format.'
        )
      );
    }
  }

  async function saveFormat(event: FormEvent) {
    event.preventDefault();
    if (busy || !format?.name.trim() || !format.pattern.trim()) return;
    setError('');
    setSaving(true);
    try {
      const content = format.pattern
        .trim()
        .split('\n')
        .map((line) => '<p>' + escape(line) + '</p>')
        .join('');
      if (await saveTemplate(format.name, content)) {
        setFormat(null);
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <details className="rounded-[8px] border border-newTableBorder p-3">
      <summary className="cursor-pointer text-sm font-semibold">
        {t('import_tiktok_format', 'Import a format from TikTok')}
      </summary>
      <div className="mt-3 flex flex-col gap-3">
        <form onSubmit={loadPreview} className="flex flex-col gap-2">
          <label htmlFor={id + '-url'} className="text-sm">
            {t('tiktok_format_link', 'Public TikTok post link')}
          </label>
          <div className="flex gap-2 mobile:flex-col">
            <input
              id={id + '-url'}
              type="url"
              value={url}
              maxLength={2048}
              disabled={busy}
              onChange={(event) => {
                setUrl(event.target.value);
                setPreview(null);
                setCaption('');
                setFormat(null);
                setError('');
              }}
              className={fieldClass}
            />
            <Button
              type="submit"
              secondary
              disabled={!url.trim() || busy}
              loading={previewRequest.isMutating}
              className="shrink-0 rounded-[8px]"
            >
              {t('tiktok_format_preview', 'Load preview')}
            </Button>
          </div>
        </form>
        {preview && (
          <>
            <iframe
              title={t('tiktok_format_embed_title', 'TikTok post preview')}
              src={preview.playerUrl}
              referrerPolicy="no-referrer"
              sandbox="allow-scripts allow-same-origin allow-presentation"
              allowFullScreen
              className="mx-auto h-[360px] w-full max-w-[320px] rounded-[8px] border border-newTableBorder"
            />
            <a
              href={preview.postUrl}
              target="_blank"
              rel="noreferrer"
              className="self-start text-sm underline"
            >
              {t('tiktok_format_open_original', 'Open on TikTok')}
            </a>
            <form onSubmit={generateFormat} className="flex flex-col gap-2">
              <label htmlFor={id + '-caption'} className="text-sm">
                {t(
                  'tiktok_format_caption',
                  'Paste the caption to generate a writing format'
                )}
              </label>
              <textarea
                id={id + '-caption'}
                value={caption}
                onChange={(event) => {
                  setCaption(event.target.value);
                  setFormat(null);
                  setError('');
                }}
                maxLength={2200}
                disabled={busy}
                rows={3}
                className={fieldClass}
              />
              <Button
                type="submit"
                secondary
                disabled={busy || !caption.trim()}
                loading={formatRequest.isMutating}
                className="self-start rounded-[8px]"
              >
                {t('tiktok_format_generate', 'Generate format')}
              </Button>
            </form>
          </>
        )}
        {format && (
          <form onSubmit={saveFormat} className="flex flex-col gap-2">
            <label htmlFor={id + '-name'} className="text-sm">
              {t('template_name', 'Template name')}
            </label>
            <input
              id={id + '-name'}
              value={format.name}
              onChange={(event) =>
                setFormat({ ...format, name: event.target.value })
              }
              maxLength={100}
              disabled={busy}
              className={fieldClass}
            />
            <label htmlFor={id + '-pattern'} className="text-sm">
              {t('tiktok_format_pattern', 'Reusable writing pattern')}
            </label>
            <textarea
              id={id + '-pattern'}
              value={format.pattern}
              onChange={(event) =>
                setFormat({ ...format, pattern: event.target.value })
              }
              maxLength={1600}
              disabled={busy}
              rows={5}
              className={fieldClass}
            />
            <Button
              type="submit"
              disabled={busy || !format.name.trim() || !format.pattern.trim()}
              loading={saving}
              className="self-start rounded-[8px]"
            >
              {t('tiktok_format_save', 'Save as post template')}
            </Button>
          </form>
        )}
        {error && (
          <p role="alert" className="text-sm">
            {error}
          </p>
        )}
      </div>
    </details>
  );
}
