import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';
import {
  CAROUSEL_MAX_SLIDES,
  CAROUSEL_PHOTO_QUERY_CHARS,
} from '@gitroom/nestjs-libraries/dtos/studio/carousel.limits';

class StudioPhotoMatchSlideDto {
  @IsString()
  @MaxLength(1000)
  text: string;

  @IsOptional()
  @IsString()
  @MaxLength(CAROUSEL_PHOTO_QUERY_CHARS)
  photoQuery?: string;
}

class StudioPhotoMatchReferenceDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  mediaId?: string;
}

export class StudioPhotoMatchDto {
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  expectedWorkspaceId: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(30)
  @ArrayUnique()
  @IsString({ each: true })
  @MinLength(1, { each: true })
  @MaxLength(100, { each: true })
  mediaIds: string[];

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(CAROUSEL_MAX_SLIDES)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => StudioPhotoMatchSlideDto)
  slides: StudioPhotoMatchSlideDto[];

  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => StudioPhotoMatchReferenceDto)
  reference?: StudioPhotoMatchReferenceDto;
}
