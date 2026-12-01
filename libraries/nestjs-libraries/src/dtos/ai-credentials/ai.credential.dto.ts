import { Transform } from 'class-transformer';
import {
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

export class AiCredentialDto {
  @IsIn(['openai'])
  provider: 'openai';

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(20)
  @MaxLength(300)
  apiKey: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  expectedWorkspaceId?: string;
}
