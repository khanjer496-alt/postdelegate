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
const referenceNotesLimit = 500;

function pinterestPinUrl(value: string) {
  const input = value.trim();
  if (!input) return;
  try {
    const url = new URL(input.includes('://') ? input : 'https://' + input);
    if (
      !['https:', 'http:'].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.port
    ) {
      return;
    }
    if (url.hostname === 'pin.it' && /^\/[\w-]+\/?$/.test(url.pathname)) {
      return 'https://pin.it' + url.pathname;
    }
    const isPinterest =
      /^(?:[a-z]{2,3}\.)?pinterest\.(?:com|co\.uk|com\.au|ca|de|fr|es|it|jp)$/.test(
        url.hostname
      );
    const pin = url.pathname.match(/^\/pin\/(\d+)\/?$/);
    if (isPinterest && pin)
      return 'https://www.pinterest.com/pin/' + pin[1] + '/';
  } catch {
    return;
  }
}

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
  const [pin, setPin] = useState('');
  const [referenceNotes, setReferenceNotes] = useState('');
  const [referencePhoto, setReferencePhoto] = useState<CameraRollPhoto>();
  const pinUrl = pinterestPinUrl(pin);
  const candidates = photos.filter(({ id }) => id !== referencePhoto?.id);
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

  const pickPhotos = (kind: 'set' | 'reference') => {
    modals.openModal({
      id: pickerId,
      title:
        kind === 'reference'
          ? t('studio_camera_roll_choose_reference', 'Choose a reference image')
          : t('studio_camera_roll_select', 'Select photos from one shoot'),
      askClose: false,
      closeOnEscape: true,
      fullScreen: true,
      size: mediaLibrarySize(),
      height: mediaLibrarySize(),
      children: (close) => (
        <MediaBox
          type="photo"
          maxSelected={kind === 'reference' ? 1 : photoLimit}
          closeModal={close}
          setMedia={(chosen) => {
            const unique = Array.from(
              new Map(chosen.map((photo) => [photo.id, photo])).values()
            );
            if (kind === 'reference') {
              setReferencePhoto(unique[0]);
            } else {
              setPhotos(unique);
            }
            setMatches(undefined);
            setProblem(unique.length > photoLimit ? 'limit' : undefined);
          }}
        />
      ),
    });
  };

  const matchPhotos = async () => {
    if (
      request.current ||
      !candidates.length ||
      candidates.length > photoLimit
    ) {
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
          mediaIds: candidates.map((photo) => photo.id),
          slides,
          ...(referencePhoto || referenceNotes.trim()
            ? {
                reference: {
                  ...(referencePhoto ? { mediaId: referencePhoto.id } : {}),
                  ...(referenceNotes.trim()
                    ? { notes: referenceNotes.trim() }
                    : {}),
                },
              }
            : {}),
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
      const submittedPhotos = new Map(
        candidates.map((photo) => [photo.id, photo])
      );
      setMatches(
        data.matches.map(({ slide, shot, photo }) => ({
          slide,
          shot,
          photo: photo ? submittedPhotos.get(photo.id) : undefined,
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
          'Choose up to {{count}} JPEG, PNG, or WebP photos from the same shoot. Matching sends your selected photos, slide text, and any reference notes or image to your workspace’s AI provider.',
          { count: photoLimit }
        )}
      </p>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={matching}
          onClick={() => pickPhotos('set')}
          className="min-h-11 rounded-lg bg-btnSimple px-4 py-2 text-sm font-semibold text-btnText focus-visible:ring-2 focus-visible:ring-btnPrimary disabled:opacity-50"
        >
          {photos.length
            ? t('studio_camera_roll_change_set', 'Change photo set')
            : t('studio_camera_roll_choose_set', 'Choose photos')}
        </button>
        {!!photos.length && (
          <span className="text-sm text-textItemBlur">
            {t('studio_camera_roll_selected', '{{count}} selected', {
              count: candidates.length,
            })}
          </span>
        )}
      </div>
      {!!candidates.length && (
        <ol
          className="flex min-w-0 gap-2 overflow-x-auto pb-2"
          aria-label={t('studio_camera_roll_gallery', 'Selected photos')}
        >
          {candidates.map((photo, index) => (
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
      <details className="min-w-0 rounded-xl border border-newTableBorder bg-newBgColorInner px-3 py-2.5">
        <summary className="cursor-pointer text-sm font-semibold focus-visible:ring-2 focus-visible:ring-btnPrimary">
          {t('studio_camera_roll_pinterest', 'Pinterest reference')}
        </summary>
        <div className="mt-3 flex min-w-0 flex-col gap-3">
          <p className="text-xs leading-relaxed text-textItemBlur">
            {t(
              'studio_camera_roll_pinterest_help',
              'Open a Pin and explore related ideas on Pinterest. Add a note about the look or choose a reference image you have permission to use.'
            )}
          </p>
          <label className="flex min-w-0 flex-col gap-1.5 text-sm">
            {t('studio_camera_roll_pin_link', 'Pin link (optional)')}
            <input
              type="url"
              maxLength={512}
              dir="ltr"
              className="min-h-11 min-w-0 rounded-lg border border-newTableBorder bg-newBgColorInner px-3 outline-none focus-visible:ring-2 focus-visible:ring-btnPrimary"
              value={pin}
              onChange={(event) => setPin(event.target.value)}
            />
          </label>
          {pin.trim() && !pinUrl && (
            <p className="text-xs text-textItemBlur">
              {t(
                'studio_camera_roll_pin_invalid',
                'Paste a Pin link from Pinterest or pin.it.'
              )}
            </p>
          )}
          <a
            className="w-fit text-sm font-semibold text-textItemFocused underline underline-offset-4"
            href={pinUrl || 'https://www.pinterest.com/'}
            target="_blank"
            rel="noopener noreferrer"
          >
            {pinUrl
              ? t('studio_camera_roll_view_pin', 'View Pin on Pinterest')
              : t('studio_camera_roll_open_pinterest', 'Open Pinterest')}
          </a>
          <label className="flex min-w-0 flex-col gap-1.5 text-sm">
            {t(
              'studio_camera_roll_reference_notes',
              'What should the photos have in common?'
            )}
            <textarea
              rows={2}
              maxLength={referenceNotesLimit}
              value={referenceNotes}
              dir="auto"
              disabled={matching}
              placeholder={t(
                'studio_camera_roll_reference_example',
                'Low room light, a mirror selfie, and everyday phone angles'
              )}
              className="min-w-0 resize-y rounded-lg border border-newTableBorder bg-newBgColorInner px-3 py-2 outline-none focus-visible:ring-2 focus-visible:ring-btnPrimary"
              onChange={(event) => {
                setReferenceNotes(event.target.value);
                setMatches(undefined);
              }}
            />
          </label>
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            {referencePhoto && (
              <img
                src={referencePhoto.path}
                alt={t('studio_camera_roll_reference_image', 'Reference image')}
                className="h-14 w-12 rounded-md border border-newTableBorder object-cover"
              />
            )}
            <button
              type="button"
              disabled={matching}
              onClick={() => pickPhotos('reference')}
              className="min-h-11 rounded-lg bg-btnSimple px-3 py-2 text-sm text-btnText focus-visible:ring-2 focus-visible:ring-btnPrimary disabled:opacity-50"
            >
              {referencePhoto
                ? t(
                    'studio_camera_roll_change_reference',
                    'Change reference image'
                  )
                : t(
                    'studio_camera_roll_choose_reference',
                    'Choose a reference image'
                  )}
            </button>
            {referencePhoto && (
              <button
                type="button"
                disabled={matching}
                onClick={() => {
                  setReferencePhoto(undefined);
                  setMatches(undefined);
                }}
                className="min-h-11 px-2 text-sm text-textItemBlur underline disabled:opacity-50"
              >
                {t('studio_camera_roll_remove_reference', 'Remove reference')}
              </button>
            )}
          </div>
        </div>
      </details>
      {photos.length > 0 && !candidates.length && (
        <p className="text-sm text-textItemBlur">
          {t(
            'studio_camera_roll_reference_needs_set',
            'Choose at least one separate photo for the slides.'
          )}
        </p>
      )}
      {candidates.length > 0 && !matches && (
        <Button
          className="min-h-11 w-fit rounded-lg"
          loading={matching}
          disabled={
            matching || candidates.length > photoLimit || problem === 'stale'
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
                      const choice = candidates.find(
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
                    {candidates.map((item, index) => (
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
