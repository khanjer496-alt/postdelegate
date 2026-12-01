'use client';

import { useEffect, useRef, useState } from 'react';
import type { PointerEvent } from 'react';
import clsx from 'clsx';
import { useRouter } from 'next/navigation';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import {
  CheckmarkIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronUpIcon,
  InsertMediaIcon,
  PlusIcon,
  TrashIcon,
} from '@gitroom/frontend/components/ui/icons';
import {
  CAROUSEL_COLOR,
  CAROUSEL_MAX_SLIDES,
  CAROUSEL_MIN_SLIDES,
} from '@gitroom/nestjs-libraries/dtos/studio/carousel.limits';
import {
  readSlideshowDraft,
  saveSlideshowDraft,
  type SlideshowMakerDraft,
} from './local-draft';
import styles from './slideshow-maker.module.css';

type Blueprint = SlideshowMakerDraft['blueprint'];
type Slide = SlideshowMakerDraft['slides'][number];

const ACCEPTED_PHOTOS = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_PHOTO_BYTES = 8 * 1024 * 1024;
const MAX_PHOTO_EDGE = 8192;
const MAX_PHOTO_PIXELS = 24_000_000;
const MAX_SLIDE_TEXT = 120;
const MAX_DRAFT_NAME = 100;
const DEFAULT_NAME = 'My TikTok slideshow';
const FORMAT_SAMPLES: Record<Blueprint, string[]> = {
  tips: [
    '2 things that fixed my messy camera roll',
    'Make one album for the photos you’ll actually use.',
    'Archive the rest before you run out of storage.',
  ],
  story: [
    'I found a photo I thought I’d lost.',
    'It was tucked between grocery lists and blurry screenshots.',
    'Now I save one photo each week that I actually want to keep.',
  ],
  checklist: [
    'Save this before your next trip',
    'Pick the photos you want to share.\nCut the duplicates.\nPut your best shot first.',
    'Keep the whole story in one album.',
  ],
};

const controlClass =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-newTableBorder px-3 text-sm font-semibold hover:bg-boxHover disabled:opacity-40';
const iconControlClass = clsx(controlClass, 'min-w-11 px-1');

function newSlide(text = ''): Slide {
  return { id: crypto.randomUUID(), text };
}

function photoSize(file: File): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve({ width: image.naturalWidth, height: image.naturalHeight });
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Invalid image'));
    };
    image.src = url;
  });
}

function PreviewPhoto({ blob }: { blob: Blob }) {
  const layer = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = layer.current;
    if (!element) return;
    const url = URL.createObjectURL(blob);
    element.style.backgroundImage = `url("${url}")`;
    return () => URL.revokeObjectURL(url);
  }, [blob]);
  return (
    <div
      ref={layer}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 bg-cover bg-center"
    />
  );
}

export function SlideshowMaker() {
  const t = useT();
  const router = useRouter();
  const [draft, setDraft] = useState<SlideshowMakerDraft>();
  const [selectedId, setSelectedId] = useState('');
  const [photoError, setPhotoError] = useState('');
  const [handoffError, setHandoffError] = useState('');
  const [addingPhoto, setAddingPhoto] = useState(false);
  const [openingStudio, setOpeningStudio] = useState(false);
  const [storageStatus, setStorageStatus] = useState<
    'saving' | 'saved' | 'error'
  >();
  const [savedDraftId, setSavedDraftId] = useState<string>();
  const lastStored = useRef<SlideshowMakerDraft | undefined>(undefined);
  const latestDraft = useRef<SlideshowMakerDraft | undefined>(undefined);
  const handoffInFlight = useRef(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const textInput = useRef<HTMLTextAreaElement>(null);
  const swipeStart = useRef<{ x: number; y: number } | undefined>(undefined);

  const formatNames = {
    tips: t('slideshow_maker_tips', 'Quick tips'),
    story: t('slideshow_maker_story', 'Personal story'),
    checklist: t('slideshow_maker_checklist', 'Checklist'),
  } satisfies Record<Blueprint, string>;

  useEffect(() => {
    let active = true;
    async function restoreDraft() {
      let restored;
      try {
        restored = await readSlideshowDraft();
      } catch {
        if (active) setStorageStatus('error');
      }
      if (!active) return;
      if (restored) {
        lastStored.current = restored;
        setSavedDraftId(restored.id);
        setStorageStatus('saved');
        setDraft(restored);
        setSelectedId(restored.slides[0].id);
      } else {
        const initial = {
          id: crypto.randomUUID(),
          name: DEFAULT_NAME,
          blueprint: 'tips' as const,
          slides: FORMAT_SAMPLES.tips.map(newSlide),
        };
        lastStored.current = initial;
        setDraft(initial);
        setSelectedId(initial.slides[0].id);
      }
    }
    void restoreDraft();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    latestDraft.current = draft;
    if (!draft || lastStored.current === draft || openingStudio) return;
    setStorageStatus('saving');
    const timeout = window.setTimeout(async () => {
      try {
        await saveSlideshowDraft(draft);
        if (latestDraft.current === draft) {
          lastStored.current = draft;
          setSavedDraftId(draft.id);
          setStorageStatus('saved');
        }
      } catch {
        if (latestDraft.current === draft) setStorageStatus('error');
      }
    }, 300);
    return () => window.clearTimeout(timeout);
  }, [draft, openingStudio]);

  const selectedIndex = Math.max(
    0,
    draft?.slides.findIndex((slide) => slide.id === selectedId) ?? 0
  );
  const selectedSlide = draft?.slides[selectedIndex];
  const count = draft?.slides.length ?? 0;
  const locale =
    typeof document === 'undefined'
      ? 'en'
      : document.documentElement.lang || 'en';
  const number = new Intl.NumberFormat(locale);
  const storageError = t(
    'slideshow_maker_storage_error',
    'This browser couldn’t save your draft. Keep this page open and check that site storage is available.'
  );

  function selectSlide(index: number) {
    const slide = draft?.slides[index];
    if (slide) {
      setSelectedId(slide.id);
      setPhotoError('');
      setHandoffError('');
    }
  }

  function selectFormat(blueprint: Blueprint) {
    if (!draft || blueprint === draft.blueprint) return;
    const previousSample = FORMAT_SAMPLES[draft.blueprint];
    const isSample =
      draft.slides.length === previousSample.length &&
      draft.slides.every(
        (slide, index) => !slide.photo && slide.text === previousSample[index]
      );
    setDraft({
      ...draft,
      id: crypto.randomUUID(),
      blueprint,
      slides: isSample
        ? draft.slides.map((slide, index) => ({
            ...slide,
            text: FORMAT_SAMPLES[blueprint][index],
          }))
        : draft.slides,
    });
  }

  function changeSlide(id: string, change: Partial<Omit<Slide, 'id'>>) {
    setHandoffError('');
    const revisionId = crypto.randomUUID();
    setDraft(
      (current) =>
        current && {
          ...current,
          id: revisionId,
          slides: current.slides.map((slide) =>
            slide.id === id ? { ...slide, ...change } : slide
          ),
        }
    );
  }

  function addSlide() {
    if (!draft || count >= CAROUSEL_MAX_SLIDES) return;
    const added = newSlide();
    setDraft({
      ...draft,
      id: crypto.randomUUID(),
      slides: [...draft.slides, added],
    });
    setSelectedId(added.id);
    setPhotoError('');
    setHandoffError('');
  }

  function removeSlide() {
    if (!draft || count <= CAROUSEL_MIN_SLIDES) return;
    const slides = draft.slides.filter(
      (slide) => slide.id !== selectedSlide?.id
    );
    setDraft({ ...draft, id: crypto.randomUUID(), slides });
    setSelectedId(slides[Math.min(selectedIndex, slides.length - 1)].id);
    setPhotoError('');
    setHandoffError('');
  }

  function moveSlide(offset: number) {
    if (!draft) return;
    const to = selectedIndex + offset;
    if (to < 0 || to >= count) return;
    const slides = [...draft.slides];
    const [slide] = slides.splice(selectedIndex, 1);
    slides.splice(to, 0, slide);
    setDraft({ ...draft, id: crypto.randomUUID(), slides });
  }

  async function addPhoto(file: File | undefined) {
    if (!file || !selectedSlide) return;
    setPhotoError('');
    if (!ACCEPTED_PHOTOS.includes(file.type)) {
      setPhotoError(
        t('slideshow_maker_photo_type', 'Choose a JPEG, PNG or WebP photo.')
      );
      return;
    }
    if (!file.size || file.size > MAX_PHOTO_BYTES) {
      setPhotoError(
        t(
          'slideshow_maker_photo_size',
          'Choose a photo that is 8 MB or smaller.'
        )
      );
      return;
    }
    setAddingPhoto(true);
    try {
      const { width, height } = await photoSize(file);
      if (
        Math.max(width, height) > MAX_PHOTO_EDGE ||
        width * height > MAX_PHOTO_PIXELS
      ) {
        setPhotoError(
          t(
            'slideshow_maker_photo_pixels',
            'Choose a photo under 24 megapixels and up to 8,192 pixels on either side.'
          )
        );
        return;
      }
      changeSlide(selectedSlide.id, { photo: { blob: file, name: file.name } });
    } catch {
      setPhotoError(
        t(
          'slideshow_maker_photo_invalid',
          'This photo couldn’t be opened. Choose another image.'
        )
      );
    } finally {
      setAddingPhoto(false);
    }
  }

  function onSwipeStart(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType !== 'touch' || openingStudio) return;
    swipeStart.current = { x: event.clientX, y: event.clientY };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function onSwipeEnd(event: PointerEvent<HTMLDivElement>) {
    const start = swipeStart.current;
    swipeStart.current = undefined;
    if (!start || openingStudio) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (Math.abs(dx) < 42 || Math.abs(dx) <= Math.abs(dy)) return;
    const rtl =
      window.getComputedStyle(event.currentTarget).direction === 'rtl';
    const movesForward = rtl ? dx > 0 : dx < 0;
    selectSlide(selectedIndex + (movesForward ? 1 : -1));
  }

  async function openStudio() {
    if (!draft || addingPhoto || handoffInFlight.current) return;
    setHandoffError('');
    const emptySlide = draft.slides.findIndex(
      (slide) => !slide.text.trim() && !slide.photo
    );
    if (emptySlide !== -1) {
      selectSlide(emptySlide);
      setHandoffError(
        t(
          'slideshow_maker_empty_slide',
          'Add text or a photo to each slide before continuing.'
        )
      );
      textInput.current?.focus();
      return;
    }

    handoffInFlight.current = true;
    setOpeningStudio(true);
    try {
      const ready = { ...draft, name: draft.name.trim() || DEFAULT_NAME };
      await saveSlideshowDraft(ready);
      lastStored.current = draft;
      setSavedDraftId(ready.id);
      setStorageStatus('saved');
      router.push('/studio/import-slideshow');
    } catch {
      setStorageStatus('error');
      handoffInFlight.current = false;
      setOpeningStudio(false);
    }
  }

  const displayStorageStatus =
    storageStatus === 'saved' && savedDraftId !== draft?.id
      ? 'saving'
      : storageStatus;
  const position =
    draft?.blueprint === 'story' ? styles.topText : styles.centerText;
  const textLook =
    draft?.blueprint === 'checklist' ? styles.boxText : styles.outlineText;

  return (
    <main className="mx-auto w-full max-w-[1160px] px-4 pb-10 pt-6 text-newTextColor sm:px-8 sm:pt-10">
      <header className="mb-5 space-y-2 sm:mb-7">
        <h1 className="max-w-2xl text-[clamp(1.75rem,5vw,3.15rem)] font-bold leading-[1.05] tracking-[-0.055em]">
          {t('slideshow_maker_title', 'Free TikTok Slideshow Maker')}
        </h1>
        <p className="max-w-xl text-sm leading-relaxed text-textItemBlur sm:text-base">
          {t(
            'slideshow_maker_intro',
            'Turn photos from your camera roll into a TikTok slideshow. Try it without an account.'
          )}
        </p>
      </header>

      {!draft || !selectedSlide ? (
        <p className="text-sm text-textItemBlur" role="status">
          {t('loading', 'Loading...')}
        </p>
      ) : (
        <div className="grid min-w-0 gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(360px,1fr)] lg:items-start">
          <section
            aria-label={t('slideshow_maker_preview', 'Slideshow preview')}
            className="flex min-w-0 flex-col items-center gap-3 rounded-2xl border border-newBorder bg-newBgColorInner p-3 sm:p-5 lg:sticky lg:top-5"
          >
            <div className="flex w-full flex-wrap items-center justify-between gap-2 text-sm">
              <div className="flex items-center gap-2">
                <h2 className="font-semibold">
                  {t('slideshow_maker_preview_label', 'Preview')}
                </h2>
                <span
                  className="text-xs font-medium tabular-nums text-textItemBlur"
                  dir="ltr"
                >
                  9:16
                </span>
              </div>
              <input
                ref={fileInput}
                type="file"
                accept={ACCEPTED_PHOTOS.join(',')}
                hidden
                aria-label={t('slideshow_maker_photo', 'Slide photo')}
                onChange={(event) => {
                  const file = event.currentTarget.files?.[0];
                  event.currentTarget.value = '';
                  void addPhoto(file);
                }}
              />
              <button
                type="button"
                className={clsx(controlClass, 'shrink-0')}
                disabled={openingStudio || addingPhoto}
                onClick={() => fileInput.current?.click()}
              >
                <InsertMediaIcon aria-hidden="true" />
                {addingPhoto
                  ? t('slideshow_maker_photo_check', 'Opening photo…')
                  : selectedSlide.photo
                  ? t('slideshow_maker_replace_photo', 'Replace photo')
                  : t('slideshow_maker_add_photo', 'Add photo')}
              </button>
            </div>
            <div
              className={styles.frame}
              style={{ backgroundColor: CAROUSEL_COLOR }}
              onPointerDown={onSwipeStart}
              onPointerUp={onSwipeEnd}
              onPointerCancel={() => {
                swipeStart.current = undefined;
              }}
            >
              {selectedSlide.photo && (
                <PreviewPhoto blob={selectedSlide.photo.blob} />
              )}
              <div className={clsx(styles.textLayer, position)}>
                <p dir="auto">
                  <span className={textLook}>{selectedSlide.text}</span>
                </p>
              </div>
              <div className={styles.watermark}>
                {t('slideshow_maker_watermark', 'Made with PostDelegate')}
              </div>
            </div>
            <div className="flex w-full items-center justify-center gap-3">
              <button
                type="button"
                className={iconControlClass}
                aria-label={t('slideshow_maker_previous', 'Previous slide')}
                disabled={openingStudio || selectedIndex === 0}
                onClick={() => selectSlide(selectedIndex - 1)}
              >
                <ChevronLeftIcon
                  size={18}
                  aria-hidden="true"
                  className="rtl:rotate-180"
                />
              </button>
              <p
                className="min-w-[5.5rem] text-center text-sm tabular-nums text-textItemBlur"
                role="status"
                dir="auto"
              >
                {t('slideshow_maker_slide_count', '{{slide}} of {{total}}', {
                  slide: number.format(selectedIndex + 1),
                  total: number.format(count),
                })}
              </p>
              <button
                type="button"
                className={iconControlClass}
                aria-label={t('slideshow_maker_next', 'Next slide')}
                disabled={openingStudio || selectedIndex === count - 1}
                onClick={() => selectSlide(selectedIndex + 1)}
              >
                <ChevronRightIcon
                  size={18}
                  aria-hidden="true"
                  className="rtl:rotate-180"
                />
              </button>
            </div>
            {selectedSlide.photo && (
              <div className="flex w-full items-center justify-between gap-2">
                <button
                  type="button"
                  className="min-h-11 shrink-0 px-2 text-sm font-semibold underline underline-offset-2 disabled:opacity-40"
                  disabled={openingStudio || addingPhoto}
                  onClick={() =>
                    changeSlide(selectedSlide.id, { photo: undefined })
                  }
                >
                  {t('slideshow_maker_remove_photo', 'Remove photo')}
                </button>
                <p
                  className="min-w-0 flex-1 truncate text-xs text-textItemBlur"
                  dir="auto"
                >
                  {selectedSlide.photo.name}
                </p>
              </div>
            )}
            {photoError && (
              <p className="text-sm text-newTextColor" role="alert">
                {photoError}
              </p>
            )}
          </section>

          <div className="flex min-w-0 flex-col gap-4">
            <section
              aria-labelledby="slideshow-maker-slides"
              className="flex min-w-0 flex-col gap-4 rounded-2xl border border-newBorder bg-newBgColorInner p-4 sm:p-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 id="slideshow-maker-slides" className="font-semibold">
                  {t('slideshow_maker_slides', 'Slides')}
                </h2>
                <button
                  type="button"
                  className={controlClass}
                  onClick={addSlide}
                  disabled={openingStudio || count >= CAROUSEL_MAX_SLIDES}
                >
                  <PlusIcon aria-hidden="true" />
                  {t('slideshow_maker_add_slide', 'Add slide')}
                </button>
              </div>
              <ol className="flex flex-wrap gap-2">
                {draft.slides.map((slide, index) => (
                  <li key={slide.id}>
                    <button
                      type="button"
                      className={clsx(
                        iconControlClass,
                        'tabular-nums',
                        index === selectedIndex &&
                          'border-textItemFocused bg-boxFocused text-textItemFocused'
                      )}
                      aria-label={t(
                        'slideshow_maker_slide_label',
                        'Slide {{slide}}',
                        {
                          slide: number.format(index + 1),
                        }
                      )}
                      aria-pressed={index === selectedIndex}
                      onClick={() => selectSlide(index)}
                      disabled={openingStudio}
                    >
                      {number.format(index + 1)}
                    </button>
                  </li>
                ))}
              </ol>
              <div className="flex flex-wrap items-center gap-2 border-b border-newBorder pb-3">
                <button
                  type="button"
                  className={iconControlClass}
                  aria-label={t(
                    'slideshow_maker_move_earlier',
                    'Move slide earlier'
                  )}
                  title={t(
                    'slideshow_maker_move_earlier',
                    'Move slide earlier'
                  )}
                  onClick={() => moveSlide(-1)}
                  disabled={openingStudio || selectedIndex === 0}
                >
                  <ChevronUpIcon size={18} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className={iconControlClass}
                  aria-label={t(
                    'slideshow_maker_move_later',
                    'Move slide later'
                  )}
                  title={t('slideshow_maker_move_later', 'Move slide later')}
                  onClick={() => moveSlide(1)}
                  disabled={openingStudio || selectedIndex === count - 1}
                >
                  <ChevronDownIcon size={18} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className={clsx(controlClass, 'ms-auto')}
                  onClick={removeSlide}
                  disabled={
                    openingStudio || addingPhoto || count <= CAROUSEL_MIN_SLIDES
                  }
                >
                  <TrashIcon aria-hidden="true" />
                  {t('slideshow_maker_remove_slide', 'Remove slide')}
                </button>
              </div>
              <label className="flex flex-col gap-2 text-sm font-semibold">
                {t('slideshow_maker_slide_text', 'Slide text')}
                <textarea
                  ref={textInput}
                  value={selectedSlide.text}
                  onChange={(event) =>
                    changeSlide(selectedSlide.id, { text: event.target.value })
                  }
                  maxLength={MAX_SLIDE_TEXT}
                  placeholder={t(
                    'slideshow_maker_text_placeholder',
                    'Write something for this slide'
                  )}
                  rows={3}
                  dir="auto"
                  aria-invalid={handoffError ? true : undefined}
                  aria-describedby={
                    handoffError ? 'slideshow-maker-empty-slide' : undefined
                  }
                  disabled={openingStudio}
                  className="min-h-24 w-full resize-y rounded-lg border border-newInputBorder bg-newBgColor p-3 text-base font-medium placeholder:text-textItemBlur"
                />
              </label>
              {handoffError && (
                <p
                  id="slideshow-maker-empty-slide"
                  className="text-sm"
                  role="alert"
                >
                  {handoffError}
                </p>
              )}
            </section>

            <section
              aria-labelledby="slideshow-maker-details"
              className="flex flex-col gap-3 rounded-2xl border border-newBorder bg-newBgColorInner p-4 sm:p-5"
            >
              <h2 id="slideshow-maker-details" className="font-semibold">
                {t('slideshow_maker_details', 'Slideshow details')}
              </h2>
              <label className="flex flex-col gap-2 text-sm font-semibold">
                {t('slideshow_maker_format', 'Format')}
                <select
                  value={draft.blueprint}
                  onChange={(event) =>
                    selectFormat(event.target.value as Blueprint)
                  }
                  disabled={openingStudio}
                  className="min-h-11 w-full rounded-lg border border-newInputBorder bg-newBgColor px-3 text-base font-medium"
                >
                  {Object.entries(formatNames).map(([format, name]) => (
                    <option key={format} value={format}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-2 text-sm font-semibold">
                {t('slideshow_maker_name', 'Draft name')}
                <input
                  value={draft.name}
                  maxLength={MAX_DRAFT_NAME}
                  onChange={(event) =>
                    setDraft({
                      ...draft,
                      id: crypto.randomUUID(),
                      name: event.target.value,
                    })
                  }
                  placeholder={DEFAULT_NAME}
                  dir="auto"
                  disabled={openingStudio}
                  className="min-h-11 w-full rounded-lg border border-newInputBorder bg-newBgColor px-3 text-base font-medium"
                />
              </label>
            </section>

            <section
              aria-label={t('slideshow_maker_continue', 'Continue in Studio')}
              className="space-y-3 rounded-2xl border border-newBorder bg-newBgColorInner p-4 sm:p-5"
            >
              <p className="text-sm leading-relaxed text-textItemBlur">
                {t(
                  'slideshow_maker_handoff',
                  'Your photos stay in this browser while you edit. A PostDelegate subscription unlocks watermark-free export and scheduling in Studio.'
                )}
              </p>
              <button
                type="button"
                className="flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-btnCta px-4 py-2 text-sm font-bold text-btnCtaText shadow-cta hover:bg-btnCtaHover disabled:opacity-50"
                onClick={() => void openStudio()}
                disabled={openingStudio || addingPhoto}
              >
                {openingStudio
                  ? t('slideshow_maker_opening', 'Opening Studio…')
                  : t('slideshow_maker_continue', 'Continue in Studio')}
                <ChevronRightIcon
                  size={18}
                  aria-hidden="true"
                  className="rtl:rotate-180"
                />
              </button>
              {displayStorageStatus === 'error' ? (
                <p className="text-sm text-newTextColor" role="alert">
                  {storageError}
                </p>
              ) : displayStorageStatus ? (
                <p
                  className="flex min-h-5 items-center gap-2 text-xs text-textItemBlur"
                  role="status"
                >
                  {displayStorageStatus === 'saved' && (
                    <CheckmarkIcon aria-hidden="true" />
                  )}
                  {displayStorageStatus === 'saved'
                    ? t('slideshow_maker_saved', 'Draft saved on this device')
                    : t('slideshow_maker_saving', 'Saving draft…')}
                </p>
              ) : null}
            </section>
          </div>
        </div>
      )}
    </main>
  );
}
