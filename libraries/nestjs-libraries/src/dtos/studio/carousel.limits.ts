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
