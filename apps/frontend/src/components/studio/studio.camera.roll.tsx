'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { Button } from '@gitroom/react/form/button';
import { useModals } from '@gitroom/frontend/components/layout/new-modal';
import {
  MediaBox,
  mediaLibrarySize,
} from '@gitroom/frontend/components/media/media.component';

export type CameraRollPhoto = { id: string; path: string };

type Match = {
  slide: number;
  shot: string;
  photo?: CameraRollPhoto;
};

const photoLimit = 30;

export function StudioCameraRoll({
  workspaceId,
  pickerId,
  slides,
  isCurrent,
  preview,
  apply,
}: {
  workspaceId: string;
  pickerId: string;
  slides: { text: string; photoQuery?: string }[];
  isCurrent: () => boolean;
  preview: (slide: number, photo?: CameraRollPhoto) => ReactNode;
  apply: (photos: (CameraRollPhoto | undefined)[]) => void;
}) {
  const fetch = useFetch();
  const modals = useModals();
  const t = useT();
  const [photos, setPhotos] = useState<CameraRollPhoto[]>([]);
  const [matches, setMatches] = useState<Match[]>();
  const [problem, setProblem] = useState<
    'limit' | 'stale' | 'match' | 'invalid' | 'busy' | 'timeout'
  >();
  const [matching, setMatching] = useState(false);
  const request = useRef<AbortController | null>(null);
  const review = useRef<HTMLParagraphElement>(null);
  const reviewing = !!matches;

  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    if (reviewing) review.current?.focus({ preventScroll: true });
  }, [reviewing]);

  const pickPhotos = () => {
    modals.openModal({
      id: pickerId,
      title: t('studio_camera_roll_select', 'Select photos from one shoot'),
      askClose: false,
      closeOnEscape: true,
      fullScreen: true,
      size: mediaLibrarySize(),
      height: mediaLibrarySize(),
      children: (close) => (
        <MediaBox
          type="photo"
          maxSelected={photoLimit}
          closeModal={close}
          setMedia={(chosen) => {
            const unique = Array.from(
              new Map(chosen.map((photo) => [photo.id, photo])).values()
            );
            setPhotos(unique);
            setMatches(undefined);
            setProblem(unique.length > photoLimit ? 'limit' : undefined);
          }}
        />
      ),
    });
  };

  const matchPhotos = async () => {
    if (request.current || !photos.length || photos.length > photoLimit) {
      return;
    }
    if (!isCurrent()) {
      setProblem('stale');
      return;
    }
    const pending = new AbortController();
    request.current = pending;
    setMatching(true);
    setProblem(undefined);
    setMatches(undefined);
    try {
      const response = await fetch('/studio/match-photos', {
        method: 'POST',
        body: JSON.stringify({
          expectedWorkspaceId: workspaceId,
          mediaIds: photos.map((photo) => photo.id),
          slides,
        }),
        signal: pending.signal,
      });
      if (pending.signal.aborted) return;
      if (response.status === 409 || !isCurrent()) {
        setProblem('stale');
        return;
      }
      if (!response.ok) {
        switch (response.status) {
          case 400:
          case 422:
            setProblem('invalid');
            return;
          case 429:
            setProblem('busy');
            return;
          case 504:
            setProblem('timeout');
            return;
        }
        throw new Error('Photo matching failed');
      }
      const data: { matches?: Match[] } = await response.json();
      if (pending.signal.aborted) return;
      if (
        !Array.isArray(data.matches) ||
        data.matches.length !== slides.length ||
        data.matches.some((match, index) => match?.slide !== index)
      ) {
        throw new Error('Invalid photo matches');
      }
      const candidates = new Map(photos.map((photo) => [photo.id, photo]));
      setMatches(
        data.matches.map(({ slide, shot, photo }) => ({
          slide,
          shot,
          photo: photo ? candidates.get(photo.id) : undefined,
        }))
      );
    } catch {
      if (!pending.signal.aborted) setProblem('match');
    } finally {
      if (request.current === pending) request.current = null;
      if (!pending.signal.aborted) setMatching(false);
    }
  };

  const applyMatches = () => {
    if (!isCurrent()) {
      setProblem('stale');
      return;
    }
    if (matches) apply(matches.map(({ photo }) => photo));
  };

  const errorText = {
    limit: t('studio_camera_roll_limit', 'Choose up to {{count}} photos.', {
      count: photoLimit,
    }),
    stale: t(
      'studio_camera_roll_stale',
      'The slides or active workspace changed. Reopen the photo set to match the latest slides.'
    ),
    match: t(
      'studio_camera_roll_error',
      'Couldn’t match this photo set. Try again or choose different photos.'
    ),
    invalid: t(
      'studio_camera_roll_invalid',
      'One or more photos couldn’t be matched. Choose still JPEG, PNG, or WebP photos.'
    ),
    busy: t(
      'studio_camera_roll_busy',
      'Photo matching is busy. Wait a moment and try again.'
    ),
    timeout: t(
      'studio_camera_roll_timeout',
      'Matching took too long. Try a smaller photo set.'
    ),
  };
  const matchCount = matches?.filter(({ photo }) => photo).length ?? 0;

  return (
    <div className="flex min-w-0 flex-col gap-4 p-4 sm:p-5">
      <p className="text-sm leading-relaxed text-textItemBlur">
        {t(
          'studio_camera_roll_help',
          'Choose up to {{count}} JPEG, PNG, or WebP photos from the same shoot. Matching sends your selected photos and slide text to your workspace’s AI provider.',
          { count: photoLimit }
        )}
      </p>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={matching}
          onClick={pickPhotos}
          className="min-h-11 rounded-lg bg-btnSimple px-4 py-2 text-sm font-semibold text-btnText focus-visible:ring-2 focus-visible:ring-btnPrimary disabled:opacity-50"
        >
          {photos.length
            ? t('studio_camera_roll_change_set', 'Change photo set')
            : t('studio_camera_roll_choose_set', 'Choose photos')}
        </button>
        {!!photos.length && (
          <span className="text-sm text-textItemBlur">
            {t('studio_camera_roll_selected', '{{count}} selected', {
              count: photos.length,
            })}
          </span>
        )}
      </div>
      {!!photos.length && (
        <ol
          className="flex min-w-0 gap-2 overflow-x-auto pb-2"
          aria-label={t('studio_camera_roll_gallery', 'Selected photos')}
        >
          {photos.map((photo, index) => (
            <li
              className="w-16 shrink-0 text-center text-xs text-textItemBlur"
              key={photo.id}
            >
              <img
                src={photo.path}
                alt=""
                loading="lazy"
                className="mb-1 aspect-[3/4] w-full rounded-md border border-newTableBorder object-cover"
              />
              {t('studio_camera_roll_photo', 'Photo {{n}}', { n: index + 1 })}
            </li>
          ))}
        </ol>
      )}
      {photos.length > 0 && !matches && (
        <Button
          className="min-h-11 w-fit rounded-lg"
          loading={matching}
          disabled={
            matching || photos.length > photoLimit || problem === 'stale'
          }
          onClick={() => void matchPhotos()}
        >
          {t('studio_camera_roll_match', 'Match photos to slides')}
        </Button>
      )}
      {matching && (
        <p role="status" className="text-sm text-textItemBlur">
          {t(
            'studio_camera_roll_matching',
            'Matching the photo set to your story…'
          )}
        </p>
      )}
      {problem && (
        <p role="alert" className="text-sm text-textColor">
          {errorText[problem]}
        </p>
      )}
      {matches && (
        <>
          <p
            ref={review}
            tabIndex={-1}
            role="status"
            className="text-sm text-textItemBlur"
          >
            {t(
              'studio_camera_roll_review',
              '{{count}} of {{total}} slides have a photo. Review or swap each match.',
              { count: matchCount, total: slides.length }
            )}
          </p>
          <ol className="grid min-w-0 grid-cols-2 gap-3 sm:grid-cols-3">
            {matches.map(({ slide, photo, shot }) => {
              const label = t('studio_carousel_slide_title', 'Slide {{n}}', {
                n: slide + 1,
              });
              return (
                <li
                  key={slide}
                  className="flex min-w-0 flex-col gap-2 rounded-xl border border-newTableBorder bg-newBgColorInner p-2.5"
                >
                  <span className="text-sm font-semibold">{label}</span>
                  {preview(slide, photo)}
                  <p
                    className="flex-1 break-words text-xs leading-relaxed text-textItemBlur"
                    dir="auto"
                  >
                    {shot}
                  </p>
                  <select
                    className="min-h-11 min-w-0 rounded-lg border border-newTableBorder bg-newBgColorInner px-2 text-sm"
                    aria-label={t(
                      'studio_camera_roll_photo_for_slide',
                      'Photo for slide {{n}}',
                      { n: slide + 1 }
                    )}
                    value={photo?.id || ''}
                    onChange={(event) => {
                      const choice = photos.find(
                        ({ id }) => id === event.target.value
                      );
                      setMatches((current) =>
                        current?.map((match) =>
                          match.slide === slide
                            ? { ...match, photo: choice }
                            : match
                        )
                      );
                    }}
                  >
                    <option value="">
                      {t('studio_camera_roll_no_match', 'No photo selected')}
                    </option>
                    {photos.map((item, index) => (
                      <option key={item.id} value={item.id}>
                        {t('studio_camera_roll_photo', 'Photo {{n}}', {
                          n: index + 1,
                        })}
                      </option>
                    ))}
                  </select>
                </li>
              );
            })}
          </ol>
          <Button
            className="min-h-11 w-fit rounded-lg"
            disabled={!matchCount || problem === 'stale'}
            onClick={applyMatches}
          >
            {t('studio_camera_roll_apply', 'Apply selected photos')}
          </Button>
        </>
      )}
    </div>
  );
}
