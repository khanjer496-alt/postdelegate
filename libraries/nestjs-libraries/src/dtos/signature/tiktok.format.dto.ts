import { IsString, MaxLength, MinLength } from 'class-validator';

export class TikTokFormatPreviewDto {
  @IsString()
  @MinLength(1)
  @MaxLength(2_048)
  url: string;
}

export class TikTokFormatGenerateDto {
  @IsString()
  @MinLength(1)
  @MaxLength(2_200)
  caption: string;
}
