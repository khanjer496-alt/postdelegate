'use client';

import React, {
  FC,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import clsx from 'clsx';
import copy from 'copy-to-clipboard';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { useModals } from '@gitroom/frontend/components/layout/new-modal';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import {
  MediaBox,
  mediaLibrarySize,
} from '@gitroom/frontend/components/media/media.component';
import { ConnectAiKey } from '@gitroom/frontend/components/settings/connect.ai.key';
import {
  CAROUSEL_BOX_PADDING,
  CAROUSEL_BRIEF_CHARS,
  CAROUSEL_CAPTION_CHARS,
  CAROUSEL_COLOR,
  CAROUSEL_DEFAULT_COUNT,
  CAROUSEL_MAX_AI_PICTURES,
  CAROUSEL_TEXT_SIZES,
  carouselFooterMargin,
  carouselTextMargin,
  CAROUSEL_FOOTER_CHARS,
  CAROUSEL_MAX_SLIDES,
  CAROUSEL_MIN_SLIDES,
  CAROUSEL_REFERENCE_CHARS,
  CAROUSEL_SIZES,
  CAROUSEL_TEXT_CHARS,
  CarouselBlueprint,
  carouselBlueprints,
} from '@gitroom/nestjs-libraries/dtos/studio/carousel.limits';
import {
  CarouselSlide,
  CarouselSpec,
  StudioPosition,
  StudioProject,
  StudioTemplate,
  useStudioAi,
} from '@gitroom/frontend/components/studio/use.studio';
import {
  Segmented,
  StyleSelect,
} from '@gitroom/frontend/components/studio/studio.settings';
import { studioFontStyle } from '@gitroom/frontend/components/studio/studio.preview';
import { StudioRenderPanel } from '@gitroom/frontend/components/studio/studio.render.panel';

const DEFAULT_COLOR = CAROUSEL_COLOR;

const inputClass =
  'bg-newBgColorInner border border-newTableBorder rounded-[8px] px-[12px] text-[14px] text-textColor outline-none focus-visible:ring-2 focus-visible:ring-btnPrimary';

const newSlide = (): CarouselSlide => ({
  text: '',
  background: { color: DEFAULT_COLOR },
});

// The draft as the server takes it: a brief of two letters is left out
// instead of failing every autosave
const forSave = (spec: CarouselSpec): CarouselSpec => {
  const { brief, ...rest } = spec;
  return {
    ...rest,
    ...(brief && brief.trim().length >= 3 ? { brief } : {}),
  };
};

const messageOf = (data: any, fallback: string) =>
  Array.isArray(data?.message)
    ? data.message.join(', ')
    : typeof data?.message === 'string'
    ? data.message
    : fallback;

const Field: FC<{
  label: string;
  htmlFor: string;
  children: React.ReactNode;
}> = ({ label, htmlFor, children }) => (
  <div className="flex flex-col gap-[6px]">
    <label htmlFor={htmlFor} className="text-[14px]">
      {label}
    </label>
    {children}
  </div>
);

// One slide as the render draws it, scaled to the width it is shown at
const SlideFrame: FC<{
  spec: CarouselSpec;
  slide: CarouselSlide;
  width: number;
}> = ({ spec, slide, width }) => {
  const t = useT();
  const size = CAROUSEL_SIZES[spec.shape || 'portrait'];
  const scale = width / size.width;
  const look = spec.look || 'outline';
  const position: StudioPosition = spec.position || 'center';
  const margin = carouselTextMargin(spec.shape, position) * scale;
  const font = studioFontStyle(
    spec.style,
    CAROUSEL_TEXT_SIZES[spec.size || 'medium'] +
      (spec.style === 'impact' ? 12 : 0),
    scale
  );
  const text: React.CSSProperties = {
    ...font,
    color: spec.textColor || '#FFFFFF',
    whiteSpace: 'pre-line',
    ...(look === 'outline'
      ? { WebkitTextStroke: `${5 * scale * 2}px #000` }
      : look === 'shadow'
      ? {
          WebkitTextStroke: '0',
          textShadow: `${5 * scale}px ${5 * scale}px 0 rgba(0,0,0,0.7)`,
        }
      : {
          WebkitTextStroke: '0',
          background: spec.boxColor || '#000000',
          padding: `${CAROUSEL_BOX_PADDING * scale}px`,
          boxDecorationBreak: 'clone',
          WebkitBoxDecorationBreak: 'clone',
        }),
  };

  return (
    <div
      className="relative overflow-hidden rounded-[8px] shrink-0"
      style={{
        width,
        aspectRatio: `${size.width} / ${size.height}`,
        background: slide.background.color || DEFAULT_COLOR,
      }}
    >
      {!!slide.background.path && (
        <img
          src={slide.background.path}
          alt=""
          className="absolute inset-0 w-full h-full object-cover"
          style={{
            objectPosition: `${(slide.background.focus?.x ?? 0.5) * 100}% ${
              (slide.background.focus?.y ?? 0.5) * 100
            }%`,
          }}
        />
      )}
      {!slide.background.mediaId && !!slide.background.ai && (
        <div className="absolute inset-0 bg-gradient-to-br from-newBgLineColor to-newSep flex items-start justify-end p-[6px]">
          <span className="text-[10px] font-[600] px-[6px] py-[2px] rounded-full bg-black/60 text-white">
            {t('studio_carousel_ai_picture_short', 'AI picture')}
          </span>
        </div>
      )}
      {(!!slide.background.path || !!slide.background.ai) &&
        spec.dim !== false && <div className="absolute inset-0 bg-black/35" />}
      {!!slide.text?.trim() && (
        <div
          className="absolute inset-x-0 flex text-center pointer-events-none"
          style={{
            paddingLeft: 80 * scale,
            paddingRight: 80 * scale,
            ...(position === 'top'
              ? { top: margin }
              : position === 'bottom'
              ? { bottom: margin }
              : { top: '50%', transform: 'translateY(-50%)' }),
          }}
        >
          <span className="w-full">
            <span style={text}>{slide.text.trim()}</span>
          </span>
        </div>
      )}
      {!!spec.footer?.trim() && (
        <div
          className="absolute inset-x-0 text-center pointer-events-none"
          style={{
            bottom: carouselFooterMargin(spec.shape) * scale,
            ...studioFontStyle('clean', 34, scale),
            color: spec.textColor || '#FFFFFF',
            // an outline in the outline look, a shadow otherwise, as rendered
            ...(look === 'outline'
              ? { WebkitTextStroke: `${3 * scale * 2}px #000` }
              : {
                  WebkitTextStroke: '0',
                  textShadow: `${3 * scale}px ${3 * scale}px 0 rgba(0,0,0,0.5)`,
                }),
          }}
        >
          {spec.footer.trim()}
        </div>
      )}
    </div>
  );
};

// "Carousel": text slides over colours or pictures, written by the customer,
// by the workspace's own AI or by their assistant over MCP, each saved as a
// picture to post together. Every change is saved after a short pause and
// before anything the server reads (the AI, the render)
export const StudioCarouselEditor: FC<{
  project: StudioProject;
  template?: StudioTemplate;
  onChanged: () => void;
}> = ({ project, template, onChanged }) => {
  const t = useT();
  const fetch = useFetch();
  const toaster = useToaster();
  const modals = useModals();
  const user = useUser();
  const { data: ai } = useStudioAi();
  const briefId = useId();
  const referenceId = useId();
  const textId = useId();
  const footerId = useId();
  const captionId = useId();
  const [spec, setSpec] = useState<CarouselSpec>(() => {
    const saved = project.spec as unknown as Partial<CarouselSpec>;
    return {
      shape: 'portrait',
      look: 'outline',
      size: 'medium',
      style: 'bold',
      position: 'center',
      blueprint: 'tips',
      count: CAROUSEL_DEFAULT_COUNT,
      ...saved,
      slides: saved.slides?.length ? saved.slides : [newSlide(), newSlide()],
    };
  });
  const [name, setName] = useState(project.name);
  const [current, setCurrent] = useState(0);
  const [writing, setWriting] = useState(false);
  const saved = useRef(JSON.stringify(forSave(spec)));
  const pending = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const latest = useRef(spec);
  latest.current = spec;

  const connected = !!ai?.connected || !!user?.aiAvailable;
  const slides = spec.slides;
  const slide = slides[Math.min(current, slides.length - 1)];

  const save = useCallback(async () => {
    clearTimeout(pending.current);
    const body = JSON.stringify(forSave(latest.current));
    if (body === saved.current) {
      return true;
    }
    const response = await fetch(`/studio/projects/${project.id}`, {
      method: 'PUT',
      body: JSON.stringify({ spec: forSave(latest.current) }),
    });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      toaster.show(
        messageOf(data, t('studio_save_failed', 'Could not save')),
        'warning'
      );
      return false;
    }
    saved.current = body;
    return true;
  }, [project.id]);

  const change = useCallback(
    (patch: Partial<CarouselSpec>) => {
      setSpec((value) => ({ ...value, ...patch }));
      clearTimeout(pending.current);
      pending.current = setTimeout(() => save(), 800);
    },
    [save]
  );

  // what is left unsaved goes when the editor closes
  useEffect(() => () => void save(), [save]);

  const setSlide = (index: number, patch: Partial<CarouselSlide>) =>
    change({
      slides: latest.current.slides.map((item, at) =>
        at === index ? { ...item, ...patch } : item
      ),
    });

  const setBackground = (
    index: number,
    background: CarouselSlide['background']
  ) => setSlide(index, { background });

  const addSlide = () => {
    if (slides.length >= CAROUSEL_MAX_SLIDES) {
      return;
    }
    // a new slide takes the background of the one before it
    const last = slides[slides.length - 1];
    change({
      slides: [
        ...slides,
        {
          text: '',
          background: last ? { ...last.background } : newSlide().background,
        },
      ],
    });
    setCurrent(slides.length);
  };

  const removeSlide = (index: number) => {
    if (slides.length <= CAROUSEL_MIN_SLIDES) {
      return;
    }
    change({ slides: slides.filter((_, at) => at !== index) });
    setCurrent((value) => Math.max(0, Math.min(value, slides.length - 2)));
  };

  const moveSlide = (index: number, by: -1 | 1) => {
    const to = index + by;
    if (to < 0 || to >= slides.length) {
      return;
    }
    const next = [...slides];
    [next[index], next[to]] = [next[to], next[index]];
    change({ slides: next });
    setCurrent(to);
  };

  const rename = useCallback(async () => {
    if (!name.trim() || name === project.name) {
      return;
    }
    await fetch(`/studio/projects/${project.id}`, {
      method: 'PUT',
      body: JSON.stringify({ name: name.trim() }),
    });
    onChanged();
  }, [name, project]);

  const pickPicture = useCallback(
    (index: number) => {
      modals.openModal({
        title: t('media_library', 'Media Library'),
        askClose: false,
        closeOnEscape: true,
        fullScreen: true,
        size: mediaLibrarySize(),
        height: mediaLibrarySize(),
        children: (close) => (
          <MediaBox
            type="image"
            setMedia={(selected) => {
              const media = selected[0];
              if (media) {
                setBackground(index, { mediaId: media.id, path: media.path });
              }
              close();
            }}
            closeModal={close}
          />
        ),
      });
    },
    [modals, change]
  );

  const writeSlides = useCallback(async () => {
    if ((spec.brief || '').trim().length < 3) {
      toaster.show(
        t('studio_ai_topic_first', 'Describe the topic or product first'),
        'warning'
      );
      return;
    }
    setWriting(true);
    try {
      if (!(await save())) {
        return;
      }
      const response = await fetch(`/studio/projects/${project.id}/ai-slides`, {
        method: 'POST',
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        toaster.show(
          messageOf(
            data,
            t('studio_carousel_ai_failed', 'The slides could not be written')
          ),
          'warning'
        );
        return;
      }
      change({ slides: data.slides, caption: data.caption });
      setCurrent(0);
    } finally {
      setWriting(false);
    }
  }, [spec.brief, project.id, save, change]);

  const blueprintLabels: Record<CarouselBlueprint, string> = {
    tips: t('studio_carousel_blueprint_tips', 'Tips'),
    'problem-solution': t(
      'studio_carousel_blueprint_problem',
      'Problem and solution'
    ),
    myths: t('studio_carousel_blueprint_myths', 'Myths'),
    story: t('studio_carousel_blueprint_story', 'Story'),
    'how-to': t('studio_carousel_blueprint_how_to', 'How-to'),
  };

  const backgroundKind = slide.background.mediaId
    ? 'picture'
    : slide.background.ai
    ? 'ai'
    : 'color';

  // the AI makes a few pictures at most, all on the customer's own key
  const aiPictures = slides.filter(
    (item) => !item.background.mediaId && item.background.ai
  ).length;
  const canAddAi =
    backgroundKind === 'ai' || aiPictures < CAROUSEL_MAX_AI_PICTURES;

  // a slide with no text over a plain colour renders as a blank picture
  const emptySlide = slides.findIndex(
    (item) =>
      !item.text?.trim() && !item.background.mediaId && !item.background.ai
  );

  // what is still needed before a render, in the words the panel shows
  const missing =
    slides.length < CAROUSEL_MIN_SLIDES
      ? t('studio_carousel_need_slides', 'Add at least {{n}} slides', {
          n: CAROUSEL_MIN_SLIDES,
        })
      : slides.every((item) => !item.text?.trim())
      ? t('studio_carousel_need_text', 'Write the text of the slides')
      : emptySlide >= 0
      ? t(
          'studio_carousel_empty_slide',
          'Slide {{n}} is empty: write its text or give it a picture',
          { n: emptySlide + 1 }
        )
      : aiPictures > CAROUSEL_MAX_AI_PICTURES
      ? t(
          'studio_carousel_too_many_ai',
          'Use {{n}} AI pictures at most, pick a colour or a picture for the others',
          { n: CAROUSEL_MAX_AI_PICTURES }
        )
      : aiPictures > 0 && !connected
      ? t(
          'studio_carousel_need_key',
          'Connect your OpenAI key for the AI pictures, or pick a colour or a picture instead'
        )
      : undefined;

  return (
    <div className="flex flex-1 gap-[20px] tablet:flex-col min-w-0">
      {/* the slide being edited, and every slide below it */}
      <div className="w-[300px] tablet:w-full tablet:max-w-[340px] tablet:self-center shrink-0 flex flex-col gap-[10px]">
        <SlideFrame spec={spec} slide={slide} width={300} />
        <div className="flex items-center justify-between text-[14px]">
          <span className="font-[600]">
            {t('studio_carousel_slides', 'Slides')}
          </span>
          <span className="text-[12px] text-textItemBlur tabular-nums">
            {slides.length}/{CAROUSEL_MAX_SLIDES}
          </span>
        </div>
        <div className="grid grid-cols-4 gap-[6px]">
          {slides.map((item, index) => (
            <button
              key={index}
              type="button"
              onClick={() => setCurrent(index)}
              aria-current={index === current}
              aria-label={t('studio_carousel_slide_n', 'Slide {{n}}', {
                n: index + 1,
              })}
              className={clsx(
                'rounded-[8px] p-[2px] border-[2px] outline-none focus-visible:ring-2 focus-visible:ring-btnPrimary',
                index === current ? 'border-btnPrimary' : 'border-transparent'
              )}
            >
              <SlideFrame spec={spec} slide={item} width={64} />
            </button>
          ))}
          {slides.length < CAROUSEL_MAX_SLIDES && (
            <button
              type="button"
              onClick={addSlide}
              aria-label={t('studio_carousel_add_slide', 'Add a slide')}
              className="rounded-[8px] border border-dashed border-newTableBorder text-textItemBlur hover:bg-boxHover flex items-center justify-center min-h-[80px]"
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 21 20"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M10.5 4.17V15.83M4.67 10H16.33"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                />
              </svg>
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 min-w-0 flex flex-col gap-[18px]">
        <div className="flex flex-wrap items-center gap-[10px]">
          <label className="flex-1 min-w-[200px] flex flex-col">
            <span className="text-[12px] text-textItemBlur">
              {t('studio_project_title', 'Project title')}
            </span>
            <input
              value={name}
              maxLength={100}
              onChange={(e) => setName(e.target.value)}
              onBlur={rename}
              className="w-full h-[42px] bg-transparent text-[20px] leading-[1.4] font-[600] text-textColor outline-none border-b border-transparent focus:border-newTableBorder"
            />
          </label>
          {!!template && (
            <span className="text-[13px] text-textItemBlur px-[10px] py-[4px] rounded-full bg-newBgLineColor">
              {template.title}
            </span>
          )}
        </div>

        <section className="flex flex-col gap-[14px]">
          <h2 className="text-[16px] font-[600]">
            {t('studio_carousel_step_write', '1. Write the slides')}
          </h2>
          {connected ? (
            <>
              <Field
                label={t('studio_ai_topic', 'Topic or product')}
                htmlFor={briefId}
              >
                <textarea
                  id={briefId}
                  value={spec.brief || ''}
                  maxLength={CAROUSEL_BRIEF_CHARS}
                  rows={3}
                  onChange={(e) => change({ brief: e.target.value })}
                  placeholder={t(
                    'studio_carousel_brief_placeholder',
                    'Five mistakes people make when they start running'
                  )}
                  className={`${inputClass} py-[10px] resize-none`}
                />
              </Field>
              <div className="flex flex-wrap gap-[20px]">
                <Segmented
                  label={t('studio_carousel_blueprint', 'Story shape')}
                  value={spec.blueprint || 'tips'}
                  options={carouselBlueprints.map((value) => ({
                    value,
                    label: blueprintLabels[value],
                  }))}
                  onChange={(value) =>
                    change({ blueprint: value as CarouselBlueprint })
                  }
                />
                <Segmented
                  label={t('studio_carousel_count', 'Slides')}
                  value={String(spec.count || CAROUSEL_DEFAULT_COUNT)}
                  options={[
                    ...new Set([
                      4,
                      6,
                      8,
                      10,
                      spec.count || CAROUSEL_DEFAULT_COUNT,
                    ]),
                  ]
                    .sort((a, b) => a - b)
                    .map(String)
                    .map((value) => ({
                      value,
                      label: value,
                    }))}
                  onChange={(value) => change({ count: Number(value) })}
                />
              </div>
              <details className="group">
                <summary className="text-[13px] text-textItemBlur cursor-pointer select-none">
                  {t(
                    'studio_carousel_reference_toggle',
                    'Paste a post you like (optional)'
                  )}
                </summary>
                <div className="pt-[8px]">
                  <Field
                    label={t(
                      'studio_carousel_reference',
                      'A post you like: your AI reuses its structure, never its words'
                    )}
                    htmlFor={referenceId}
                  >
                    <textarea
                      id={referenceId}
                      value={spec.reference || ''}
                      maxLength={CAROUSEL_REFERENCE_CHARS}
                      rows={4}
                      onChange={(e) => change({ reference: e.target.value })}
                      className={`${inputClass} py-[10px] resize-y`}
                    />
                  </Field>
                </div>
              </details>
              <div className="flex flex-col gap-[6px]">
                <button
                  type="button"
                  disabled={writing}
                  onClick={writeSlides}
                  className="h-[40px] px-[14px] rounded-[8px] bg-btnPrimary text-white text-[14px] font-[600] disabled:opacity-50 self-start"
                >
                  {writing
                    ? t('studio_carousel_writing', 'Writing the slides…')
                    : t('studio_carousel_write', 'Write the slides with my AI')}
                </button>
                <div className="text-[12px] text-textItemBlur">
                  {t(
                    'studio_carousel_write_hint',
                    'This replaces the text of every slide. Uses your OpenAI key; OpenAI bills you.'
                  )}
                </div>
              </div>
            </>
          ) : (
            <div className="rounded-[10px] border border-newTableBorder overflow-hidden">
              <ConnectAiKey
                mcp
                title={t(
                  'studio_carousel_connect_title',
                  'Connect your AI to write the slides'
                )}
                description={t(
                  'studio_carousel_connect_description',
                  'Carousels run on your own OpenAI key, so OpenAI bills you, not PostDelegate. Or let Claude or ChatGPT write them over MCP. You can also type every slide yourself below.'
                )}
              />
            </div>
          )}
        </section>

        <section className="flex flex-col gap-[14px] border-t border-newTableBorder pt-[16px]">
          <div className="flex flex-wrap items-center justify-between gap-[10px]">
            <h2 className="text-[16px] font-[600]">
              {t('studio_carousel_slide_title', 'Slide {{n}}', {
                n: current + 1,
              })}
            </h2>
            <div className="flex gap-[6px]">
              <button
                type="button"
                disabled={current === 0}
                onClick={() => moveSlide(current, -1)}
                className="h-[32px] px-[10px] rounded-[8px] bg-btnSimple text-btnText text-[13px] disabled:opacity-50"
              >
                {t('studio_carousel_move_earlier', 'Move earlier')}
              </button>
              <button
                type="button"
                disabled={current === slides.length - 1}
                onClick={() => moveSlide(current, 1)}
                className="h-[32px] px-[10px] rounded-[8px] bg-btnSimple text-btnText text-[13px] disabled:opacity-50"
              >
                {t('studio_carousel_move_later', 'Move later')}
              </button>
              <button
                type="button"
                disabled={slides.length <= CAROUSEL_MIN_SLIDES}
                onClick={() => removeSlide(current)}
                className="h-[32px] px-[10px] rounded-[8px] bg-btnSimple text-btnText text-[13px] hover:text-red-400 disabled:opacity-50"
              >
                {t('studio_carousel_remove_slide', 'Remove')}
              </button>
            </div>
          </div>
          <Field label={t('studio_carousel_text', 'Text')} htmlFor={textId}>
            <textarea
              id={textId}
              value={slide.text || ''}
              maxLength={CAROUSEL_TEXT_CHARS}
              rows={3}
              onChange={(e) => setSlide(current, { text: e.target.value })}
              placeholder={
                current === 0
                  ? t(
                      'studio_hook_placeholder',
                      'The line that stops the scroll'
                    )
                  : undefined
              }
              className={`${inputClass} py-[10px] resize-y`}
            />
          </Field>
          <Segmented
            label={t('studio_carousel_background', 'Background')}
            value={backgroundKind}
            options={[
              { value: 'color', label: t('studio_background_color', 'Colour') },
              {
                value: 'picture',
                label: t('studio_carousel_picture', 'Picture'),
              },
              ...(canAddAi
                ? [
                    {
                      value: 'ai',
                      label: t('studio_carousel_ai_picture', 'AI picture'),
                    },
                  ]
                : []),
            ]}
            onChange={(value) =>
              value === 'picture'
                ? pickPicture(current)
                : value === 'ai'
                ? setBackground(current, { ai: true })
                : setBackground(current, {
                    color: slide.background.color || DEFAULT_COLOR,
                  })
            }
          />
          {backgroundKind === 'color' && (
            <label className="flex items-center gap-[10px] text-[14px]">
              <input
                type="color"
                value={slide.background.color || DEFAULT_COLOR}
                onChange={(e) =>
                  setBackground(current, {
                    color: e.target.value.toUpperCase(),
                  })
                }
                className="w-[36px] h-[28px] rounded-[6px] bg-transparent"
              />
              {t('studio_background_color', 'Colour')}
            </label>
          )}
          {backgroundKind === 'picture' && (
            <button
              type="button"
              onClick={() => pickPicture(current)}
              className="h-[36px] px-[12px] rounded-[8px] bg-btnSimple text-btnText text-[13px] self-start"
            >
              {t('studio_carousel_change_picture', 'Change the picture')}
            </button>
          )}
          {backgroundKind === 'ai' && (
            <div className="text-[12px] text-textItemBlur">
              {t(
                'studio_carousel_ai_picture_hint',
                'Your AI makes a picture from the text of this slide when you make the pictures, and again when the text changes. {{n}} AI pictures at most. Uses your OpenAI key; OpenAI bills you.',
                { n: CAROUSEL_MAX_AI_PICTURES }
              )}
            </div>
          )}
        </section>

        <section className="flex flex-col gap-[14px] border-t border-newTableBorder pt-[16px]">
          <h2 className="text-[16px] font-[600]">
            {t('studio_carousel_step_look', '2. Look')}
          </h2>
          <div className="flex flex-wrap gap-[20px]">
            <Segmented
              label={t('studio_carousel_shape', 'Shape')}
              value={spec.shape || 'portrait'}
              options={[
                {
                  value: 'portrait',
                  label: t('studio_carousel_shape_portrait', '4:5 feed'),
                },
                {
                  value: 'story',
                  label: t('studio_carousel_shape_story', '9:16 full screen'),
                },
              ]}
              onChange={(value) =>
                change({ shape: value as CarouselSpec['shape'] })
              }
            />
            <Segmented
              label={t('studio_carousel_look', 'Text look')}
              value={spec.look || 'outline'}
              options={[
                {
                  value: 'outline',
                  label: t('studio_carousel_look_outline', 'Outline'),
                },
                {
                  value: 'shadow',
                  label: t('studio_carousel_look_shadow', 'Shadow'),
                },
                { value: 'box', label: t('studio_carousel_look_box', 'Box') },
              ]}
              onChange={(value) =>
                change({ look: value as CarouselSpec['look'] })
              }
            />
            <Segmented
              label={t('studio_carousel_size', 'Text size')}
              value={spec.size || 'medium'}
              options={[
                {
                  value: 'small',
                  label: t('studio_carousel_size_small', 'Small'),
                },
                {
                  value: 'medium',
                  label: t('studio_carousel_size_medium', 'Medium'),
                },
                {
                  value: 'large',
                  label: t('studio_carousel_size_large', 'Large'),
                },
              ]}
              onChange={(value) =>
                change({ size: value as CarouselSpec['size'] })
              }
            />
            <Segmented
              label={t('studio_position', 'Position')}
              value={spec.position || 'center'}
              options={[
                { value: 'top', label: t('studio_top', 'Top') },
                { value: 'center', label: t('studio_center', 'Center') },
                { value: 'bottom', label: t('studio_bottom', 'Bottom') },
              ]}
              onChange={(value) =>
                change({ position: value as StudioPosition })
              }
            />
          </div>
          <div className="flex flex-wrap gap-[20px] items-end">
            <StyleSelect
              label={t('studio_text_style', 'Text style')}
              value={spec.style || 'bold'}
              onChange={(style) => change({ style })}
            />
            <label className="flex items-center gap-[10px] text-[14px] h-[42px]">
              <input
                type="color"
                value={spec.textColor || '#FFFFFF'}
                onChange={(e) =>
                  change({ textColor: e.target.value.toUpperCase() })
                }
                className="w-[36px] h-[28px] rounded-[6px] bg-transparent"
              />
              {t('studio_text_colour', 'Text colour')}
            </label>
            {spec.look === 'box' && (
              <label className="flex items-center gap-[10px] text-[14px] h-[42px]">
                <input
                  type="color"
                  value={spec.boxColor || '#000000'}
                  onChange={(e) =>
                    change({ boxColor: e.target.value.toUpperCase() })
                  }
                  className="w-[36px] h-[28px] rounded-[6px] bg-transparent"
                />
                {t('studio_carousel_box_color', 'Box colour')}
              </label>
            )}
            <label className="flex items-center gap-[10px] text-[14px] h-[42px]">
              <input
                type="checkbox"
                checked={spec.dim !== false}
                onChange={(e) => change({ dim: e.target.checked })}
              />
              {t('studio_carousel_dim', 'Darken pictures')}
            </label>
          </div>
          <Field
            label={t('studio_carousel_footer', 'Footer on every slide')}
            htmlFor={footerId}
          >
            <input
              id={footerId}
              value={spec.footer || ''}
              maxLength={CAROUSEL_FOOTER_CHARS}
              onChange={(e) => change({ footer: e.target.value })}
              placeholder={t(
                'studio_carousel_footer_placeholder',
                '@yourhandle'
              )}
              className={`${inputClass} h-[42px] max-w-[320px]`}
            />
          </Field>
          <Field
            label={t('studio_carousel_caption', 'Caption')}
            htmlFor={captionId}
          >
            <textarea
              id={captionId}
              value={spec.caption || ''}
              maxLength={CAROUSEL_CAPTION_CHARS}
              rows={3}
              onChange={(e) => change({ caption: e.target.value })}
              className={`${inputClass} py-[10px] resize-y`}
            />
          </Field>
          {!!spec.caption?.trim() && (
            <button
              type="button"
              onClick={() => {
                copy(spec.caption || '');
                toaster.show(
                  t('studio_carousel_caption_copied', 'Caption copied'),
                  'success'
                );
              }}
              className="h-[32px] px-[12px] rounded-[8px] bg-btnSimple text-btnText text-[13px] self-start"
            >
              {t('studio_carousel_copy_caption', 'Copy the caption')}
            </button>
          )}
        </section>
      </div>

      <div className="w-[320px] tablet:w-full shrink-0 flex flex-col gap-[12px]">
        <StudioRenderPanel
          projectId={project.id}
          latest={project.renders?.[0]}
          missing={missing}
          tooLong={false}
          save={save}
          onRendered={onChanged}
          content={spec.caption}
          output={template?.output}
        />
      </div>
    </div>
  );
};
