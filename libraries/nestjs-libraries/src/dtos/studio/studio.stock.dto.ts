import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { Type } from 'class-transformer';
import { say } from '@gitroom/nestjs-libraries/dtos/studio/studio.media.dto';

export const stockOrientations = ['portrait', 'landscape', 'square'] as const;
export const STOCK_QUERY_CHARS = 100;
export const STOCK_MAX_PAGE = 20;

const PROVIDER = say('Pick one of the photo libraries');
const QUERY = say(
  `Search with 2 to ${STOCK_QUERY_CHARS} characters`
);
const PAGE = say(`Pick a page from 1 to ${STOCK_MAX_PAGE}`);
const ORIENTATION = say('Pick portrait, landscape or square photos');
const PHOTO = say('Pick the photo again');

// A search of one stock photo library (GET /studio/stock/search)
export class StudioStockSearchDto {
  @IsString(PROVIDER)
  @Matches(/^[a-z0-9-]{1,32}$/, PROVIDER)
  provider: string;

  @IsString(QUERY)
  @MinLength(2, QUERY)
  @MaxLength(STOCK_QUERY_CHARS, QUERY)
  query: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt(PAGE)
  @Min(1, PAGE)
  @Max(STOCK_MAX_PAGE, PAGE)
  page?: number;

  @IsOptional()
  @IsIn(stockOrientations, ORIENTATION)
  orientation?: (typeof stockOrientations)[number];
}

// A photo of a library, saved to the media library (POST /studio/stock/import)
export class StudioStockImportDto {
  @IsString(PROVIDER)
  @Matches(/^[a-z0-9-]{1,32}$/, PROVIDER)
  provider: string;

  @IsString(PHOTO)
  @Matches(/^[\w-]{1,64}$/, PHOTO)
  id: string;
}
