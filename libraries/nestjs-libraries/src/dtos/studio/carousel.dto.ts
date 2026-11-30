import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDefined,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import {
  StudioFocusDto,
  StudioPosition,
  StudioTextStyle,
  studioPositions,
  studioTextStyles,
} from '@gitroom/nestjs-libraries/dtos/studio/studio.clip.dto';
import { say } from '@gitroom/nestjs-libraries/dtos/studio/studio.media.dto';
import {
  CAROUSEL_BLOCK_CHARS,
  CAROUSEL_BRIEF_CHARS,
  CAROUSEL_CAPTION_CHARS,
  CAROUSEL_CREDIT_CHARS,
  CAROUSEL_FOOTER_CHARS,
  CAROUSEL_MAX_FONT_SIZE,
  CAROUSEL_MAX_SLIDES,
  CAROUSEL_MAX_TEXT_BLOCKS,
  CAROUSEL_MIN_FONT_SIZE,
  CAROUSEL_MIN_SLIDES,
  CAROUSEL_PHOTO_QUERY_CHARS,
  CAROUSEL_REFERENCE_CHARS,
  CAROUSEL_SUBTEXT_CHARS,
  CAROUSEL_TEXT_CHARS,
  CarouselBlueprint,
  CarouselLook,
  CarouselShape,
  CarouselTextSize,
  carouselBlueprints,
  carouselLooks,
  carouselShapes,
  carouselTextSizes,
} from '@gitroom/nestjs-libraries/dtos/studio/carousel.limits';

export * from '@gitroom/nestjs-libraries/dtos/studio/carousel.limits';

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

const SLIDES = say(
  `Add ${CAROUSEL_MIN_SLIDES} to ${CAROUSEL_MAX_SLIDES} slides`
);
const SLIDES_MANY = say(`A carousel has ${CAROUSEL_MAX_SLIDES} slides at most`);
const TEXT = say(
  `The text of a slide is ${CAROUSEL_TEXT_CHARS} characters at most`
);
const BACKGROUND = say('Pick a background colour or picture');
const BACKGROUND_COLOR = say(
  'Pick the background colour with the colour picker'
);
const BACKGROUND_MEDIA = say('Pick the background picture again');
const BACKGROUND_AI = say('Turn the AI picture on or off');
const CREDIT = say(
  `The credit of a photo is ${CAROUSEL_CREDIT_CHARS} characters at most`
);
const SUBTEXT = say(
  `The small line of a slide is ${CAROUSEL_SUBTEXT_CHARS} characters at most`
);
const PHOTO_QUERY = say(
  `The photo search of a slide is ${CAROUSEL_PHOTO_QUERY_CHARS} characters at most`
);
const FOCUS = say('Drag the crop back onto the picture');
const SHAPE = say('Pick the shape of the slides');
const LOOK = say('Pick how the text stands out');
const SIZE = say('Pick the size of the text');
const STYLE = say('Pick one of the text styles');
const POSITION = say('Pick where the text sits');
const TEXT_COLOR = say('Pick the text colour with the colour picker');
const BOX_COLOR = say('Pick the box colour with the colour picker');
const DIM = say('Turn darkening the pictures on or off');
const READABLE = say('Turn keeping the text readable on or off');
const PLACE = say('Drag the text back onto the slide');
const FONT_SIZE = say(
  `Pick a text size from ${CAROUSEL_MIN_FONT_SIZE} to ${CAROUSEL_MAX_FONT_SIZE}`
);
const BLOCK = say(
  `A text block is ${CAROUSEL_BLOCK_CHARS} characters at most`
);
const BLOCKS = say(
  `A slide has ${CAROUSEL_MAX_TEXT_BLOCKS} text blocks at most`
);
const FOOTER = say(`The footer is ${CAROUSEL_FOOTER_CHARS} characters at most`);
const BRIEF = say(
  `Describe the topic or product in 3 to ${CAROUSEL_BRIEF_CHARS} characters`
);
const BLUEPRINT = say('Pick one of the story shapes');
const COUNT = say(
  `Pick ${CAROUSEL_MIN_SLIDES} to ${CAROUSEL_MAX_SLIDES} slides for the AI`
);
const REFERENCE = say(
  `The post you like is ${CAROUSEL_REFERENCE_CHARS} characters at most`
);
const CAPTION = say(
  `The caption is ${CAROUSEL_CAPTION_CHARS} characters at most`
);

// A plain colour, a picture of the media library, or a picture the
// workspace's own AI makes at render time from the text of the slide
export class CarouselBackgroundDto {
  @IsOptional()
  @Matches(HEX_COLOR, BACKGROUND_COLOR)
  color?: string;

  @IsOptional()
  @IsUUID(undefined, BACKGROUND_MEDIA)
  mediaId?: string;

  @IsOptional()
  @IsString(BACKGROUND_MEDIA)
  @MaxLength(2000, BACKGROUND_MEDIA)
  path?: string;

  @IsOptional()
  @Type(() => StudioFocusDto)
  @ValidateNested(FOCUS)
  focus?: StudioFocusDto;

  // a picture is made by the AI instead, when no picture is picked
  @IsOptional()
  @IsBoolean(BACKGROUND_AI)
  ai?: boolean;

  // who took a stock photo ("Photo by X on Unsplash"), offered for the
  // caption; never drawn on the slide
  @IsOptional()
  @IsString(CREDIT)
  @MaxLength(CAROUSEL_CREDIT_CHARS, CREDIT)
  credit?: string;
}

// Where a block of text sits and how big it is, picked freely: x and y are
// the centre of the block in % of the slide (y set means free), fontSize
// is in pixels of a 1080 wide slide and wins over the preset size
class CarouselPlacementDto {
  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false }, PLACE)
  @Min(0, PLACE)
  @Max(100, PLACE)
  x?: number;

  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false }, PLACE)
  @Min(0, PLACE)
  @Max(100, PLACE)
  y?: number;

  @IsOptional()
  @IsInt(FONT_SIZE)
  @Min(CAROUSEL_MIN_FONT_SIZE, FONT_SIZE)
  @Max(CAROUSEL_MAX_FONT_SIZE, FONT_SIZE)
  fontSize?: number;
}

// One more text on a slide (a label, a step, a note), with its own place,
// size, colour and font; the slide's own text is always the first block
export class CarouselTextBlockDto extends CarouselPlacementDto {
  // a new line is kept as one
  @IsString(BLOCK)
  @MaxLength(CAROUSEL_BLOCK_CHARS, BLOCK)
  text: string;

  @IsOptional()
  @Matches(HEX_COLOR, TEXT_COLOR)
  textColor?: string;

  @IsOptional()
  @IsIn(studioPositions, POSITION)
  position?: StudioPosition;

  @IsOptional()
  @IsIn(carouselTextSizes, SIZE)
  size?: CarouselTextSize;

  @IsOptional()
  @IsIn(studioTextStyles, STYLE)
  style?: StudioTextStyle;
}

export class CarouselSlideDto extends CarouselPlacementDto {
  static studioLabel = 'Slide';

  // a new line is kept as one
  @IsOptional()
  @IsString(TEXT)
  @MaxLength(CAROUSEL_TEXT_CHARS, TEXT)
  text?: string;

  // a smaller line under the text, a new line kept as one
  @IsOptional()
  @IsString(SUBTEXT)
  @MaxLength(CAROUSEL_SUBTEXT_CHARS, SUBTEXT)
  subtext?: string;

  @IsDefined(BACKGROUND)
  @Type(() => CarouselBackgroundDto)
  @ValidateNested(BACKGROUND)
  background: CarouselBackgroundDto;

  // what this slide changes of the look of the carousel
  @IsOptional()
  @Matches(HEX_COLOR, TEXT_COLOR)
  textColor?: string;

  @IsOptional()
  @IsIn(studioPositions, POSITION)
  position?: StudioPosition;

  @IsOptional()
  @IsIn(carouselTextSizes, SIZE)
  size?: CarouselTextSize;

  // the texts after the slide's own one, each placed on its own
  @IsOptional()
  @IsArray(BLOCKS)
  @ArrayMaxSize(CAROUSEL_MAX_TEXT_BLOCKS - 1, BLOCKS)
  @Type(() => CarouselTextBlockDto)
  @ValidateNested({ each: true, ...BLOCK })
  blocks?: CarouselTextBlockDto[];

  // the words a stock photo is searched with for this slide, which the
  // editor offers; the render never reads it
  @IsOptional()
  @IsString(PHOTO_QUERY)
  @MaxLength(CAROUSEL_PHOTO_QUERY_CHARS, PHOTO_QUERY)
  photoQuery?: string;
}

// "Carousel": 2 to 10 text slides over colours or pictures, each saved as a
// picture to post together (an Instagram or LinkedIn carousel, a TikTok
// photo post). The workspace's AI can write the slides and make pictures
export class CarouselDto {
  @IsDefined(SLIDES)
  @IsArray(SLIDES)
  @ArrayMinSize(CAROUSEL_MIN_SLIDES, SLIDES)
  @ArrayMaxSize(CAROUSEL_MAX_SLIDES, SLIDES_MANY)
  @Type(() => CarouselSlideDto)
  @ValidateNested({ each: true, ...SLIDES })
  slides: CarouselSlideDto[];

  @IsOptional()
  @IsIn(carouselShapes, SHAPE)
  shape?: CarouselShape;

  @IsOptional()
  @IsIn(carouselLooks, LOOK)
  look?: CarouselLook;

  @IsOptional()
  @IsIn(carouselTextSizes, SIZE)
  size?: CarouselTextSize;

  @IsOptional()
  @IsIn(studioTextStyles, STYLE)
  style?: StudioTextStyle;

  @IsOptional()
  @IsIn(studioPositions, POSITION)
  position?: StudioPosition;

  @IsOptional()
  @Matches(HEX_COLOR, TEXT_COLOR)
  textColor?: string;

  @IsOptional()
  @Matches(HEX_COLOR, BOX_COLOR)
  boxColor?: string;

  // darkens a picture so the text stays readable, on by default
  @IsOptional()
  @IsBoolean(DIM)
  dim?: boolean;

  // darkens a bright picture further and turns text white (or black on a
  // colour) where it would not stand out, off when left out
  @IsOptional()
  @IsBoolean(READABLE)
  readable?: boolean;

  // a line on every slide, a handle or a website
  @IsOptional()
  @IsString(FOOTER)
  @MaxLength(CAROUSEL_FOOTER_CHARS, FOOTER)
  footer?: string;

  // what the AI writes the slides from
  @IsOptional()
  @IsString(BRIEF)
  @MinLength(3, BRIEF)
  @MaxLength(CAROUSEL_BRIEF_CHARS, BRIEF)
  brief?: string;

  @IsOptional()
  @IsIn(carouselBlueprints, BLUEPRINT)
  blueprint?: CarouselBlueprint;

  // how many slides the AI writes
  @IsOptional()
  @IsInt(COUNT)
  @Min(CAROUSEL_MIN_SLIDES, COUNT)
  @Max(CAROUSEL_MAX_SLIDES, COUNT)
  count?: number;

  // a post the customer likes: the AI reuses its structure, never its words
  @IsOptional()
  @IsString(REFERENCE)
  @MaxLength(CAROUSEL_REFERENCE_CHARS, REFERENCE)
  reference?: string;

  // the text the slides are posted with
  @IsOptional()
  @IsString(CAPTION)
  @MaxLength(CAROUSEL_CAPTION_CHARS, CAPTION)
  caption?: string;
}
