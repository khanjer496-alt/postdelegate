import {
  ConflictException,
  Controller,
  Delete,
  Get,
  Header,
  Param,
  Query,
} from '@nestjs/common';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { GetUserFromRequest } from '@gitroom/nestjs-libraries/user/user.from.request';
import { Organization, User } from '@prisma/client';
import { ApiTags } from '@nestjs/swagger';
import { OAuthService } from '@gitroom/nestjs-libraries/database/prisma/oauth/oauth.service';
import { WorkspaceApprovedAppsQueryDto } from '@gitroom/nestjs-libraries/dtos/oauth/workspace-approved-apps-query.dto';

@ApiTags('Approved Apps')
@Controller('/user/approved-apps')
export class ApprovedAppsController {
  constructor(private _oauthService: OAuthService) {}

  @Get('/')
  async list(@GetUserFromRequest() user: User) {
    return this._oauthService.getApprovedApps(user.id);
  }

  @Get('/workspace')
  @Header('Cache-Control', 'private, no-store')
  async listWorkspace(
    @GetUserFromRequest() user: User,
    @GetOrgFromRequest() organization: Organization,
    @Query() query: WorkspaceApprovedAppsQueryDto
  ) {
    if (
      query.expectedWorkspaceId !== organization.id ||
      query.expectedUserId !== user.id
    ) {
      throw new ConflictException(
        'Account or workspace changed while loading approved apps'
      );
    }

    return this._oauthService.getApprovedApps(user.id, organization.id);
  }

  @Delete('/:id')
  async revoke(
    @GetUserFromRequest() user: User,
    @Param('id') id: string
  ) {
    return this._oauthService.revokeApp(user.id, id);
  }
}
