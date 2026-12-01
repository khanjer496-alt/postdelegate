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
  CAROUSEL_BLUEPRINTS,
  CAROUSEL_CAPTION_CHARS,
  CAROUSEL_COLOR,
  CAROUSEL_DEFAULT_COUNT,
  CAROUSEL_MAX_AI_PICTURES,
  CAROUSEL_SUBTEXT_CHARS,
  CAROUSEL_BLOCK_CHARS,
  CAROUSEL_DIM,
  CAROUSEL_MAX_FONT_SIZE,
  CAROUSEL_MAX_TEXT_BLOCKS,
  CAROUSEL_MIN_FONT_SIZE,
  carouselBlockCentre,
  carouselFontSize,
  carouselFooterMargin,
  carouselLookStyle,
  carouselPlacement,
  carouselReadable,
  carouselSubtextSize,
  carouselTextMargin,
  CAROUSEL_FOOTER_CHARS,
  CAROUSEL_MAX_SLIDES,
  CAROUSEL_PHOTO_QUERY_CHARS,
  CAROUSEL_MIN_SLIDES,
  CAROUSEL_REFERENCE_CHARS,
  CAROUSEL_SIZES,
  CAROUSEL_TEXT_CHARS,
  CarouselBlueprint,
  CarouselLook,
  CarouselTextSize,
  isCarouselBlueprint,
} from '@gitroom/nestjs-libraries/dtos/studio/carousel.limits';
import {
  CarouselPlace,
  CarouselSlide,
  CarouselSpec,
  CarouselTextBlock,
  StudioPosition,
  StudioProject,
  StudioTemplate,
  useStudioAi,
  useStudioStock,
} from '@gitroom/frontend/components/studio/use.studio';
import {
  StudioStockPicked,
  StudioStockPicker,
  useStudioStockImport,
} from '@gitroom/frontend/components/studio/studio.stock';
import {
  Segmented,
  StyleSelect,
} from '@gitroom/frontend/components/studio/studio.settings';
import { studioFontStyle } from '@gitroom/frontend/components/studio/studio.preview';
import { StudioRenderPanel } from '@gitroom/frontend/components/studio/studio.render.panel';
import { ReportButton } from '@gitroom/frontend/components/content-reports/report.button';
import { StudioCarouselFormatPicker } from '@gitroom/frontend/components/studio/studio.carousel.format.picker';
import { StudioCarouselBrief } from '@gitroom/frontend/components/studio/studio.carousel.brief';
import { StudioCameraRoll } from '@gitroom/frontend/components/studio/studio.camera.roll';

const DEFAULT_COLOR = CAROUSEL_COLOR;

const inputClass =
  'min-w-0 max-w-full bg-newBgColorInner border border-newTableBorder rounded-[8px] px-[12px] text-[14px] text-textColor outline-none focus-visible:ring-2 focus-visible:ring-btnPrimary';

const shortcutClass =
  'flex min-h-[44px] min-w-0 items-center justify-center rounded-[8px] px-[6px] py-[6px] text-center text-[13px] font-[600] [overflow-wrap:anywhere] focus-visible:ring-2 focus-visible:ring-btnPrimary';

const newSlide = (): CarouselSlide => ({
  text: '',
  background: { color: DEFAULT_COLOR },
});

// The draft as the server takes it: a brief of two letters is left out
// instead of failing every autosave
const forSave = (spec: CarouselSpec): CarouselSpec => {
  const { brief, blueprint, ...rest } = spec;
  return {
    ...rest,
    ...(isCarouselBlueprint(blueprint) ? { blueprint } : {}),
    ...(brief && brief.trim().length >= 3 ? { brief } : {}),
  };
};

const canFillStockPhoto = (slide: CarouselSlide) =>
  !!slide.photoQuery?.trim() && !slide.background.mediaId && !slide.background.ai;

const hasSlideText = (slide: CarouselSlide) =>
  !!slide.text?.trim() ||
  !!slide.subtext?.trim() ||
  !!slide.blocks?.some((block) => block.text?.trim());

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
  <div className="flex min-w-0 flex-col gap-[6px]">
    <label htmlFor={htmlFor} className="text-[14px]">
      {label}
    </label>
    {children}
  </div>
);

// How a look draws text of a size on the preview, the render's numbers
// scaled: a stroke is drawn behind the letters at twice the ASS outline, as
// libass draws it around them
const lookCss = (
  spec: CarouselSpec,
  style: CarouselSpec['style'],
  size: number,
  scale: number,
  color: string
): React.CSSProperties => {
  const drawn = carouselLookStyle(
    spec.look || 'outline',
    size,
    spec.boxColor
  );
  const boxColor = spec.boxColor;
  return {
    ...studioFontStyle(style, size, scale),
    color,
    whiteSpace: 'pre-line',
    ...(drawn.box
      ? {
          WebkitTextStroke: '0',
          background: boxColor || drawn.boxColor,
          padding: `${drawn.outline * scale}px`,
          boxDecorationBreak: 'clone',
          WebkitBoxDecorationBreak: 'clone',
        }
      : drawn.shadow
      ? {
          WebkitTextStroke: '0',
          textShadow: `${drawn.shadow * scale}px ${
            drawn.shadow * scale
          }px 0 rgba(0,0,0,0.7)`,
        }
      : {
          WebkitTextStroke: drawn.outline
            ? `${drawn.outline * scale * 2}px #000`
            : '0',
          paintOrder: 'stroke fill',
        }),
  };
};

// How bright a picture is in bands from top to bottom, as the render
// measures it, for auto-readability in the preview; nothing while it loads
// or when the browser may not read the picture (another site's photo)
const IMAGE_BANDS = 10;
const useImageBands = (path: string | undefined, wanted: boolean) => {
  const [bands, setBands] = useState<number[] | undefined>(undefined);
  useEffect(() => {
    setBands(undefined);
    if (!path || !wanted) {
      return;
    }
    let live = true;
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 16;
        canvas.height = IMAGE_BANDS * 8;
        const context = canvas.getContext('2d');
        if (!context) {
          return;
        }
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        const { data } = context.getImageData(
          0,
          0,
          canvas.width,
          canvas.height
        );
        const rows = canvas.width * 8;
        const found = Array.from({ length: IMAGE_BANDS }, (_, band) => {
          let sum = 0;
          for (let at = band * rows; at < (band + 1) * rows; at++) {
            sum +=
              0.2126 * data[at * 4] +
              0.7152 * data[at * 4 + 1] +
              0.0722 * data[at * 4 + 2];
          }
          return sum / rows / 255;
        });
        if (live) {
          setBands(found);
        }
      } catch (err) {
        // a picture the browser may not read keeps the usual darkening
      }
    };
    image.src = path;
    return () => {
      live = false;
    };
  }, [path, wanted]);
  return bands;
};

// The blocks of text of a slide as the render lays them out: the slide's
// own text (and its small line) first, then its other blocks
const slideBlocks = (spec: CarouselSpec, slide: CarouselSlide) => {
  const fallback = slide.position || spec.position || 'center';
  const look = spec.look || 'outline';
  return [
    {
      text: slide.text,
      subtext: slide.subtext,
      style: spec.style,
      size: carouselFontSize(spec.style, slide.size || spec.size, slide.fontSize),
      placement: carouselPlacement(slide, fallback),
      textColor: slide.textColor,
    },
    ...(slide.blocks || [])
      .slice(0, CAROUSEL_MAX_TEXT_BLOCKS - 1)
      .map((block) => ({
        text: block.text,
        subtext: undefined as string | undefined,
        style: block.style || spec.style,
        size: carouselFontSize(
          block.style || spec.style,
          block.size || spec.size,
          block.fontSize
        ),
        placement: carouselPlacement(block, fallback),
        textColor: block.textColor,
      })),
  ].map((block) => ({
    ...block,
    textColor:
      block.textColor ||
      spec.textColor ||
      carouselLookStyle(look, block.size, spec.boxColor).textColor,
  }));
};

// One slide as the render draws it, scaled to the width it is shown at;
// what the slide sets wins over the carousel, as in the render. With
// onPlace, a block of text is dragged to a free place (x, y in %)
const SlideFrame: FC<{
  spec: CarouselSpec;
  slide: CarouselSlide;
  width: number;
  measureWidth?: boolean;
  onPlace?: (block: number, x: number, y: number) => void;
}> = ({ spec, slide, width, measureWidth, onPlace }) => {
  const t = useT();
  const frame = useRef<HTMLDivElement>(null);
  const dragging = useRef<number | null>(null);
  const size = CAROUSEL_SIZES[spec.shape || 'portrait'];
  const responsive = !!onPlace || !!measureWidth;
  const [frameWidth, setFrameWidth] = useState(width);
  const scale = frameWidth / size.width;
  const look = spec.look || 'outline';
  const picture = !!slide.background.path;
  const blocks = slideBlocks(spec, slide);
  const bands = useImageBands(slide.background.path, !!spec.readable);
  const readable = !spec.readable
    ? {
        dim: picture && spec.dim !== false ? CAROUSEL_DIM : 0,
        colors: blocks.map((block) => block.textColor),
      }
    : carouselReadable({
        look: spec.look,
        ...(picture
          ? { bands }
          : { color: slide.background.color || DEFAULT_COLOR }),
        blocks: blocks.map((block) => ({
          at: carouselBlockCentre(block.placement, spec.shape, block.size),
          textColor: block.textColor,
        })),
        dim: picture && spec.dim !== false ? CAROUSEL_DIM : 0,
      });

  useEffect(() => {
    const element = frame.current;
    if (!responsive || !element || typeof ResizeObserver === 'undefined') {
      return;
    }
    const observer = new ResizeObserver(([entry]) => {
      if (entry && entry.contentRect.width > 0) {
        setFrameWidth(entry.contentRect.width);
      }
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [responsive]);

  const place = (event: React.PointerEvent) => {
    const box = frame.current?.getBoundingClientRect();
    if (dragging.current === null || !box || !onPlace) {
      return;
    }
    const percent = (value: number) =>
      Math.round(Math.min(100, Math.max(0, value)) * 10) / 10;
    onPlace(
      dragging.current,
      percent(((event.clientX - box.left) / box.width) * 100),
      percent(((event.clientY - box.top) / box.height) * 100)
    );
  };

  return (
    <div
      ref={frame}
      className="relative max-w-full overflow-hidden rounded-[8px] shrink-0"
      style={{
        width,
        aspectRatio: `${size.width} / ${size.height}`,
        background: slide.background.color || DEFAULT_COLOR,
      }}
      onPointerMove={place}
      onPointerUp={() => (dragging.current = null)}
      onPointerCancel={() => (dragging.current = null)}
    >
      {picture && (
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
      {readable.dim > 0 && (
        <div
          className="absolute inset-0 bg-black"
          style={{ opacity: readable.dim }}
        />
      )}
      {!picture && !!slide.background.ai && spec.dim !== false && (
        <div className="absolute inset-0 bg-black/35" />
      )}
      {blocks.map((block, index) => {
        if (!block.text?.trim() && !block.subtext?.trim()) {
          return null;
        }
        const color = readable.colors[index] || block.textColor;
        const text = lookCss(spec, block.style, block.size, scale, color);
        const subtext = lookCss(
          spec,
          block.style,
          carouselSubtextSize(block.size),
          scale,
          color
        );
        const { placement } = block;
        const margin = placement.free
          ? 0
          : carouselTextMargin(spec.shape, placement.position) * scale;
        return (
          <div
            key={index}
            className={clsx(
              'absolute flex text-center',
              onPlace
                ? 'cursor-move touch-none select-none'
                : 'pointer-events-none'
            )}
            onPointerDown={(event) => {
              if (!onPlace) {
                return;
              }
              event.preventDefault();
              frame.current?.setPointerCapture?.(event.pointerId);
              dragging.current = index;
            }}
            style={
              placement.free
                ? {
                    // the wrap width of the render, centred on the point
                    width: (size.width - 160) * scale,
                    left: `${placement.x}%`,
                    top: `${placement.y}%`,
                    transform: 'translate(-50%, -50%)',
                    justifyContent: 'center',
                  }
                : {
                    left: 0,
                    right: 0,
                    paddingLeft: 80 * scale,
                    paddingRight: 80 * scale,
                    ...(placement.position === 'top'
                      ? { top: margin }
                      : placement.position === 'bottom'
                      ? { bottom: margin }
                      : { top: '50%', transform: 'translateY(-50%)' }),
                  }
            }
          >
            <span className="w-full">
              {!!block.text?.trim() && (
                <span style={text}>{block.text.trim()}</span>
              )}
              {!!block.text?.trim() && !!block.subtext?.trim() && <br />}
              {!!block.subtext?.trim() && (
                <span style={subtext}>{block.subtext.trim()}</span>
              )}
            </span>
          </div>
        );
      })}
      {!!spec.footer?.trim() && (
        <div
          className="absolute inset-x-0 text-center pointer-events-none"
          style={{
            bottom: carouselFooterMargin(spec.shape) * scale,
            ...studioFontStyle('clean', 34, scale),
            color: spec.textColor || '#FFFFFF',
            // an outline in the outline looks, a shadow otherwise, as rendered
            ...(look === 'outline' || look === 'classic'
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

// Where a block of text sits and how big it is: one of the rows or a free
// place (across and down in %, or dragged on the slide), and the preset
// size or one picked freely
const BlockPlace: FC<{
  value: CarouselPlace & { position?: StudioPosition };
  // the size the block has without one of its own, where the slider starts
  size: number;
  // "Same" keeps the carousel's row, for the slide's own text
  same?: boolean;
  onChange: (patch: CarouselPlace & { position?: StudioPosition }) => void;
}> = ({ value, size, same, onChange }) => {
  const t = useT();
  const acrossId = useId();
  const downId = useId();
  const sizeId = useId();
  const free = typeof value.y === 'number';
  return (
    <div className="flex min-w-0 flex-wrap items-end gap-[12px]">
      <Segmented
        label={t('studio_position', 'Position')}
        value={free ? 'free' : value.position || ''}
        options={[
          ...(same ? [{ value: '', label: t('studio_carousel_same', 'Same') }] : []),
          { value: 'top', label: t('studio_top', 'Top') },
          { value: 'center', label: t('studio_center', 'Center') },
          { value: 'bottom', label: t('studio_bottom', 'Bottom') },
          { value: 'free', label: t('studio_carousel_free', 'Free') },
        ]}
        onChange={(picked) =>
          picked === 'free'
            ? onChange({ x: value.x ?? 50, y: value.y ?? 50 })
            : onChange({
                x: undefined,
                y: undefined,
                position: (picked || undefined) as StudioPosition | undefined,
              })
        }
      />
      {free && (
        <>
          <div className="flex flex-col gap-[6px]">
            <label htmlFor={acrossId} className="text-[14px]">
              {t('studio_carousel_across', 'Across')}
            </label>
            <input
              id={acrossId}
              type="range"
              min={0}
              max={100}
              step={1}
              value={value.x ?? 50}
              onChange={(e) => onChange({ x: Number(e.target.value) })}
              className="accent-btnPrimary"
            />
          </div>
          <div className="flex flex-col gap-[6px]">
            <label htmlFor={downId} className="text-[14px]">
              {t('studio_carousel_down', 'Down')}
            </label>
            <input
              id={downId}
              type="range"
              min={0}
              max={100}
              step={1}
              value={value.y ?? 50}
              onChange={(e) => onChange({ y: Number(e.target.value) })}
              className="accent-btnPrimary"
            />
          </div>
        </>
      )}
      <div className="flex flex-col gap-[6px]">
        <label htmlFor={sizeId} className="text-[14px]">
          {t('studio_carousel_exact_size', 'Exact size')}{' '}
          <span className="text-textItemBlur tabular-nums">
            {value.fontSize || size}
          </span>
        </label>
        <div className="flex items-center gap-[8px]">
          <input
            id={sizeId}
            type="range"
            min={CAROUSEL_MIN_FONT_SIZE}
            max={CAROUSEL_MAX_FONT_SIZE}
            step={1}
            value={value.fontSize || size}
            onChange={(e) => onChange({ fontSize: Number(e.target.value) })}
            className="accent-btnPrimary"
          />
          {!!value.fontSize && (
            <button
              type="button"
              onClick={() => onChange({ fontSize: undefined })}
              className="text-[12px] text-textItemBlur underline"
            >
              {t('studio_carousel_reset', 'Reset')}
            </button>
          )}
        </div>
      </div>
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
  const { data: stock } = useStudioStock();
  const importPhoto = useStudioStockImport();
  const referenceId = useId();
  const textId = useId();
  const footerId = useId();
  const subtextId = useId();
  const captionId = useId();
  const [spec, setSpec] = useState<CarouselSpec>(() => {
    const saved = project.spec as unknown as Partial<CarouselSpec>;
    // a new carousel starts in TikTok's own text, a saved one keeps the look
    // it was made with
    const fresh = !saved.slides?.length;
    return {
      shape: 'portrait',
      look: fresh ? 'classic' : 'outline',
      size: 'medium',
      style: fresh ? 'tiktok' : 'bold',
      position: 'center',
      // a new carousel keeps its text readable on any photo
      ...(fresh ? { readable: true } : {}),
      blueprint: 'tips',
      count: CAROUSEL_DEFAULT_COUNT,
      ...saved,
      slides: saved.slides?.length ? saved.slides : [newSlide(), newSlide()],
    };
  });
  const [name, setName] = useState(project.name);
  const [current, setCurrent] = useState(0);
  const [overviewOpen, setOverviewOpen] = useState(false);
  const overviewId = useId();
  const writeSectionId = useId();
  const slideSectionId = useId();
  const renderSectionId = useId();
  const overviewHeading = useRef<HTMLHeadingElement>(null);
  const overviewButton = useRef<HTMLButtonElement>(null);
  const slideEditorHeading = useRef<HTMLHeadingElement>(null);
  const slideStrip = useRef<HTMLUListElement>(null);
  const focusAfterOverview = useRef<HTMLElement | null>(null);
  const [writing, setWriting] = useState(false);
  const [importingBrief, setImportingBrief] = useState(false);
  const [filling, setFilling] = useState(false);
  // the stock photos of the slides come from one shoot
  const [oneShoot, setOneShoot] = useState(true);
  const saved = useRef(JSON.stringify(forSave(spec)));
  const saving = useRef<Promise<boolean> | null>(null);
  const pending = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const latest = useRef(spec);
  latest.current = spec;
  const workspaceRef = useRef(user?.orgId);
  workspaceRef.current = user?.orgId;
  const cameraRollId = 'studio-camera-roll-' + project.id;
  const { closeById } = modals;

  useEffect(() => {
    return () => {
      closeById(cameraRollId + '-picker');
      closeById(cameraRollId);
    };
  }, [cameraRollId, closeById]);

  const connected = !!ai?.connected || !!user?.aiAvailable;
  const stockProviders = stock?.providers || [];
  const slides = spec.slides;
  const slide = slides[Math.min(current, slides.length - 1)];
  const canMatchPhotos = slides.some(
    (item) => hasSlideText(item) || item.photoQuery?.trim()
  );

  useEffect(() => {
    if (overviewOpen) {
      overviewHeading.current?.focus();
    } else {
      focusAfterOverview.current?.focus();
      focusAfterOverview.current = null;
    }
  }, [overviewOpen]);

  useEffect(() => {
    const strip = slideStrip.current;
    const active = strip?.querySelector('[aria-current="true"]');
    if (!strip || !active) {
      return;
    }
    const viewport = strip.getBoundingClientRect();
    const target = active.getBoundingClientRect();
    // Scroll only the strip so a reorder never pulls focus off the editor.
    const offset =
      target.left < viewport.left
        ? target.left - viewport.left
        : Math.max(0, target.right - viewport.right);
    if (offset !== 0) {
      strip.scrollBy?.({ left: offset, behavior: 'instant' });
    }
  }, [current, slides.length]);

  const closeOverview = (index?: number) => {
    focusAfterOverview.current =
      index === undefined ? overviewButton.current : slideEditorHeading.current;
    if (index !== undefined) {
      setCurrent(index);
    }
    setOverviewOpen(false);
  };

  const save = useCallback(() => {
    clearTimeout(pending.current);
    const saveLatest = async () => {
      const spec = forSave(latest.current);
      const body = JSON.stringify(spec);
      if (body === saved.current) {
        return true;
      }
      const response = await fetch(`/studio/projects/${project.id}`, {
        method: 'PUT',
        body: JSON.stringify({ spec }),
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
    };
    // Save the current editor state after any earlier write settles.
    const write = saving.current?.then(saveLatest, saveLatest) ?? saveLatest();
    saving.current = write;
    const clearWrite = () => {
      if (saving.current === write) {
        saving.current = null;
      }
    };
    void write.then(clearWrite, clearWrite);
    return write;
  }, [project.id]);

  const change = useCallback(
    (
      patch:
        | Partial<CarouselSpec>
        | ((value: CarouselSpec) => Partial<CarouselSpec> | undefined)
    ) => {
      setSpec((value) => {
        const next = typeof patch === 'function' ? patch(value) : patch;
        return next ? { ...value, ...next } : value;
      });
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

  // the other blocks of text of the slide being edited
  const setBlocks = (blocks: CarouselTextBlock[]) =>
    setSlide(current, { blocks: blocks.length ? blocks : undefined });
  const setBlock = (index: number, patch: Partial<CarouselTextBlock>) =>
    setBlocks(
      (latest.current.slides[current]?.blocks || []).map((item, at) =>
        at === index ? { ...item, ...patch } : item
      )
    );
  // a block dragged on the slide: 0 is the slide's own text
  const placeBlock = (block: number, x: number, y: number) =>
    block ? setBlock(block - 1, { x, y }) : setSlide(current, { x, y });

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

  const openCameraRoll = () => {
    const workspaceId = user?.orgId;
    if (!workspaceId) return;
    const original = latest.current;
    const matchingSlides = original.slides.map((item) => {
      const text = [
        item.text,
        item.subtext,
        ...(item.blocks || []).map((block) => block.text),
      ]
        .filter(Boolean)
        .join('\n');
      const photoQuery = Array.from(item.photoQuery || '')
        .slice(0, CAROUSEL_PHOTO_QUERY_CHARS)
        .join('');
      return {
        text: Array.from(text).slice(0, 1000).join(''),
        ...(photoQuery ? { photoQuery } : {}),
      };
    });
    const isCurrent = () =>
      workspaceRef.current === workspaceId &&
      latest.current.slides === original.slides;
    modals.openModal({
      id: cameraRollId,
      title: t('studio_camera_roll_title', 'Match a camera roll'),
      size: '860px',
      closeOnEscape: true,
      children: (close) => (
        <StudioCameraRoll
          workspaceId={workspaceId}
          pickerId={cameraRollId + '-picker'}
          slides={matchingSlides}
          isCurrent={isCurrent}
          preview={(index, photo) => (
            <SlideFrame
              spec={original}
              slide={{
                ...original.slides[index],
                background: photo
                  ? { mediaId: photo.id, path: photo.path }
                  : { color: DEFAULT_COLOR },
              }}
              width={145}
              measureWidth
            />
          )}
          apply={(photos) => {
            if (!isCurrent()) return;
            change((value) => {
              if (value.slides !== original.slides) return;
              return {
                slides: value.slides.map((item, index) => {
                  const photo = photos[index];
                  return photo
                    ? {
                        ...item,
                        background: { mediaId: photo.id, path: photo.path },
                      }
                    : item;
                }),
              };
            });
            close();
          }}
        />
      ),
    });
  };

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

  const pickStock = useCallback(
    (index: number) => {
      modals.openModal({
        title: t('studio_stock_title', 'Stock photos'),
        askClose: false,
        closeOnEscape: true,
        size: '900px',
        children: (close) => (
          <StudioStockPicker
            providers={stockProviders}
            query={latest.current.slides[index]?.photoQuery}
            onPicked={(picked) => {
              setBackground(index, {
                mediaId: picked.id,
                path: picked.path,
                credit: picked.credit,
              });
              close();
            }}
          />
        ),
      });
    },
    [modals, change, stockProviders]
  );

  // One page of a stock search, or nothing after telling why it failed
  const searchStock = useCallback(
    async (provider: string, query: string, page = 1) => {
      const params = new URLSearchParams({
        provider,
        query,
        page: String(page),
        orientation: 'portrait',
      });
      const response = await fetch(`/studio/stock/search?${params}`);
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        toaster.show(
          messageOf(
            data,
            t('studio_stock_search_failed', 'The search did not work')
          ),
          'warning'
        );
        return null;
      }
      return (data.photos || []) as { id: string; author: string }[];
    },
    [fetch, toaster, t]
  );

  // A stock photo on every slide the AI gave a photo search and that has no
  // picture yet. As one shoot: a single search of the first slide's words,
  // its first photo then the others of the same photographer first, so the
  // slides look taken together (and one search is spent, not one a slide);
  // otherwise the first photo of each slide's own search not used elsewhere
  const fillPhotos = useCallback(async () => {
    const provider = stockProviders[0]?.identifier;
    if (!provider) {
      return;
    }
    setFilling(true);
    try {
      const used = new Set<string>();
      // Reordering keeps the slide object. Editing or replacing it creates a
      // new one, so a delayed result cannot overwrite those newer changes.
      const picked = new Map<CarouselSlide, StudioStockPicked>();
      const wanted = latest.current.slides.filter(canFillStockPhoto);
      let shoot: { id: string; author: string }[] | null = null;
      if (oneShoot && wanted.length) {
        const found = await searchStock(
          provider,
          wanted[0].photoQuery || ''
        );
        if (!found) {
          return;
        }
        const [vibe, ...rest] = found;
        shoot = vibe
          ? [
              vibe,
              ...rest.filter((p) => p.author === vibe.author),
              ...rest.filter((p) => p.author !== vibe.author),
            ]
          : [];
      }
      for (const item of wanted) {
        if (!latest.current.slides.includes(item)) {
          continue;
        }
        const found =
          shoot || (await searchStock(provider, item.photoQuery || ''));
        if (!found) {
          break;
        }
        if (!latest.current.slides.includes(item)) {
          continue;
        }
        const photo = found.find((p) => !used.has(p.id));
        if (!photo) {
          continue;
        }
        used.add(photo.id);
        const saved = await importPhoto(provider, photo.id);
        if (!saved) {
          break;
        }
        picked.set(item, saved);
      }
      if (picked.size) {
        change((value) => {
          if (!value.slides.some((item) => picked.has(item))) {
            return;
          }
          return {
            slides: value.slides.map((item) => {
              const photo = picked.get(item);
              return photo
                ? {
                    ...item,
                    background: {
                      mediaId: photo.id,
                      path: photo.path,
                      credit: photo.credit,
                    },
                  }
                : item;
            }),
          };
        });
      }
    } finally {
      setFilling(false);
    }
  }, [stockProviders, importPhoto, change, oneShoot, searchStock]);

  const writeSlides = useCallback(async () => {
    if (importingBrief) {
      return;
    }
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
  }, [spec.brief, project.id, save, change, importingBrief]);

  const blueprintLabels: Partial<Record<CarouselBlueprint, string>> = {
    tips: t('studio_carousel_blueprint_tips', 'Tips'),
    'problem-solution': t(
      'studio_carousel_blueprint_problem',
      'Problem and solution'
    ),
    myths: t('studio_carousel_blueprint_myths', 'Myth vs fact'),
    story: t('studio_carousel_blueprint_story', 'Story'),
    'how-to': t('studio_carousel_blueprint_how_to', 'How-to'),
    pov: t('studio_carousel_blueprint_pov', 'POV'),
    'dont-gatekeep': t(
      'studio_carousel_blueprint_dont_gatekeep',
      "Don't gatekeep"
    ),
    'i-tried': t(
      'studio_carousel_blueprint_i_tried',
      "I tried them so you don't have to"
    ),
    'stopped-doing': t(
      'studio_carousel_blueprint_stopped_doing',
      'Things I stopped doing'
    ),
    checklist: t('studio_carousel_blueprint_checklist', 'Save this checklist'),
    'before-after': t(
      'studio_carousel_blueprint_before_after',
      'Before and after'
    ),
    'how-i': t('studio_carousel_blueprint_how_i', 'How I did it'),
    'day-in-my-life': t(
      'studio_carousel_blueprint_day_in_my_life',
      'Day in my life'
    ),
    flags: t('studio_carousel_blueprint_flags', 'Red flags, green flags'),
    'unpopular-opinion': t(
      'studio_carousel_blueprint_unpopular_opinion',
      'Unpopular opinion'
    ),
    'rate-my': t('studio_carousel_blueprint_rate_my', 'Rate my'),
    'starter-pack': t(
      'studio_carousel_blueprint_starter_pack',
      'Starter pack'
    ),
    'cant-live-without': t(
      'studio_carousel_blueprint_cant_live_without',
      "Things I can't live without"
    ),
    'wish-i-knew': t(
      'studio_carousel_blueprint_wish_i_knew',
      'What I wish I knew'
    ),
    mistakes: t('studio_carousel_blueprint_mistakes', 'Mistakes to avoid'),
  };
  const selectedBlueprint = isCarouselBlueprint(spec.blueprint)
    ? spec.blueprint
    : 'tips';
  const blueprint = CAROUSEL_BLUEPRINTS[selectedBlueprint];
  const formatStorageScope =
    user?.id && user.orgId ? JSON.stringify([user.id, user.orgId]) : undefined;

  // the stock photos credits, offered for the caption once each
  const credits = [
    ...new Set(
      slides
        .map((item) => item.background.mediaId && item.background.credit)
        .filter((credit): credit is string => !!credit)
    ),
  ];
  const missingCredits = credits.filter(
    (credit) => !(spec.caption || '').includes(credit)
  );
  // slides the AI gave a photo search that still have no picture
  const photoSlides = slides.filter(canFillStockPhoto).length;

  const backgroundKind = slide.background.mediaId
    ? slide.background.credit
      ? 'stock'
      : 'picture'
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
      !hasSlideText(item) && !item.background.mediaId && !item.background.ai
  );

  // what is still needed before a render, in the words the panel shows
  const missing =
    slides.length < CAROUSEL_MIN_SLIDES
      ? t('studio_carousel_need_slides', 'Add at least {{n}} slides', {
          n: CAROUSEL_MIN_SLIDES,
        })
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
    <div className="grid min-w-0 flex-1 grid-cols-1 items-start gap-[20px] lg:grid-cols-[248px_minmax(0,1fr)] 2xl:grid-cols-[300px_minmax(0,1fr)_300px]">
      <header className="flex min-w-0 flex-wrap items-end gap-x-[12px] gap-y-[6px] border-b border-newTableBorder pb-[12px] lg:col-span-2 2xl:col-span-3">
        <label className="flex min-w-0 flex-1 flex-col">
          <span className="text-[12px] text-textItemBlur">
            {t('studio_project_title', 'Project title')}
          </span>
          <input
            value={name}
            maxLength={100}
            onChange={(e) => setName(e.target.value)}
            onBlur={rename}
            className="min-h-[44px] w-full rounded-[6px] bg-transparent text-[20px] font-[600] leading-[1.4] text-textColor outline-none focus-visible:ring-2 focus-visible:ring-btnPrimary"
          />
        </label>
        {!!template && (
          <span className="max-w-full rounded-full bg-newBgLineColor px-[10px] py-[4px] text-[13px] text-textItemBlur [overflow-wrap:anywhere]">
            {template.title}
          </span>
        )}
      </header>
      {overviewOpen && (
        <section
          id={overviewId}
          aria-labelledby={overviewId + '-heading'}
          className="flex min-w-0 flex-col gap-[10px] rounded-[10px] border border-newTableBorder p-[12px] lg:col-span-2 2xl:col-span-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-[8px]">
            <h2
              ref={overviewHeading}
              id={overviewId + '-heading'}
              tabIndex={-1}
              className="text-[16px] font-[600] outline-none"
            >
              {t('studio_carousel_overview_title', 'All slides')}
            </h2>
            <button
              type="button"
              onClick={() => closeOverview()}
              className="min-h-[44px] max-w-full rounded-[8px] bg-btnSimple px-[10px] py-[6px] text-[13px] text-btnText [overflow-wrap:anywhere]"
            >
              {t('studio_carousel_close_overview', 'Close overview')}
            </button>
          </div>
          <ul className="flex gap-[10px] overflow-x-auto overscroll-x-contain snap-x snap-proximity p-[4px] pb-[8px]">
            {slides.map((item, index) => (
              <li key={index} className="shrink-0 snap-start">
                <button
                  type="button"
                  aria-current={index === current}
                  aria-label={t(
                    'studio_carousel_edit_slide_n',
                    'Edit slide {{n}}',
                    { n: index + 1 }
                  )}
                  onClick={() => closeOverview(index)}
                  className={clsx(
                    'flex flex-col gap-[6px] p-[4px] rounded-[8px] border-[2px] text-start outline-none focus-visible:ring-2 focus-visible:ring-btnPrimary',
                    index === current
                      ? 'border-btnPrimary'
                      : 'border-transparent'
                  )}
                >
                  <span className="text-[13px] font-[600]">
                    {t('studio_carousel_slide_n', 'Slide {{n}}', { n: index + 1 })}
                  </span>
                  <SlideFrame spec={spec} slide={item} width={184} />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <aside
        aria-label={t('studio_carousel_preview_label', 'Slide preview')}
        className="flex min-w-0 flex-col gap-[10px]"
      >
        <div className="flex justify-center rounded-[10px] border border-newTableBorder bg-newBgColor p-[10px]">
          <div className="w-full max-w-[220px] sm:max-w-[260px] 2xl:max-w-[280px]">
            <SlideFrame
              spec={spec}
              slide={slide}
              width={280}
              onPlace={placeBlock}
            />
          </div>
        </div>
        <div className="text-[12px] text-textItemBlur">
          {t(
            'studio_carousel_drag_hint',
            'Drag a text to place it anywhere on the slide.'
          )}
        </div>
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-[8px] text-[14px]">
          <span className="font-[600]">
            {t('studio_carousel_slides', 'Slides')}
          </span>
          <div className="flex min-w-0 flex-wrap items-center gap-[8px]">
            <span className="text-[12px] text-textItemBlur tabular-nums">
              {slides.length}/{CAROUSEL_MAX_SLIDES}
            </span>
            <button
              ref={overviewButton}
              type="button"
              aria-expanded={overviewOpen}
              aria-controls={overviewOpen ? overviewId : undefined}
              onClick={() => {
                if (overviewOpen) {
                  closeOverview();
                } else {
                  setOverviewOpen(true);
                }
              }}
              className="min-h-[44px] max-w-full rounded-[8px] bg-btnSimple px-[10px] py-[6px] text-[13px] text-btnText [overflow-wrap:anywhere]"
            >
              {overviewOpen
                ? t('studio_carousel_hide_all_slides', 'Hide all slides')
                : t('studio_carousel_view_all_slides', 'View all slides')}
            </button>
          </div>
        </div>
        <div className="flex min-w-0 items-start gap-[6px]">
          <ul
            ref={slideStrip}
            aria-label={t('studio_carousel_slides', 'Slides')}
            className="flex min-w-0 flex-1 snap-x snap-proximity gap-[6px] overflow-x-auto overscroll-x-contain p-[3px] pb-[6px]"
          >
            {slides.map((item, index) => (
              <li key={index} className="shrink-0 snap-start">
                <button
                  type="button"
                  onClick={() => setCurrent(index)}
                  aria-current={index === current}
                  aria-label={t('studio_carousel_slide_n', 'Slide {{n}}', {
                    n: index + 1,
                  })}
                  className={clsx(
                    'flex flex-col items-center gap-[3px] rounded-[8px] border-[2px] p-[2px] outline-none focus-visible:ring-2 focus-visible:ring-btnPrimary',
                    index === current
                      ? 'border-btnPrimary bg-boxFocused text-textItemFocused'
                      : 'border-transparent text-textItemBlur hover:bg-boxHover'
                  )}
                >
                  <SlideFrame spec={spec} slide={item} width={56} />
                  <span
                    aria-hidden="true"
                    className="text-[12px] font-[600] tabular-nums"
                  >
                    {index + 1}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {slides.length < CAROUSEL_MAX_SLIDES && (
            <button
              type="button"
              onClick={addSlide}
              aria-label={t('studio_carousel_add_slide', 'Add a slide')}
              className="flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-[8px] border border-dashed border-newTableBorder text-textItemBlur hover:bg-boxHover focus-visible:ring-2 focus-visible:ring-btnPrimary"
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
        <nav
          aria-label={t('studio_carousel_sections', 'Carousel controls')}
          className="grid grid-cols-3 gap-[6px] 2xl:hidden"
        >
          <a
            href={'#' + writeSectionId}
            className={
              shortcutClass + ' bg-btnSimple text-btnText hover:bg-boxHover'
            }
          >
            {t('studio_carousel_write_link', 'Write slides')}
          </a>
          <a
            href={'#' + slideSectionId}
            className={shortcutClass + ' bg-boxFocused text-textItemFocused'}
          >
            {t('studio_carousel_edit_slide_link', 'Edit slide')}
          </a>
          <a
            href={'#' + renderSectionId}
            className={
              shortcutClass + ' bg-btnSimple text-btnText hover:bg-boxHover'
            }
          >
            {t('studio_carousel_render_link', 'Render')}
          </a>
        </nav>
      </aside>

      <div className="flex min-w-0 flex-col gap-[18px] [&_[role=radiogroup]]:max-w-full [&_select]:max-w-full mobile:[&_button]:min-h-[44px] mobile:[&_input]:text-[16px] mobile:[&_input[type=range]]:h-[44px] mobile:[&_select]:min-h-[44px] mobile:[&_select]:text-[16px] mobile:[&_textarea]:text-[16px]">
        <section
          id={writeSectionId}
          tabIndex={-1}
          className="flex min-w-0 scroll-mt-[16px] flex-col gap-[14px] rounded-[8px] focus-visible:ring-2 focus-visible:ring-btnPrimary"
        >
          <h2 className="text-[16px] font-[600]">
            {t('studio_carousel_step_write', '1. Write the slides')}
          </h2>
          {connected ? (
            <>
              <StudioCarouselBrief
                label={t('studio_ai_topic', 'Topic or product')}
                brief={spec.brief || ''}
                placeholder={t(
                  'studio_carousel_brief_placeholder',
                  'Five mistakes people make when they start running'
                )}
                onChange={(brief) => change({ brief })}
                onImportingChange={setImportingBrief}
                importDisabled={writing}
              />
              <div className="flex min-w-0 flex-wrap gap-[14px]">
                <StudioCarouselFormatPicker
                  key={formatStorageScope}
                  value={selectedBlueprint}
                  labels={blueprintLabels}
                  storageScope={formatStorageScope}
                  onSelect={(value) =>
                    change({
                      blueprint: value,
                      count: CAROUSEL_BLUEPRINTS[value].count,
                    })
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
              <div className="rounded-[8px] border border-newTableBorder p-[12px] flex flex-col gap-[6px] text-[13px]">
                <div>
                  <span className="text-textItemBlur">
                    {t('studio_carousel_blueprint_hook', 'Hook')}:{' '}
                  </span>
                  {blueprint.hook}
                </div>
                <div className="text-textItemBlur">
                  {blueprint.slides.join(' → ')}
                </div>
                <div>
                  <span className="text-textItemBlur">
                    {t('studio_carousel_blueprint_cta', 'Call to action')}:{' '}
                  </span>
                  {blueprint.cta}
                </div>
                <button
                  type="button"
                  onClick={() => change({ ...blueprint.look })}
                  className="h-[32px] px-[12px] rounded-[8px] bg-btnSimple text-btnText text-[13px] self-start"
                >
                  {t(
                    'studio_carousel_blueprint_apply_look',
                    'Use its look (9:16, TikTok text)'
                  )}
                </button>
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
                  disabled={writing || importingBrief}
                  onClick={writeSlides}
                  className="h-[40px] px-[14px] rounded-[8px] bg-btnPrimary text-white text-[14px] font-[600] disabled:opacity-50 self-start"
                >
                  {writing
                    ? t('studio_carousel_writing', 'Writing the slides…')
                    : t('studio_carousel_write', 'Write the slides with my AI')}
                </button>
                {slides.length > 0 && (
                  <ReportButton targetType="AI_OUTPUT" source="STUDIO" className="self-start" />
                )}
                <div className="text-[12px] text-textItemBlur">
                  {t(
                    'studio_carousel_write_hint',
                    'This replaces the text of every slide. Uses your OpenAI key; OpenAI bills you.'
                  )}
                </div>
              </div>
              <div className="flex min-w-0 flex-col items-start gap-[6px] rounded-[10px] border border-newTableBorder bg-newBgColorInner p-[12px]">
                <button
                  type="button"
                  disabled={!user?.orgId || !canMatchPhotos}
                  onClick={openCameraRoll}
                  className="min-h-[44px] rounded-[8px] bg-btnSimple px-[12px] py-[6px] text-[14px] font-[600] text-btnText focus-visible:ring-2 focus-visible:ring-btnPrimary disabled:opacity-50"
                >
                  {t('studio_camera_roll_open', 'Use this photo set')}
                </button>
                <p className="text-[12px] text-textItemBlur">
                  {t('studio_camera_roll_hint', 'Match photos from one shoot to the scenes in your slides.')}
                </p>
              </div>
              {!!stockProviders.length && photoSlides > 0 && (
                <div className="flex flex-col gap-[6px]">
                  <button
                    type="button"
                    disabled={filling}
                    onClick={fillPhotos}
                    className="h-[36px] px-[12px] rounded-[8px] bg-btnSimple text-btnText text-[13px] font-[600] disabled:opacity-50 self-start"
                  >
                    {filling
                      ? t('studio_stock_filling', 'Finding photos…')
                      : t(
                          'studio_stock_fill',
                          'Add a stock photo to {{n}} slides',
                          { n: photoSlides }
                        )}
                  </button>
                  <label className="flex items-center gap-[8px] text-[13px] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={oneShoot}
                      onChange={(e) => setOneShoot(e.target.checked)}
                    />
                    {t(
                      'studio_stock_one_shoot',
                      'Photos that look like one shoot'
                    )}
                  </label>
                  <div className="text-[12px] text-textItemBlur">
                    {t(
                      'studio_stock_fill_hint',
                      'Free photos from {{names}}, searched with what your AI suggested for each slide and saved to your media library with their credit.',
                      {
                        names: stockProviders.map((p) => p.name).join(', '),
                      }
                    )}
                  </div>
                </div>
              )}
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

        <section
          id={slideSectionId}
          tabIndex={-1}
          className="flex min-w-0 scroll-mt-[16px] flex-col gap-[14px] border-t border-newTableBorder pt-[16px] focus-visible:ring-2 focus-visible:ring-btnPrimary"
        >
          <div className="flex flex-wrap items-center justify-between gap-[10px]">
            <h2
              ref={slideEditorHeading}
              tabIndex={-1}
              className="text-[16px] font-[600] outline-none"
            >
              {t('studio_carousel_slide_title', 'Slide {{n}}', {
                n: current + 1,
              })}
            </h2>
            <div className="flex min-w-0 flex-wrap gap-[6px]">
              <button
                type="button"
                disabled={current === 0}
                onClick={() => moveSlide(current, -1)}
                className="min-h-[36px] max-w-full rounded-[8px] bg-btnSimple px-[10px] py-[6px] text-[13px] text-btnText disabled:opacity-50 [overflow-wrap:anywhere]"
              >
                {t('studio_carousel_move_earlier', 'Move earlier')}
              </button>
              <button
                type="button"
                disabled={current === slides.length - 1}
                onClick={() => moveSlide(current, 1)}
                className="min-h-[36px] max-w-full rounded-[8px] bg-btnSimple px-[10px] py-[6px] text-[13px] text-btnText disabled:opacity-50 [overflow-wrap:anywhere]"
              >
                {t('studio_carousel_move_later', 'Move later')}
              </button>
              <button
                type="button"
                disabled={slides.length <= CAROUSEL_MIN_SLIDES}
                onClick={() => removeSlide(current)}
                className="min-h-[36px] max-w-full rounded-[8px] bg-btnSimple px-[10px] py-[6px] text-[13px] text-btnText hover:text-red-400 disabled:opacity-50 [overflow-wrap:anywhere]"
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
          <Field
            label={t(
              'studio_carousel_subtext',
              'Small line under the text (optional)'
            )}
            htmlFor={subtextId}
          >
            <input
              id={subtextId}
              value={slide.subtext || ''}
              maxLength={CAROUSEL_SUBTEXT_CHARS}
              onChange={(e) => setSlide(current, { subtext: e.target.value })}
              className={`${inputClass} h-[42px]`}
            />
          </Field>
          {(slide.blocks || []).map((block, index) => (
            <div
              key={index}
              className="flex flex-col gap-[10px] rounded-[10px] border border-newTableBorder p-[12px]"
            >
              <div className="flex items-center justify-between">
                <span className="text-[14px]">
                  {t('studio_carousel_block_n', 'Text {{n}}', { n: index + 2 })}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setBlocks(
                      (slide.blocks || []).filter((_, at) => at !== index)
                    )
                  }
                  className="text-[12px] text-textItemBlur underline"
                >
                  {t('studio_carousel_block_remove', 'Remove this text')}
                </button>
              </div>
              <textarea
                aria-label={t('studio_carousel_block_n', 'Text {{n}}', {
                  n: index + 2,
                })}
                value={block.text}
                maxLength={CAROUSEL_BLOCK_CHARS}
                rows={2}
                onChange={(e) => setBlock(index, { text: e.target.value })}
                className={`${inputClass} py-[10px] resize-y`}
              />
              <div className="flex flex-wrap gap-[20px] items-end">
                <StyleSelect
                  label={t('studio_carousel_font', 'Font')}
                  value={block.style || spec.style || 'bold'}
                  onChange={(style) => setBlock(index, { style })}
                />
                <label className="flex items-center gap-[10px] text-[14px] h-[42px]">
                  <input
                    type="color"
                    aria-label={t(
                      'studio_carousel_block_colour',
                      'Colour of this text'
                    )}
                    value={
                      block.textColor ||
                      spec.textColor ||
                      carouselLookStyle(spec.look, 80, spec.boxColor).textColor
                    }
                    onChange={(e) =>
                      setBlock(index, {
                        textColor: e.target.value.toUpperCase(),
                      })
                    }
                    className="w-[36px] h-[28px] rounded-[6px] bg-transparent"
                  />
                  {t('studio_text_color', 'Text colour')}
                </label>
              </div>
              <BlockPlace
                value={block}
                size={carouselFontSize(
                  block.style || spec.style,
                  block.size || spec.size,
                  undefined
                )}
                onChange={(patch) => setBlock(index, patch)}
              />
            </div>
          ))}
          {(slide.blocks || []).length < CAROUSEL_MAX_TEXT_BLOCKS - 1 && (
            <button
              type="button"
              onClick={() =>
                setBlocks([
                  ...(slide.blocks || []),
                  // a new text lands under the middle, free to be dragged
                  { text: '', x: 50, y: (slide.blocks || []).length ? 85 : 72 },
                ])
              }
              className="h-[36px] px-[12px] rounded-[8px] bg-btnSimple text-btnText text-[13px] font-[600] self-start"
            >
              {t('studio_carousel_block_add', 'Add another text')}
            </button>
          )}
          <Segmented
            label={t('studio_carousel_background', 'Background')}
            value={backgroundKind}
            options={[
              { value: 'color', label: t('studio_background_color', 'Colour') },
              {
                value: 'picture',
                label: t('studio_carousel_picture', 'Picture'),
              },
              ...(stockProviders.length
                ? [
                    {
                      value: 'stock',
                      label: t('studio_carousel_stock', 'Stock photo'),
                    },
                  ]
                : []),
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
                : value === 'stock'
                ? pickStock(current)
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
          {backgroundKind === 'stock' && (
            <div className="flex flex-wrap items-center gap-[10px]">
              <button
                type="button"
                onClick={() => pickStock(current)}
                className="h-[36px] px-[12px] rounded-[8px] bg-btnSimple text-btnText text-[13px]"
              >
                {t('studio_carousel_change_photo', 'Change the photo')}
              </button>
              <span className="text-[12px] text-textItemBlur">
                {slide.background.credit}
              </span>
            </div>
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
          <details className="group">
            <summary className="text-[13px] text-textItemBlur cursor-pointer select-none">
              {t(
                'studio_carousel_slide_look',
                'Change the look of this slide only'
              )}
            </summary>
            <div className="pt-[10px] flex flex-wrap gap-[20px] items-end">
              <Segmented
                label={t('studio_carousel_size', 'Text size')}
                value={slide.size || ''}
                options={[
                  { value: '', label: t('studio_carousel_same', 'Same') },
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
                  setSlide(current, {
                    size: (value || undefined) as CarouselTextSize | undefined,
                  })
                }
              />
              <BlockPlace
                value={slide}
                same
                size={carouselFontSize(spec.style, slide.size || spec.size, undefined)}
                onChange={(patch) => setSlide(current, patch)}
              />
              <label className="flex items-center gap-[10px] text-[14px] h-[42px]">
                <input
                  type="checkbox"
                  checked={!!slide.textColor}
                  onChange={(e) =>
                    setSlide(current, {
                      textColor: e.target.checked
                        ? spec.textColor ||
                          carouselLookStyle(spec.look, 80, spec.boxColor).textColor
                        : undefined,
                    })
                  }
                />
                {t('studio_carousel_own_colour', 'Own text colour')}
              </label>
              {!!slide.textColor && (
                <input
                  type="color"
                  aria-label={t(
                    'studio_carousel_slide_colour',
                    'Text colour of this slide'
                  )}
                  value={slide.textColor}
                  onChange={(e) =>
                    setSlide(current, {
                      textColor: e.target.value.toUpperCase(),
                    })
                  }
                  className="w-[36px] h-[28px] rounded-[6px] bg-transparent self-center"
                />
              )}
            </div>
          </details>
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
                  value: 'classic',
                  label: t('studio_carousel_look_classic', 'TikTok stroke'),
                },
                {
                  value: 'background',
                  label: t(
                    'studio_carousel_look_background',
                    'TikTok background'
                  ),
                },
                {
                  value: 'outline',
                  label: t('studio_carousel_look_outline', 'Outline'),
                },
                {
                  value: 'shadow',
                  label: t('studio_carousel_look_shadow', 'Shadow'),
                },
                { value: 'box', label: t('studio_carousel_look_box', 'Box') },
                {
                  value: 'plain',
                  label: t('studio_carousel_look_plain', 'Plain'),
                },
              ]}
              onChange={(value) => change({ look: value as CarouselLook })}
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
                value={
                  spec.textColor ||
                  carouselLookStyle(spec.look, 80, spec.boxColor).textColor
                }
                onChange={(e) =>
                  change({ textColor: e.target.value.toUpperCase() })
                }
                className="w-[36px] h-[28px] rounded-[6px] bg-transparent"
              />
              {t('studio_text_colour', 'Text colour')}
            </label>
            {(spec.look === 'box' || spec.look === 'background') && (
              <label className="flex items-center gap-[10px] text-[14px] h-[42px]">
                <input
                  type="color"
                  value={
                    spec.boxColor || carouselLookStyle(spec.look, 80).boxColor
                  }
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
            <label className="flex items-center gap-[10px] text-[14px] h-[42px]">
              <input
                type="checkbox"
                checked={!!spec.readable}
                onChange={(e) => change({ readable: e.target.checked })}
              />
              {t('studio_carousel_readable', 'Keep the text readable')}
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
          {!!missingCredits.length && (
            <button
              type="button"
              onClick={() =>
                change({
                  caption: [spec.caption?.trim(), missingCredits.join(' · ')]
                    .filter(Boolean)
                    .join('\n\n')
                    .slice(0, CAROUSEL_CAPTION_CHARS),
                })
              }
              className="h-[32px] px-[12px] rounded-[8px] bg-btnSimple text-btnText text-[13px] self-start"
            >
              {t(
                'studio_stock_add_credits',
                'Add the photo credits to the caption'
              )}
            </button>
          )}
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

      <section
        id={renderSectionId}
        aria-label={t('studio_carousel_render_link', 'Render')}
        tabIndex={-1}
        className="flex min-w-0 scroll-mt-[16px] flex-col gap-[12px] rounded-[8px] focus-visible:ring-2 focus-visible:ring-btnPrimary lg:col-start-2 2xl:col-start-3"
      >
        <StudioRenderPanel
          projectId={project.id}
          latest={project.renders?.[0]}
          missing={missing}
          tooLong={false}
          save={save}
          onRendered={onChanged}
          content={spec.caption}
          output={template?.output}
          reportAiOutput
        />
      </section>
    </div>
  );
};
