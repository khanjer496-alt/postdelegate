'use client';

import { FC, useEffect, useId, useState } from 'react';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import {
  CAROUSEL_BLUEPRINTS,
  type CarouselBlueprint,
  carouselBlueprintGroups,
  isCarouselBlueprint,
} from '@gitroom/nestjs-libraries/dtos/studio/carousel.limits';

const inputClass =
  'h-[42px] min-w-0 w-full bg-newBgColorInner border border-newTableBorder rounded-[8px] px-[12px] text-[14px] text-textColor outline-none focus-visible:ring-2 focus-visible:ring-btnPrimary';

function readSavedFormats(key: string): CarouselBlueprint[] {
  try {
    const saved = JSON.parse(window.localStorage.getItem(key) || '[]');
    return Array.isArray(saved)
      ? Array.from(new Set(saved.filter(isCarouselBlueprint)))
      : [];
  } catch {
    return [];
  }
}

export const StudioCarouselFormatPicker: FC<{
  value: CarouselBlueprint;
  onSelect: (value: CarouselBlueprint) => void;
  labels: Partial<Record<CarouselBlueprint, string>>;
  storageScope?: string;
}> = ({ value, onSelect, labels, storageScope }) => {
  const t = useT();
  const searchId = useId();
  const selectId = useId();
  const [query, setQuery] = useState('');
  const [onlySaved, setOnlySaved] = useState(false);
  const [savedFormats, setSavedFormats] = useState<CarouselBlueprint[]>([]);
  const [saveFailed, setSaveFailed] = useState(false);
  const storageKey = storageScope
    ? 'postdelegate:studio:carousel-formats:' + storageScope
    : undefined;

  useEffect(() => {
    if (!storageKey) {
      return;
    }

    const updateFromStorage = (event?: StorageEvent) => {
      if (!event || event.key === storageKey || event.key === null) {
        setSavedFormats(readSavedFormats(storageKey));
      }
    };

    updateFromStorage();
    window.addEventListener('storage', updateFromStorage);
    return () => window.removeEventListener('storage', updateFromStorage);
  }, [storageKey]);

  const label = (id: CarouselBlueprint) =>
    labels[id] || CAROUSEL_BLUEPRINTS[id].name;
  const search = query.trim().toLowerCase();
  const matchingGroups = carouselBlueprintGroups
    .map(({ id, name, blueprints }) => {
      const groupName = t('studio_carousel_format_group_' + id, name);
      return {
        id,
        name: groupName,
        blueprints: blueprints.filter((blueprint) => {
          if (onlySaved && !savedFormats.includes(blueprint)) {
            return false;
          }
          const { hook } = CAROUSEL_BLUEPRINTS[blueprint];
          return (
            !search ||
            [label(blueprint), groupName, hook].some((text) =>
              text.toLowerCase().includes(search)
            )
          );
        }),
      };
    })
    .filter(({ blueprints }) => blueprints.length > 0);
  const selectedIsVisible = matchingGroups.some(({ blueprints }) =>
    blueprints.includes(value)
  );
  const saved = savedFormats.includes(value);

  const toggleSaved = () => {
    if (!storageKey) {
      return;
    }

    const current = readSavedFormats(storageKey);
    const next = saved
      ? current.filter((id) => id !== value)
      : Array.from(new Set([...current, value]));
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(next));
      setSavedFormats(next);
      setSaveFailed(false);
    } catch {
      setSaveFailed(true);
    }
  };

  return (
    <div className="flex min-w-0 flex-1 basis-[220px] flex-col gap-[6px]">
      <label htmlFor={searchId} className="text-[14px]">
        {t('studio_carousel_search_formats', 'Search formats')}
      </label>
      <input
        id={searchId}
        type="search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder={t(
          'studio_carousel_search_formats_placeholder',
          'Search by name, niche, or hook'
        )}
        className={inputClass}
      />
      <label htmlFor={selectId} className="text-[14px]">
        {t('studio_carousel_blueprint', 'Story shape')}
      </label>
      <select
        id={selectId}
        value={value}
        onChange={(event) => {
          const id = event.target.value;
          if (isCarouselBlueprint(id)) {
            onSelect(id);
          }
        }}
        className={inputClass}
      >
        {!selectedIsVisible && (
          <option value={value} hidden>
            {label(value)}
          </option>
        )}
        {matchingGroups.map(({ id, name, blueprints }) => (
          <optgroup key={id} label={name}>
            {blueprints.map((blueprint) => (
              <option key={blueprint} value={blueprint}>
                {label(blueprint)}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
      {!matchingGroups.length && (
        <p role="status" className="text-[13px] text-textItemBlur">
          {onlySaved && savedFormats.length === 0
            ? t(
                'studio_carousel_my_formats_empty',
                'Save a format to see it here.'
              )
            : t(
                'studio_carousel_formats_no_matches',
                'No formats match your search.'
              )}
        </p>
      )}
      {storageKey && (
        <>
          <div className="flex flex-wrap items-center gap-x-[12px] gap-y-[6px]">
            <button
              type="button"
              aria-pressed={onlySaved}
              onClick={() => setOnlySaved((current) => !current)}
              className="h-[32px] px-[12px] rounded-[8px] border border-newTableBorder text-[13px] aria-pressed:bg-newBgLineColor aria-pressed:font-[600]"
            >
              {t('studio_carousel_my_formats', 'My formats')}
            </button>
            <button
              type="button"
              onClick={toggleSaved}
              className="h-[32px] px-[12px] rounded-[8px] bg-btnSimple text-btnText text-[13px]"
            >
              {saved
                ? t(
                    'studio_carousel_remove_my_format',
                    'Remove from my formats'
                  )
                : t('studio_carousel_save_my_format', 'Save as my format')}
            </button>
          </div>
          <p className="text-[12px] text-textItemBlur">
            {t(
              'studio_carousel_formats_browser',
              'My formats are saved in this browser.'
            )}
          </p>
          {saveFailed && (
            <p role="alert" className="text-[13px] text-red-400">
              {t(
                'studio_carousel_format_save_failed',
                'My formats could not be saved in this browser.'
              )}
            </p>
          )}
        </>
      )}
    </div>
  );
};
