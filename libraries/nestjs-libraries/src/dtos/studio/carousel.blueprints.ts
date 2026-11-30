// The blueprints of "Carousel": the shapes of TikTok photo slideshows that
// keep people swiping. Data only, read by the editor, by the workspace's AI
// ("Write the slides with my AI") and by assistants over MCP, which pick one
// and write the slides themselves. Adding a blueprint is adding an entry
import type {
  StudioPosition,
  StudioTextStyle,
} from '@gitroom/nestjs-libraries/dtos/studio/studio.clip.dto';
import type {
  CarouselLook,
  CarouselShape,
} from '@gitroom/nestjs-libraries/dtos/studio/carousel.limits';

import {
  carouselFormatLibrary,
  type LibraryCarouselBlueprint,
} from '@gitroom/nestjs-libraries/dtos/studio/carousel.format.library';

export interface CarouselBlueprintGuide {
  name: string;
  // the first slide, <words in brackets> filled in from the topic
  hook: string;
  // what each slide does, in order: the first is the hook, the last the call
  // to action; the slides between repeat the middle when there are more
  slides: string[];
  // how the last slide asks for something
  cta: string;
  // the slides it reads best in
  count: number;
  // what the background photos show
  photos: string;
  // how it looks best
  look: {
    style: StudioTextStyle;
    look: CarouselLook;
    shape: CarouselShape;
    position: StudioPosition;
  };
}

const TIKTOK = {
  style: 'tiktok',
  look: 'classic',
  shape: 'story',
  position: 'center',
} as const;

// Keep the original order and definitions for saved projects and assistants.
const originalCarouselBlueprints = {
  tips: {
    name: 'Tips',
    hook: '<N> <topic> tips I wish I knew sooner',
    slides: [
      'The hook',
      'One tip, numbered, with the reason it works',
      'The call to action',
    ],
    cta: 'Save this for later',
    count: 6,
    photos: 'Calm everyday scenes of the topic, no faces in focus',
    look: TIKTOK,
  },
  'problem-solution': {
    name: 'Problem and solution',
    hook: 'If you struggle with <problem>, read this',
    slides: [
      'The hook',
      'The problem, the way the reader feels it',
      'Why it happens',
      'The solution, one step a slide',
      'The call to action',
    ],
    cta: 'Follow for part 2',
    count: 6,
    photos: 'The problem first, then the calm after it is solved',
    look: TIKTOK,
  },
  myths: {
    name: 'Myth vs fact',
    hook: '<N> <topic> myths you still believe',
    slides: [
      'The hook',
      'Myth: a common belief. Fact: what is true, in one line',
      'The call to action',
    ],
    cta: 'Send this to someone who still believes #1',
    count: 6,
    photos: 'Clean close-ups of the topic',
    look: { ...TIKTOK, look: 'background' },
  },
  story: {
    name: 'Story',
    hook: 'How <a moment> changed the way I <do something>',
    slides: [
      'The hook',
      'Where it started',
      'What went wrong',
      'The turning point',
      'The lesson',
      'The call to action',
    ],
    cta: 'Follow for the rest of the story',
    count: 6,
    photos: 'Moody, cinematic scenes that match each moment',
    look: { ...TIKTOK, position: 'top' },
  },
  'how-to': {
    name: 'How-to',
    hook: 'How to <outcome> in <N> steps',
    slides: [
      'The hook',
      'One step, in order, short and concrete',
      'The call to action',
    ],
    cta: 'Save this and try step 1 today',
    count: 6,
    photos: 'Hands doing each step, flat lays of the tools',
    look: TIKTOK,
  },
  pov: {
    name: 'POV',
    hook: "POV: you're a <who> but you hate <pain>",
    slides: [
      'The hook',
      'The pain, the way it really feels',
      'The small change that fixes it',
      'What life looks like after',
      'The call to action, naming the product or method softly',
    ],
    cta: 'Comment "how" and I will send it',
    count: 5,
    photos: 'First-person views of everyday life of the <who>',
    look: { ...TIKTOK, position: 'top' },
  },
  'dont-gatekeep': {
    name: "Don't gatekeep",
    hook: "<who>, I won't gatekeep this: here's how I <outcome>",
    slides: [
      'The hook',
      'The secret, one piece a slide, concrete enough to copy',
      'The call to action',
    ],
    cta: 'Save this before it gets buried',
    count: 6,
    photos: 'Aesthetic close-ups of the things the slides name',
    look: TIKTOK,
  },
  'i-tried': {
    name: "I tried them so you don't have to",
    hook: "I tried <N> <things> so you don't have to",
    slides: [
      'The hook',
      'One thing tried, with an honest one-line verdict',
      'The winner and why',
      'The call to action',
    ],
    cta: 'Which one should I try next?',
    count: 7,
    photos: 'Each thing tried, shot in real life',
    look: TIKTOK,
  },
  'stopped-doing': {
    name: 'Things I stopped doing',
    hook: '<N> things I stopped doing as a <who>',
    slides: [
      'The hook',
      'One habit dropped, and what changed after',
      'The call to action',
    ],
    cta: 'Which one are you dropping first?',
    count: 6,
    photos: 'Quiet, minimal scenes of daily life',
    look: TIKTOK,
  },
  checklist: {
    name: 'Save this checklist',
    hook: 'Save this: the <N>-point <topic> checklist',
    slides: [
      'The hook',
      'Two or three checklist points, short, each a line',
      'The call to action',
    ],
    cta: 'Save it and tick one off today',
    count: 5,
    photos: 'Tidy desks, notebooks and flat lays',
    look: { ...TIKTOK, look: 'background' },
  },
  'before-after': {
    name: 'Before and after',
    hook: 'Before and after my <thing>',
    slides: [
      'The hook',
      'Before: what it was like',
      'The change made',
      'After: the result, specific',
      'The call to action',
    ],
    cta: 'Want the full routine? Follow',
    count: 5,
    photos: 'The before, plain and dull, then the after, bright',
    look: TIKTOK,
  },
  'how-i': {
    name: 'How I did it',
    hook: 'How I <outcome> as a <who>',
    slides: [
      'The hook',
      'Where I was',
      'One thing I did, a slide each',
      'The result',
      'The call to action',
    ],
    cta: 'Follow for how I keep it up',
    count: 6,
    photos: 'Real moments of the journey',
    look: TIKTOK,
  },
  'day-in-my-life': {
    name: 'Day in my life',
    hook: 'A day in my life using <product>',
    slides: [
      'The hook',
      'A moment of the day, with the time, and how the product fits in',
      'The call to action',
    ],
    cta: 'Link in bio if you want to try it',
    count: 7,
    photos: 'Morning to night scenes of one day',
    look: { ...TIKTOK, position: 'top' },
  },
  flags: {
    name: 'Red flags, green flags',
    hook: '<topic> red flags vs green flags',
    slides: [
      'The hook',
      'A red flag, short',
      'The green flag that answers it',
      'The call to action',
    ],
    cta: 'Tag someone who needs this',
    count: 7,
    photos: 'Bold, simple scenes, red and green tones',
    look: { ...TIKTOK, look: 'background' },
  },
  'unpopular-opinion': {
    name: 'Unpopular opinion',
    hook: 'Unpopular opinion: <bold claim about the topic>',
    slides: [
      'The hook',
      'The reason, one a slide, with a concrete example',
      'What to do instead',
      'The call to action',
    ],
    cta: 'Agree or disagree? Tell me below',
    count: 5,
    photos: 'Striking single-subject photos',
    look: TIKTOK,
  },
  'rate-my': {
    name: 'Rate my',
    hook: 'Rate my <thing> from 1 to 10',
    slides: [
      'The hook',
      'One part of it, shown and described in a line',
      'The call to action asking for a rating',
    ],
    cta: 'Drop your rating in the comments',
    count: 6,
    photos: 'The thing being rated, well lit',
    look: { ...TIKTOK, position: 'bottom' },
  },
  'starter-pack': {
    name: 'Starter pack',
    hook: 'The <who> starter pack',
    slides: [
      'The hook',
      'One item of the pack, with a funny or true one-liner',
      'The call to action',
    ],
    cta: 'What did I miss?',
    count: 7,
    photos: 'Each item on its own, clean background',
    look: TIKTOK,
  },
  'cant-live-without': {
    name: "Things I can't live without",
    hook: "<N> <things> I can't live without as a <who>",
    slides: [
      'The hook',
      'One thing, what it is and why it earns its place',
      'The call to action',
    ],
    cta: 'Save this for your next setup',
    count: 5,
    photos: 'Each thing in use, phone screens or desks',
    look: TIKTOK,
  },
  'wish-i-knew': {
    name: 'What I wish I knew',
    hook: 'What I wish I knew before <x>',
    slides: [
      'The hook',
      'One lesson, plain and specific',
      'The call to action',
    ],
    cta: 'Send this to someone about to start',
    count: 6,
    photos: 'Nostalgic, soft-light scenes',
    look: TIKTOK,
  },
  mistakes: {
    name: 'Mistakes to avoid',
    hook: '<N> <topic> mistakes that cost me <something>',
    slides: [
      'The hook',
      'One mistake, and what to do instead',
      'The call to action',
    ],
    cta: 'Follow so you skip the rest',
    count: 6,
    photos: 'Real-life scenes of the topic going wrong, then right',
    look: TIKTOK,
  },
} satisfies Record<string, CarouselBlueprintGuide>;

type OriginalCarouselBlueprint = keyof typeof originalCarouselBlueprints;
export type CarouselBlueprint =
  | OriginalCarouselBlueprint
  | LibraryCarouselBlueprint;

type LibraryFormat =
  (typeof carouselFormatLibrary)[keyof typeof carouselFormatLibrary]['formats'][number];

const libraryGroups: [
  string,
  { name: string; photos: string; formats: readonly LibraryFormat[] },
][] = Object.entries(carouselFormatLibrary);

const libraryBlueprints = Object.fromEntries(
  libraryGroups.flatMap(([, { formats, photos }]) =>
    formats.map(([id, name, hook, body, cta]) => [
      id,
      {
        name,
        hook,
        slides: ['The hook', ...body, 'The call to action'],
        cta,
        count: body.length + 2,
        photos,
        look: TIKTOK,
      },
    ])
  )
) as Record<LibraryCarouselBlueprint, CarouselBlueprintGuide>;

export const CAROUSEL_BLUEPRINTS: Record<
  CarouselBlueprint,
  CarouselBlueprintGuide
> = {
  ...originalCarouselBlueprints,
  ...libraryBlueprints,
};

export const carouselBlueprints = Object.keys(
  CAROUSEL_BLUEPRINTS
) as CarouselBlueprint[];

export const carouselBlueprintGroups: {
  id: string;
  name: string;
  blueprints: CarouselBlueprint[];
}[] = [
  {
    id: 'general',
    name: 'General',
    blueprints: Object.keys(
      originalCarouselBlueprints
    ) as OriginalCarouselBlueprint[],
  },
  ...libraryGroups.map(([id, { name, formats }]) => ({
    id,
    name,
    blueprints: formats.map(([blueprint]) => blueprint),
  })),
];

export function isCarouselBlueprint(
  value: unknown
): value is CarouselBlueprint {
  return (
    typeof value === 'string' &&
    Object.prototype.hasOwnProperty.call(CAROUSEL_BLUEPRINTS, value)
  );
}

// The plan of a blueprint as one paragraph, what the AI is told
export const carouselBlueprintPlan = (id?: string) => {
  const guide = CAROUSEL_BLUEPRINTS[isCarouselBlueprint(id) ? id : 'tips'];
  return `"${guide.name}". The hook follows the formula "${
    guide.hook
  }". The slides, in order: ${guide.slides.join(
    '; '
  )}. The call to action is like "${guide.cta}".`;
};
