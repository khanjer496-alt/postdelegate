// The limits of "Carousel", apart from its DTO so the editor reads them
// without the server-only validation it imports
import type { StudioTextStyle } from '@gitroom/nestjs-libraries/dtos/studio/studio.clip.dto';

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
  size: number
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
    case 'background':
      return {
        ...base,
        box: true,
        outline: Math.round(size * 0.22),
        textColor: '#000000',
        boxColor: '#FFFFFF',
      };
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
