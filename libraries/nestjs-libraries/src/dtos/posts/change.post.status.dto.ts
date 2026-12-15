import { IsNotEmpty, IsString, IsBoolean, IsDateString, IsIn, IsOptional } from 'class-validator';

export class ChangePostStatusDto {
  @IsIn(['draft', 'schedule'])
  status: 'draft' | 'schedule';

  // the explicit opt-in to change a post that was already published, or is
  // being published right now, which can publish it again
  @IsOptional()
  @IsBoolean()
  republish?: boolean;
}

export class ChangePostDateDto {
  @IsDateString({ strict: true })
  date: string;

  // Omitted by older clients that only want to edit the date.
  @IsOptional()
  @IsIn(['schedule', 'update'])
  action?: 'schedule' | 'update';

  @IsOptional()
  @IsBoolean()
  republish?: boolean;

  @IsOptional()
  @IsDateString({ strict: true })
  expectedUpdatedAt?: string;
}

// The calendar/editor must identify the publication the admin confirmed.
export class DeletePublishedPostDto {
  @IsString()
  @IsNotEmpty()
  postId: string;

  @IsString()
  @IsNotEmpty()
  releaseId: string;

  @IsDateString({ strict: true })
  expectedUpdatedAt: string;
}
