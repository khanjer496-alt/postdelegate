import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

const workspaceTargets = ['POST', 'MEDIA', 'USER', 'AI_OUTPUT'] as const;
const previewTargets = ['PREVIEW_POST', 'PREVIEW_COMMENT', 'PREVIEW_USER'] as const;
const reasons = ['ABUSE', 'UNSAFE', 'SPAM', 'PRIVACY', 'OTHER'] as const;
const sources = ['AGENT', 'STUDIO'] as const;
const statuses = ['OPEN', 'RESOLVED', 'DISMISSED'] as const;

class ReportDetailsDto {
  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{1,128}$/)
  targetId?: string;

  @IsIn(reasons)
  reason: (typeof reasons)[number];

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  details?: string;
}

export class CreateContentReportDto extends ReportDetailsDto {
  @IsIn(workspaceTargets)
  targetType: (typeof workspaceTargets)[number];

  @IsOptional()
  @IsIn(sources)
  source?: (typeof sources)[number];
}

export class CreatePreviewReportDto extends ReportDetailsDto {
  @IsIn(previewTargets)
  targetType: (typeof previewTargets)[number];
}

export class ListContentReportsDto {
  @Type(() => Number)
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10000)
  page?: number;
}

export class UpdateContentReportStatusDto {
  @IsIn(statuses)
  status: (typeof statuses)[number];
}
