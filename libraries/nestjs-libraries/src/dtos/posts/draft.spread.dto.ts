import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

export const DRAFT_SPREAD_LIMIT = 50;

export class DraftSpreadDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(DRAFT_SPREAD_LIMIT)
  @ArrayUnique()
  @IsString({ each: true })
  @IsNotEmpty({ each: true })
  @MaxLength(100, { each: true })
  postIds: string[];

  @IsOptional()
  @IsString()
  @MaxLength(100)
  timezone?: string;
}

export type DraftSpreadResult =
  | { id: string; status: 'scheduled' | 'in_review'; date: string }
  | { id: string; status: 'skipped'; message: string };
