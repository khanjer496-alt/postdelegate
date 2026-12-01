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
  ffNumber,
} from '@gitroom/nestjs-libraries/studio/studio.interface';
import type {
  StudioAiAssetRequest,
  StudioAiSlides,
  StudioAiSlidesRequest,
} from '@gitroom/nestjs-libraries/studio/ai/studio.ai.interface';
import {
  CAROUSEL_BLOCK_CHARS,
  CAROUSEL_BLUEPRINTS,
  CAROUSEL_CAPTION_CHARS,
  CAROUSEL_DIM,
  CAROUSEL_MAX_TEXT_BLOCKS,
  CAROUSEL_COLOR,
  CAROUSEL_DEFAULT_COUNT,
  CAROUSEL_MAX_AI_PICTURES,
  CAROUSEL_PHOTO_QUERY_CHARS,
  CAROUSEL_SUBTEXT_CHARS,
  carouselBlueprintPlan,
  isCarouselBlueprint,
  carouselBlockCentre,
  carouselFontSize,
  carouselFooterMargin,
  carouselLookStyle,
  carouselPlacement,
  carouselReadable,
  carouselSubtextSize,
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
    'Two to ten text slides saved as pictures (JPEG), not a video: an Instagram, Facebook or LinkedIn carousel, or a TikTok photo post. Write the text of each slide yourself; the first one is the hook, the last one the call to action. Each slide has a background colour or a picture of the media library (background.mediaId). An AI picture (background.ai: true), 4 at most, needs the workspace\'s own OpenAI key. Shape "portrait" is 1080x1350 (4:5), "story" 1080x1920 (9:16). When the render is completed, its "images" are the pictures in order, to attach to one post. For a TikTok photo post use shape "story", style "tiktok" and look "classic" (white text, black stroke) or "background" (a box behind each line). "guide.blueprints" are proven slideshow shapes: pick one, set "blueprint" to its key and write the slides following its hook formula, slide plan and call to action. A slide can change textColor, position and size for itself, and add a smaller "subtext" line under its text. To place text freely set x and y (0 to 100, % of the slide, the centre of the text; y set means free) and fontSize (24 to 200 px on a 1080 wide slide) instead of the presets. "blocks" adds up to 2 more texts to a slide (a label, a step, a note), each with its own text, style (font), textColor, size or fontSize, and position or x/y. Fonts (style): tiktok, bold, impact, clean, classic, condensed, handwriting, serif. Set readable: true to keep the text readable on bright photos (the photo is darkened just enough and the text turns white where needed).',
  agentDefaults: { shape: 'portrait' },
  agentGuide: { blueprints: CAROUSEL_BLUEPRINTS },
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
    const blueprint = spec.blueprint || 'tips';
    return {
      brief,
      blueprint,
      plan: carouselBlueprintPlan(blueprint),
      photos: isCarouselBlueprint(blueprint) ? CAROUSEL_BLUEPRINTS[blueprint].photos : '',
      slides: spec.count || CAROUSEL_DEFAULT_COUNT,
      ...(reference ? { reference } : {}),
    };
  }

  // What the AI wrote as the slides, the backgrounds of the slides already
  // there kept in place, cut to what the project takes
  applyAiSlides(spec: CarouselDto, slides: StudioAiSlides): CarouselDto {
    // the photo search of every slide, in the order the AI wrote them
    const body = slides.body || [];
    const photo = (index: number) =>
      clip(slides.photos?.[index], CAROUSEL_PHOTO_QUERY_CHARS);
    // the hook and the call to action stay, the middle is cut to fit
    const written = [
      { text: clip(slides.hook, CAROUSEL_TEXT_CHARS), photoQuery: photo(0) },
      ...body
        .map((text, index) => ({
          text: clip(text, CAROUSEL_TEXT_CHARS),
          photoQuery: photo(index + 1),
        }))
        .filter((slide) => slide.text)
        .slice(0, CAROUSEL_MAX_SLIDES - 2),
      {
        text: clip(slides.cta, CAROUSEL_TEXT_CHARS),
        photoQuery: photo(body.length + 1),
      },
    ].filter((slide) => slide.text);
    const last = spec.slides?.[spec.slides.length - 1]?.background;
    return {
      ...spec,
      // what the customer changed on a slide stays with it
      slides: written.map(({ text, photoQuery }, index) => ({
        ...spec.slides?.[index],
        text,
        ...(photoQuery ? { photoQuery } : {}),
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

  // The blocks of text of a slide, the slide's own text (and its small
  // line) first: its words, style, size, place and colour, what the block
  // sets winning over the carousel
  slideBlocks(spec: CarouselDto, slide: CarouselSlideDto) {
    const look = spec.look || 'outline';
    const fallback = slide.position || spec.position || 'center';
    const own = {
      text: slide.text,
      subtext: slide.subtext,
      style: spec.style || 'bold',
      size: carouselFontSize(
        spec.style || 'bold',
        slide.size || spec.size,
        slide.fontSize
      ),
      placement: carouselPlacement(slide, fallback),
      textColor: slide.textColor,
    };
    const more = (slide.blocks || [])
      .slice(0, CAROUSEL_MAX_TEXT_BLOCKS - 1)
      .map((block) => {
        const style = block.style || spec.style || 'bold';
        return {
          text: block.text,
          subtext: undefined as string | undefined,
          style,
          size: carouselFontSize(
            style,
            block.size || spec.size,
            block.fontSize
          ),
          placement: carouselPlacement(block, fallback),
          textColor: block.textColor,
        };
      });
    return [own, ...more].map((block) => ({
      ...block,
      textColor:
        block.textColor ||
        spec.textColor ||
        carouselLookStyle(look, block.size, spec.boxColor).textColor,
    }));
  }

  // the text of one slide, its small line, its other blocks and the footer,
  // on the slide's own canvas; "colors" are what auto-readability picked
  // for each block
  slideAss(spec: CarouselDto, slide: CarouselSlideDto, colors?: string[]) {
    const canvas = CAROUSEL_SIZES[spec.shape || 'portrait'];
    const look = spec.look || 'outline';
    const lines = (value: string | undefined, length: number) =>
      clip(value, length)
        .split('\n')
        .map((line) => escapeAssText(line.trim()))
        .join('\\N');
    const footer = clip(spec.footer, 60).replace(/\n/g, ' ');
    const blocks = this.slideBlocks(spec, slide);

    const textStyle = (
      name: string,
      block: (typeof blocks)[number],
      fontSize: number,
      color: string
    ): AssStyle => {
      const drawn = carouselLookStyle(look, fontSize, spec.boxColor);
      const position = block.placement.free
        ? 'center'
        : block.placement.position;
      return {
        name,
        font: block.style,
        size: fontSize,
        color,
        position,
        margin: carouselTextMargin(spec.shape, position),
        ...(drawn.box
          ? {
              box: true,
              outline: drawn.outline,
              outlineColor: spec.boxColor || drawn.boxColor,
            }
          : drawn.shadow
          ? { outline: 0, shadow: drawn.shadow, shadowAlpha: 80 }
          : { outline: drawn.outline }),
      };
    };

    const styles: AssStyle[] = [];
    const events: string[] = [];
    blocks.forEach((block, index) => {
      // the first block keeps the names of a slide of one text
      const name = index ? `Block${index + 1}` : 'Slide';
      const color = colors?.[index] || block.textColor;
      const text = lines(
        block.text,
        index ? CAROUSEL_BLOCK_CHARS : CAROUSEL_TEXT_CHARS
      );
      const subtext = lines(block.subtext, CAROUSEL_SUBTEXT_CHARS);
      // the style of the slide's own text is always there, as it always was
      if (!index || text || subtext) {
        styles.push(textStyle(name, block, block.size, color));
      }
      if (!text && !subtext) {
        return;
      }
      if (subtext) {
        styles.push(
          textStyle('Subtext', block, carouselSubtextSize(block.size), color)
        );
      }
      // a free block is centred on its point; the override is ours, user
      // text never opens a block
      const place = block.placement.free
        ? `{\\an5\\pos(${Math.round(
            (block.placement.x / 100) * canvas.width
          )},${Math.round((block.placement.y / 100) * canvas.height)})}`
        : '';
      // the small line goes under the text in the same event, so both move
      // as one block; {\r...} switches to its style
      const body = [text, subtext ? `{\\rSubtext}${subtext}` : '']
        .filter(Boolean)
        .join('\\N');
      events.push(assDialogue(0, 10, name, `${place}${body}`));
    });

    styles.push({
      name: 'Footer',
      font: 'clean',
      size: 34,
      color: spec.textColor || '#FFFFFF',
      position: 'bottom',
      margin: carouselFooterMargin(spec.shape),
      outline: look === 'outline' || look === 'classic' ? 3 : 0,
      shadow: look === 'outline' || look === 'classic' ? 0 : 3,
    });

    return [
      assHeader(styles, canvas),
      ...events,
      ...(footer ? [assDialogue(0, 10, 'Footer', escapeAssText(footer))] : []),
      '',
    ].join('\n');
  }

  // How dark the picture of a slide gets and the colour of each block, with
  // auto-readability on: from the brightness of the picture where each
  // block sits, or from the colour of a slide without a picture
  readability(
    spec: CarouselDto,
    slide: CarouselSlideDto,
    bands: number[] | undefined,
    picture: boolean
  ) {
    const dim = picture && spec.dim !== false ? CAROUSEL_DIM : 0;
    const blocks = this.slideBlocks(spec, slide);
    const colors = blocks.map((block) => block.textColor);
    if (!spec.readable) {
      return { dim, colors };
    }
    return carouselReadable({
      look: spec.look,
      ...(picture
        ? { bands }
        : { color: slide.background.color || CAROUSEL_COLOR }),
      blocks: blocks.map((block) => ({
        at: carouselBlockCentre(block.placement, spec.shape, block.size),
        textColor: block.textColor,
      })),
      dim,
    });
  }

  plan(spec: CarouselDto, context: StudioPlanContext): StudioPlan {
    const { width, height } = CAROUSEL_SIZES[spec.shape || 'portrait'];
    const darken = (amount: number) =>
      amount > 0
        ? `,drawbox=x=0:y=0:w=iw:h=ih:color=black@${ffNumber(amount)}:t=fill`
        : '';

    // the pictures of the media library and those the AI made, in the order
    // of mediaIds() and aiAssets()
    let picture = 0;
    let made = 0;
    const inputs: string[][] = [];
    const filters: string[] = [];
    const files: StudioPlan['files'] = [];
    spec.slides.forEach((slide, index) => {
      const source = slide.background.mediaId
        ? context.inputs[picture++]
        : this.aiSlide(slide)
        ? context.ai?.[made++]
        : undefined;
      const file = source?.file;
      const readable = this.readability(spec, slide, source?.bands, !!file);
      const ass = `slide-${index + 1}.ass`;
      files.push({
        name: ass,
        content: this.slideAss(spec, slide, readable.colors),
      });

      if (file) {
        inputs.push(this.imageInput(file));
        filters.push(
          `[${index}:v]${this.coverTo(
            slide.background.focus,
            width,
            height
          )}${darken(readable.dim)},${this.subtitles(ass, context)},format=yuvj420p[c${index}]`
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
