// The limits of "Carousel", apart from its DTO so the editor reads them
// without the server-only validation it imports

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

// How the text stands out from the picture behind it
export const carouselLooks = ['outline', 'shadow', 'box'] as const;
export type CarouselLook = (typeof carouselLooks)[number];

export const carouselTextSizes = ['small', 'medium', 'large'] as const;
export type CarouselTextSize = (typeof carouselTextSizes)[number];

// The shape of the story the AI writes the slides in
export const carouselBlueprints = [
  'tips',
  'problem-solution',
  'myths',
  'story',
  'how-to',
] as const;
export type CarouselBlueprint = (typeof carouselBlueprints)[number];

export const CAROUSEL_MIN_SLIDES = 2;
export const CAROUSEL_MAX_SLIDES = 10;
export const CAROUSEL_TEXT_CHARS = 220;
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
export const carouselTextMargin = (
  shape: CarouselShape | undefined,
  position: 'top' | 'center' | 'bottom'
) => (shape === 'story' ? (position === 'top' ? 260 : 420) : 120);
export const carouselFooterMargin = (shape: CarouselShape | undefined) =>
  shape === 'story' ? 300 : 56;
// the padding of the box look, and the outline of the outline look
export const CAROUSEL_BOX_PADDING = 22;
