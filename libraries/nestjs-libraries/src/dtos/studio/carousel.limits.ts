// The limits of "Carousel", apart from its DTO so the editor reads them
// without the server-only validation it imports
import type {
  StudioPosition,
  StudioTextStyle,
} from '@gitroom/nestjs-libraries/dtos/studio/studio.clip.dto';

// The picture of every slide: 9:16 for TikTok photo posts, Stories and
// Reels covers, 4:5 for Instagram, Facebook and LinkedIn feeds
export const carouselShapes = ['story', 'portrait'] as const;
export type CarouselShape = (typeof carouselShapes)[number];
export const CAROUSEL_SIZES: Record<
  CarouselShape,
  { width: number; height: number }
> = {
  story: { width: 1080, height: 1920 },
  portrait: { width: 1080, height: 1350 },
};

// How the text stands out from the picture behind it. "classic" is
// TikTok's white text with a thick black stroke, "background" its solid
// box behind each line, "plain" the text alone
export const carouselLooks = [
  'outline',
  'shadow',
  'box',
  'classic',
  'background',
  'plain',
] as const;
export type CarouselLook = (typeof carouselLooks)[number];

export const carouselTextSizes = ['small', 'medium', 'large'] as const;
export type CarouselTextSize = (typeof carouselTextSizes)[number];

// The shape of the story the slides are written in
export * from '@gitroom/nestjs-libraries/dtos/studio/carousel.blueprints';

export const CAROUSEL_MIN_SLIDES = 2;
export const CAROUSEL_MAX_SLIDES = 10;
export const CAROUSEL_TEXT_CHARS = 220;
export const CAROUSEL_SUBTEXT_CHARS = 120;
// the text of a slide is its first block; a label, a step or a note can be
// added as up to two more blocks, each with its own place, size and colour
export const CAROUSEL_MAX_TEXT_BLOCKS = 3;
export const CAROUSEL_BLOCK_CHARS = 160;
// a size picked freely, in pixels of a 1080 wide slide
export const CAROUSEL_MIN_FONT_SIZE = 24;
export const CAROUSEL_MAX_FONT_SIZE = 200;
export const CAROUSEL_PHOTO_QUERY_CHARS = 100;
export const CAROUSEL_CREDIT_CHARS = 200;
export const CAROUSEL_FOOTER_CHARS = 60;
export const CAROUSEL_BRIEF_CHARS = 500;
export const CAROUSEL_REFERENCE_CHARS = 2000;
export const CAROUSEL_CAPTION_CHARS = 2200;

// what the AI makes at most per carousel, all on the customer's own key
export const CAROUSEL_MAX_AI_PICTURES = 4;
// the slides the AI writes when none was picked
export const CAROUSEL_DEFAULT_COUNT = 6;
export const CAROUSEL_COLOR = '#111111';

// How the render lays out the text, read by the editor's preview too: the
// size on a 1080 wide slide, and the distance from the top or the bottom.
// The UI of a vertical feed covers the top and the bottom of a 9:16
// picture, a 4:5 one keeps a small margin
export const CAROUSEL_TEXT_SIZES: Record<CarouselTextSize, number> = {
  small: 56,
  medium: 72,
  large: 92,
};
// TikTok Sans at the sizes of TikTok's own editor on a 1080 wide frame: a
// line holds about 20 characters at medium, big enough to read on a phone
export const CAROUSEL_TIKTOK_TEXT_SIZES: Record<CarouselTextSize, number> = {
  small: 64,
  medium: 80,
  large: 104,
};
export const carouselTextSize = (
  style: StudioTextStyle | undefined,
  size: CarouselTextSize | undefined
) =>
  style === 'tiktok'
    ? CAROUSEL_TIKTOK_TEXT_SIZES[size || 'medium']
    : CAROUSEL_TEXT_SIZES[size || 'medium'] + (style === 'impact' ? 12 : 0);
// the size of a block: the one picked freely, else the preset of its style
export const carouselFontSize = (
  style: StudioTextStyle | undefined,
  size: CarouselTextSize | undefined,
  fontSize: number | undefined
) =>
  fontSize
    ? Math.min(
        CAROUSEL_MAX_FONT_SIZE,
        Math.max(CAROUSEL_MIN_FONT_SIZE, Math.round(fontSize))
      )
    : carouselTextSize(style, size);
// the small line under the text, half its size
export const carouselSubtextSize = (textSize: number) =>
  Math.max(32, Math.round(textSize * 0.5));
export const carouselTextMargin = (
  shape: CarouselShape | undefined,
  position: 'top' | 'center' | 'bottom'
) => (shape === 'story' ? (position === 'top' ? 260 : 420) : 120);
export const carouselFooterMargin = (shape: CarouselShape | undefined) =>
  shape === 'story' ? 300 : 56;
// the padding of the box look, and the outline of the outline look
export const CAROUSEL_BOX_PADDING = 22;

// How a look draws text of a size, read by the render and by the preview:
// the outline (and the padding of a box) and the shadow in pixels of the
// slide, and the colours it takes when none was picked. TikTok's stroke is
// about a tenth of the text size, its box tight around the line
export const carouselLookStyle = (
  look: CarouselLook | undefined,
  size: number,
  boxColor?: string
): {
  box: boolean;
  outline: number;
  shadow: number;
  textColor: string;
  boxColor: string;
} => {
  const base = {
    box: false,
    outline: 0,
    shadow: 0,
    textColor: '#FFFFFF',
    boxColor: '#000000',
  };
  switch (look) {
    case 'box':
      return { ...base, box: true, outline: CAROUSEL_BOX_PADDING };
    case 'background': {
      const fill = boxColor || '#FFFFFF';
      const behind = carouselColorLuminance(fill);
      return {
        ...base,
        box: true,
        outline: Math.round(size * 0.22),
        textColor:
          contrast(0, behind) >= contrast(1, behind) ? '#000000' : '#FFFFFF',
        boxColor: fill,
      };
    }
    case 'shadow':
      return { ...base, shadow: 5 };
    case 'classic':
      return { ...base, outline: Math.max(3, Math.round(size / 10)) };
    case 'plain':
      return base;
    default:
      return { ...base, outline: 5 };
  }
};

// Where a block of text sits: a free point when "y" is set (x and y in % of
// the slide, the centre of the block, x in the middle when left out), else
// one of the three rows. The render and the preview both place it from this
// (a free block reads as centred, its row is never used)
export type CarouselPlacement = {
  free: boolean;
  x: number;
  y: number;
  position: StudioPosition;
};
const percent = (value: number) => Math.min(100, Math.max(0, value));
export const carouselPlacement = (
  block: { position?: StudioPosition; x?: number; y?: number },
  fallback: StudioPosition | undefined
): CarouselPlacement =>
  typeof block.y === 'number'
    ? {
        free: true,
        x: percent(typeof block.x === 'number' ? block.x : 50),
        y: percent(block.y),
        position: 'center',
      }
    : {
        free: false,
        x: 50,
        y: 50,
        position: block.position || fallback || 'center',
      };

// Auto-readability. The brightness of a picture comes in bands from top to
// bottom (0 dark to 1 light, as stored); where text would not stand out
// enough from what is behind it (WCAG contrast under 4.5, under 2 for the
// looks with a stroke), the picture is darkened just enough and the text
// turns white; on a plain colour the text turns white or black. The box
// looks carry their own background, so they never change
export const CAROUSEL_DIM = 0.35;
const CAROUSEL_MAX_DIM = 0.7;
const linear = (value: number) =>
  value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
export const carouselColorLuminance = (hex: string) => {
  const value = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : '#FFFFFF';
  const [r, g, b] = [1, 3, 5].map((at) =>
    linear(parseInt(value.slice(at, at + 2), 16) / 255)
  );
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: number, b: number) =>
  (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
// how far down the slide (0 to 1) the middle of a block is
export const carouselBlockCentre = (
  placement: CarouselPlacement,
  shape: CarouselShape | undefined,
  fontSize: number
) => {
  if (placement.free) {
    return placement.y / 100;
  }
  const { height } = CAROUSEL_SIZES[shape || 'portrait'];
  const edge =
    (carouselTextMargin(shape, placement.position) + fontSize) / height;
  return placement.position === 'top'
    ? edge
    : placement.position === 'bottom'
    ? 1 - edge
    : 0.5;
};
export const carouselReadable = (params: {
  look: CarouselLook | undefined;
  // the bands of the picture, or the colour of a slide without one
  bands?: number[];
  color?: string;
  // the middle of each block (0 to 1) and its colour
  blocks: { at: number; textColor: string }[];
  dim: number;
}): { dim: number; colors: string[] } => {
  const { look, bands, color, blocks, dim } = params;
  const unchanged = { dim, colors: blocks.map((block) => block.textColor) };
  if (look === 'box' || look === 'background') {
    return unchanged;
  }
  const wanted =
    !look || look === 'outline' || look === 'classic' ? 2 : 4.5;
  if (!bands?.length) {
    if (!color) {
      return unchanged;
    }
    const behind = carouselColorLuminance(color);
    return {
      dim,
      colors: blocks.map((block) =>
        contrast(carouselColorLuminance(block.textColor), behind) >= wanted
          ? block.textColor
          : contrast(1, behind) >= contrast(0, behind)
          ? '#FFFFFF'
          : '#000000'
      ),
    };
  }

  let darkest = dim;
  const colors = blocks.map((block) => {
    const row = Math.min(
      bands.length - 1,
      Math.max(0, Math.floor(block.at * bands.length))
    );
    // the band of the block and its neighbours, the brightest one counts
    const light = Math.max(
      ...[row - 1, row, row + 1]
        .filter((at) => at >= 0 && at < bands.length)
        .map((at) => linear(Math.min(1, Math.max(0, bands[at]))))
    );
    if (
      contrast(carouselColorLuminance(block.textColor), light * (1 - dim)) >=
      wanted
    ) {
      return block.textColor;
    }
    // white text needs what is behind it at this luminance at most
    const target = 1.05 / wanted - 0.05;
    const needed = light > target ? 1 - target / light : 0;
    darkest = Math.max(
      darkest,
      Math.min(CAROUSEL_MAX_DIM, Math.ceil(needed * 100) / 100)
    );
    return '#FFFFFF';
  });
  return { dim: darkest, colors };
};
