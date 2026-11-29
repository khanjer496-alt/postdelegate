import {
  StudioPlan,
  StudioPlanContext,
  StudioPlanInput,
  StudioTemplate,
  StudioTemplateAbstract,
  AssStyle,
  assDialogue,
  assHeader,
  escapeAssText,
} from '@gitroom/nestjs-libraries/studio/studio.interface';
import type {
  StudioAiAssetRequest,
  StudioAiSlides,
  StudioAiSlidesRequest,
} from '@gitroom/nestjs-libraries/studio/ai/studio.ai.interface';
import {
  CAROUSEL_BOX_PADDING,
  CAROUSEL_CAPTION_CHARS,
  CAROUSEL_COLOR,
  CAROUSEL_DEFAULT_COUNT,
  CAROUSEL_MAX_AI_PICTURES,
  CAROUSEL_TEXT_SIZES,
  carouselFooterMargin,
  carouselTextMargin,
  CAROUSEL_MAX_SLIDES,
  CAROUSEL_MIN_SLIDES,
  CAROUSEL_SIZES,
  CAROUSEL_TEXT_CHARS,
  CarouselDto,
  CarouselSlideDto,
} from '@gitroom/nestjs-libraries/dtos/studio/carousel.dto';

// A validated "#RRGGBB" as ffmpeg's colour syntax; anything else is the
// default, so nothing but six hex digits ever reaches the filter graph
const ffColor = (hex?: string) =>
  `0x${(hex && /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : CAROUSEL_COLOR)
    .slice(1)
    .toUpperCase()}`;

const clip = (text: string | undefined, length: number) =>
  String(text || '')
    .replace(/[^\S\n]+/g, ' ')
    .trim()
    .slice(0, length);

// per slide: a colour, or COVER of a picture (the media library's or one the
// AI made) → its text → one JPEG. One ffmpeg run writes every slide
@StudioTemplate({
  identifier: 'carousel',
  title: 'Carousel',
  description:
    'Two to ten text slides over colours or pictures, saved as pictures to post together. Your AI can write the slides and make the pictures on your own OpenAI key.',
  agentDescription:
    'Two to ten text slides saved as pictures (JPEG), not a video: an Instagram, Facebook or LinkedIn carousel, or a TikTok photo post. Write the text of each slide yourself; the first one is the hook, the last one the call to action. Each slide has a background colour or a picture of the media library (background.mediaId). An AI picture (background.ai: true), 4 at most, needs the workspace\'s own OpenAI key. Shape "portrait" is 1080x1350 (4:5), "story" 1080x1920 (9:16). When the render is completed, its "images" are the pictures in order, to attach to one post.',
  agentDefaults: { shape: 'portrait' },
  dto: CarouselDto,
  captions: false,
  ai: true,
  output: 'images',
})
export class CarouselTemplate extends StudioTemplateAbstract<CarouselDto> {
  mediaIds(spec: CarouselDto) {
    return spec.slides
      .map((slide) => slide.background.mediaId)
      .filter((id): id is string => !!id);
  }

  allowsImage() {
    return true;
  }

  allowsVideo() {
    return false;
  }

  check(spec: CarouselDto) {
    if (spec.slides.length < CAROUSEL_MIN_SLIDES) {
      return `Add at least ${CAROUSEL_MIN_SLIDES} slides`;
    }
    return spec.slides.filter((slide) => this.aiSlide(slide)).length >
      CAROUSEL_MAX_AI_PICTURES
      ? `A carousel has ${CAROUSEL_MAX_AI_PICTURES} AI pictures at most, pick a colour or a picture for the others`
      : undefined;
  }

  checkInputs(spec: CarouselDto, inputs: StudioPlanInput[]) {
    return inputs.some((input) => !input.image)
      ? 'A carousel is made of pictures, swap the video for a picture.'
      : undefined;
  }

  // pictures have no length
  duration() {
    return 0;
  }

  // a picture of the slide is made by the AI only when none was picked
  private aiSlide(slide: CarouselSlideDto) {
    return !slide.background.mediaId && !!slide.background.ai;
  }

  aiSlides(spec: CarouselDto): StudioAiSlidesRequest | null {
    const brief = clip(spec.brief, 500);
    if (brief.length < 3) {
      return null;
    }

    const reference = clip(spec.reference, 2000);
    return {
      brief,
      blueprint: spec.blueprint || 'tips',
      slides: spec.count || CAROUSEL_DEFAULT_COUNT,
      ...(reference ? { reference } : {}),
    };
  }

  // What the AI wrote as the slides, the backgrounds of the slides already
  // there kept in place, cut to what the project takes
  applyAiSlides(spec: CarouselDto, slides: StudioAiSlides): CarouselDto {
    // the hook and the call to action stay, the middle is cut to fit
    const body = (slides.body || [])
      .map((text) => clip(text, CAROUSEL_TEXT_CHARS))
      .filter(Boolean)
      .slice(0, CAROUSEL_MAX_SLIDES - 2);
    const texts = [
      clip(slides.hook, CAROUSEL_TEXT_CHARS),
      ...body,
      clip(slides.cta, CAROUSEL_TEXT_CHARS),
    ].filter(Boolean);
    const last = spec.slides?.[spec.slides.length - 1]?.background;
    return {
      ...spec,
      slides: texts.map((text, index) => ({
        text,
        background: spec.slides?.[index]?.background ||
          last || { color: CAROUSEL_COLOR },
      })),
      caption: String(slides.caption || '')
        .trim()
        .slice(0, CAROUSEL_CAPTION_CHARS),
    };
  }

  aiAssets(spec: CarouselDto): StudioAiAssetRequest[] {
    const brief = clip(spec.brief, 300);
    return spec.slides
      .filter((slide) => this.aiSlide(slide))
      .map((slide) => ({
        kind: 'image' as const,
        // the slide's number keeps two slides of the same text apart, so
        // each gets its own picture and is paid for once
        prompt: `A photo used as the background of slide ${
          spec.slides.indexOf(slide) + 1
        } of a social media carousel${
          brief ? ` about "${brief}"` : ''
        }. The slide says: ${clip(
          slide.text,
          CAROUSEL_TEXT_CHARS
        )}. Simple composition with calm space for text on top, natural light. No text, no letters, no captions, no logos, no watermarks.`,
      }));
  }

  // the text of one slide, and the footer, on the slide's own canvas
  slideAss(spec: CarouselDto, slide: CarouselSlideDto) {
    const canvas = CAROUSEL_SIZES[spec.shape || 'portrait'];
    const style = spec.style || 'bold';
    const look = spec.look || 'outline';
    const size =
      CAROUSEL_TEXT_SIZES[spec.size || 'medium'] +
      (style === 'impact' ? 12 : 0);
    const position = spec.position || 'center';
    const text = clip(slide.text, CAROUSEL_TEXT_CHARS)
      .split('\n')
      .map((line) => escapeAssText(line.trim()))
      .join('\\N');
    const footer = clip(spec.footer, 60).replace(/\n/g, ' ');

    const styles: AssStyle[] = [
      {
        name: 'Slide',
        font: style,
        size,
        color: spec.textColor || '#FFFFFF',
        position,
        margin: carouselTextMargin(spec.shape, position),
        ...(look === 'box'
          ? {
              box: true,
              outline: CAROUSEL_BOX_PADDING,
              outlineColor: spec.boxColor || '#000000',
            }
          : look === 'shadow'
          ? { outline: 0, shadow: 5, shadowAlpha: 80 }
          : { outline: 5 }),
      },
      {
        name: 'Footer',
        font: 'clean',
        size: 34,
        color: spec.textColor || '#FFFFFF',
        position: 'bottom',
        margin: carouselFooterMargin(spec.shape),
        outline: look === 'outline' ? 3 : 0,
        shadow: look === 'outline' ? 0 : 3,
      },
    ];

    return [
      assHeader(styles, canvas),
      ...(text ? [assDialogue(0, 10, 'Slide', text)] : []),
      ...(footer ? [assDialogue(0, 10, 'Footer', escapeAssText(footer))] : []),
      '',
    ].join('\n');
  }

  plan(spec: CarouselDto, context: StudioPlanContext): StudioPlan {
    const { width, height } = CAROUSEL_SIZES[spec.shape || 'portrait'];
    const dim =
      spec.dim === false
        ? ''
        : ',drawbox=x=0:y=0:w=iw:h=ih:color=black@0.35:t=fill';

    // the pictures of the media library and those the AI made, in the order
    // of mediaIds() and aiAssets()
    let picture = 0;
    let made = 0;
    const inputs: string[][] = [];
    const filters: string[] = [];
    const files: StudioPlan['files'] = [];
    spec.slides.forEach((slide, index) => {
      const file = slide.background.mediaId
        ? context.inputs[picture++]?.file
        : this.aiSlide(slide)
        ? context.ai?.[made++]?.file
        : undefined;
      const ass = `slide-${index + 1}.ass`;
      files.push({ name: ass, content: this.slideAss(spec, slide) });

      if (file) {
        inputs.push(this.imageInput(file));
        filters.push(
          `[${index}:v]${this.coverTo(
            slide.background.focus,
            width,
            height
          )}${dim},${this.subtitles(ass, context)},format=yuvj420p[c${index}]`
        );
        return;
      }

      inputs.push([
        '-f',
        'lavfi',
        '-i',
        `color=c=${ffColor(
          slide.background.color
        )}:s=${width}x${height}:r=1:d=1`,
      ]);
      filters.push(
        `[${index}:v]setsar=1,${this.subtitles(
          ass,
          context
        )},format=yuvj420p[c${index}]`
      );
    });

    return {
      inputs,
      filterComplex: filters.join(';'),
      maps: [],
      files,
      duration: 0,
      images: spec.slides.map((_, index) => `[c${index}]`),
    };
  }
}
