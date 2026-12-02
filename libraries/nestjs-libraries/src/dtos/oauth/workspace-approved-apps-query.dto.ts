import { IsString, MaxLength, MinLength } from 'class-validator';

export class WorkspaceApprovedAppsQueryDto {
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  expectedWorkspaceId: string;

  @IsString()
  @MinLength(1)
  @MaxLength(100)
  expectedUserId: string;
}
