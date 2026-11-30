'use client';

import React, { FC, useCallback, useId, useState } from 'react';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useToaster } from '@gitroom/react/toaster/toaster';
import {
  StudioStockProvider,
  useStudioStockSearch,
} from '@gitroom/frontend/components/studio/use.studio';
import { Segmented } from '@gitroom/frontend/components/studio/studio.settings';

// A stock photo saved to the media library, with its credit
export type StudioStockPicked = {
  id: string;
  path: string;
  credit: string;
};

const messageOf = (data: any, fallback: string) =>
  typeof data?.message === 'string' ? data.message : fallback;

// Saves a photo of a library to the media library; undefined when it failed,
// the reason already shown
export const useStudioStockImport = () => {
  const fetch = useFetch();
  const toaster = useToaster();
  const t = useT();
  return useCallback(
    async (provider: string, id: string) => {
      const response = await fetch('/studio/stock/import', {
        method: 'POST',
        body: JSON.stringify({ provider, id }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        toaster.show(
          messageOf(
            data,
            t('studio_stock_import_failed', 'The photo could not be added')
          ),
          'warning'
        );
        return undefined;
      }
      return data as StudioStockPicked;
    },
    [fetch, toaster, t]
  );
};

// Searches the stock photo libraries of the server for the background of a
// slide. Photos are shown from the library's own address with their credit,
// and only the one picked is downloaded, into the media library
export const StudioStockPicker: FC<{
  providers: StudioStockProvider[];
  query?: string;
  onPicked: (picked: StudioStockPicked) => void;
}> = ({ providers, query: initial = '', onPicked }) => {
  const t = useT();
  const inputId = useId();
  const importPhoto = useStudioStockImport();
  const [provider, setProvider] = useState(providers[0]?.identifier);
  const [draft, setDraft] = useState(initial);
  const [query, setQuery] = useState(initial);
  const [page, setPage] = useState(1);
  const [adding, setAdding] = useState<string | undefined>();
  const { data, error, isLoading } = useStudioStockSearch(
    provider,
    query,
    page,
    'portrait'
  );
  const name = providers.find((p) => p.identifier === provider)?.name || '';

  const pick = async (id: string) => {
    if (!provider || adding) {
      return;
    }
    setAdding(id);
    try {
      const picked = await importPhoto(provider, id);
      if (picked) {
        onPicked(picked);
      }
    } finally {
      setAdding(undefined);
    }
  };

  return (
    <div className="flex flex-col gap-[14px] text-textColor">
      {providers.length > 1 && (
        <Segmented
          label={t('studio_stock_library', 'Library')}
          value={provider || ''}
          options={providers.map((item) => ({
            value: item.identifier,
            label: item.name,
          }))}
          onChange={(value) => {
            setProvider(value);
            setPage(1);
          }}
        />
      )}
      <form
        className="flex gap-[8px]"
        onSubmit={(e) => {
          e.preventDefault();
          setQuery(draft);
          setPage(1);
        }}
      >
        <label htmlFor={inputId} className="sr-only">
          {t('studio_stock_search_label', 'What the photo shows')}
        </label>
        <input
          id={inputId}
          value={draft}
          maxLength={100}
          autoFocus
          onChange={(e) => setDraft(e.target.value)}
          placeholder={t(
            'studio_stock_search_placeholder',
            'Morning coffee, city at night, running shoes…'
          )}
          className="flex-1 min-w-0 h-[42px] bg-newBgColorInner border border-newTableBorder rounded-[8px] px-[12px] text-[14px] text-textColor outline-none focus-visible:ring-2 focus-visible:ring-btnPrimary"
        />
        <button
          type="submit"
          disabled={draft.trim().length < 2}
          className="h-[42px] px-[14px] rounded-[8px] bg-btnPrimary text-white text-[14px] font-[600] disabled:opacity-50"
        >
          {t('studio_stock_search', 'Search')}
        </button>
      </form>

      {query.trim().length < 2 ? (
        <div className="text-[13px] text-textItemBlur">
          {t(
            'studio_stock_empty',
            'Search free photos by real photographers. The one you pick is saved to your media library with its credit.'
          )}
        </div>
      ) : error ? (
        <div className="text-[13px] text-red-400" role="alert">
          {error.message ||
            t('studio_stock_search_failed', 'The search did not work')}
        </div>
      ) : isLoading || !data ? (
        <div className="text-[13px] text-textItemBlur" aria-live="polite">
          {t('studio_stock_searching', 'Searching {{name}}…', { name })}
        </div>
      ) : !data.photos.length ? (
        <div className="text-[13px] text-textItemBlur">
          {t(
            'studio_stock_nothing',
            'No photos found. Try other words, in English.'
          )}
        </div>
      ) : (
        <div className="grid grid-cols-4 mobile:grid-cols-2 gap-[10px] max-h-[60vh] overflow-y-auto">
          {data.photos.map((photo) => (
            <div key={photo.id} className="flex flex-col gap-[4px] min-w-0">
              <button
                type="button"
                disabled={!!adding}
                onClick={() => pick(photo.id)}
                aria-label={t('studio_stock_use', 'Use this photo: {{credit}}', {
                  credit: photo.credit,
                })}
                className="relative rounded-[8px] overflow-hidden bg-newBgLineColor aspect-[3/4] outline-none focus-visible:ring-2 focus-visible:ring-btnPrimary disabled:opacity-60"
              >
                <img
                  src={photo.thumbnail}
                  alt={photo.description}
                  loading="lazy"
                  className="absolute inset-0 w-full h-full object-cover"
                />
                {adding === photo.id && (
                  <span className="absolute inset-0 bg-black/60 text-white text-[12px] font-[600] flex items-center justify-center">
                    {t('studio_stock_adding', 'Adding…')}
                  </span>
                )}
              </button>
              <div className="text-[11px] text-textItemBlur truncate">
                {t('studio_stock_by', 'Photo by')}{' '}
                <a
                  href={photo.authorUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline hover:text-textColor"
                >
                  {photo.author}
                </a>{' '}
                {t('studio_stock_on', 'on')}{' '}
                <a
                  href={photo.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline hover:text-textColor"
                >
                  {name}
                </a>
              </div>
            </div>
          ))}
        </div>
      )}

      {!!data?.photos.length && (
        <div className="flex items-center justify-between gap-[10px]">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((value) => Math.max(1, value - 1))}
            className="h-[32px] px-[12px] rounded-[8px] bg-btnSimple text-btnText text-[13px] disabled:opacity-50"
          >
            {t('studio_stock_previous', 'Previous')}
          </button>
          <span className="text-[12px] text-textItemBlur">
            {t('studio_stock_provided', 'Photos provided by {{name}}', {
              name,
            })}
          </span>
          <button
            type="button"
            disabled={!data.more}
            onClick={() => setPage((value) => value + 1)}
            className="h-[32px] px-[12px] rounded-[8px] bg-btnSimple text-btnText text-[13px] disabled:opacity-50"
          >
            {t('studio_stock_next', 'Next')}
          </button>
        </div>
      )}
    </div>
  );
};
