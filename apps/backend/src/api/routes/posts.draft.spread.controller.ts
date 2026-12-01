import { Body, Controller, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Organization, User } from '@prisma/client';
import { PostsDraftSpreadService } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.draft.spread.service';
import { DraftSpreadDto } from '@gitroom/nestjs-libraries/dtos/posts/draft.spread.dto';
import { userActor } from '@gitroom/nestjs-libraries/database/prisma/approvals/approval.policy.service';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { GetUserFromRequest } from '@gitroom/nestjs-libraries/user/user.from.request';
import { PermissionsService } from '@gitroom/backend/services/auth/permissions/permissions.service';
import { CheckPolicies } from '@gitroom/backend/services/auth/permissions/permissions.ability';
import {
  AuthorizationActions,
  Sections,
} from '@gitroom/backend/services/auth/permissions/permission.exception.class';

@ApiTags('Posts')
@Controller('/posts')
export class PostsDraftSpreadController {
  constructor(
    private readonly _draftSpread: PostsDraftSpreadService,
    private readonly _permissions: PermissionsService
  ) {}

  @Post('/spread-drafts')
  @CheckPolicies([AuthorizationActions.Create, Sections.POSTS_PER_MONTH])
  async spread(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Body() body: DraftSpreadDto
  ) {
    const remaining = await this._permissions.remainingPostsThisMonth(
      org.id,
      org.createdAt
    );
    const posts = await this._draftSpread.spread(
      org.id,
      body,
      userActor(user, org as any),
      remaining
    );
    return { posts };
  }
}
