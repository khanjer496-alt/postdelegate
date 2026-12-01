import { Body, Controller, ForbiddenException, Post } from '@nestjs/common';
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

  @Post('/spread-drafts/preview')
  @CheckPolicies([AuthorizationActions.Create, Sections.POSTS_PER_MONTH])
  async preview(@GetOrgFromRequest() org: Organization, @Body() body: DraftSpreadDto) {
    if (body.workspaceKey !== this._draftSpread.workspaceKey(org.id)) {
      return { workspaceMismatch: true as const, drafts: [] };
    }
    return {
      drafts: await this._draftSpread.preview(org.id, body.postIds),
    };
  }

  @Post('/spread-drafts')
  @CheckPolicies([AuthorizationActions.Create, Sections.POSTS_PER_MONTH])
  async spread(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Body() body: DraftSpreadDto
  ) {
    if (body.workspaceKey !== undefined && body.workspaceKey !== this._draftSpread.workspaceKey(org.id)) {
      throw new ForbiddenException('Switch to the workspace that opened this draft selection.');
    }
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
