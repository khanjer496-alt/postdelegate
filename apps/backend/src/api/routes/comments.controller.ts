import {
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Organization } from '@prisma/client';
import {
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { CheckPolicies } from '@gitroom/backend/services/auth/permissions/permissions.ability';
import {
  AuthorizationActions,
  Sections,
} from '@gitroom/backend/services/auth/permissions/permission.exception.class';
import {
  commentsEnabled,
  CommentsService,
  engagementEnabled,
} from '@gitroom/nestjs-libraries/database/prisma/comments/comments.service';

class CommentReplyDto {
  @IsString()
  @MinLength(1)
  @MaxLength(2200)
  message: string;
}

class CommentHideDto {
  @IsBoolean()
  hidden: boolean;
}

class CommentRuleDto {
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  keyword: string;

  @IsString()
  @MinLength(1)
  @MaxLength(2200)
  reply: string;
}

class CommentRuleActiveDto {
  @IsBoolean()
  active: boolean;
}

class EngagementSearchDto {
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  q: string;

  // top (most popular first, the default) or recent
  @IsOptional()
  @IsIn(['top', 'recent'])
  sort?: 'top' | 'recent';

  // keyword (the default) or topic (a tag)
  @IsOptional()
  @IsIn(['keyword', 'topic'])
  mode?: 'keyword' | 'topic';
}

class EngagementReplyDto {
  @IsString()
  @MinLength(1)
  @MaxLength(2200)
  message: string;
}

// The comments view of a channel and its keyword auto-replies
// (PD_FF_COMMENTS). Every call is scoped to the caller's organization.
@ApiTags('Comments')
@Controller('/comments')
export class CommentsController {
  constructor(private _commentsService: CommentsService) {}

  private check() {
    if (!commentsEnabled()) {
      throw new NotFoundException();
    }
  }

  @Get('/channels')
  channels(@GetOrgFromRequest() org: Organization) {
    this.check();
    return this._commentsService.channels(org.id);
  }

  // Mentions and public search (PD_FF_ENGAGEMENT), its own flag so it can be
  // turned on without the comments view
  private checkEngagement() {
    if (!engagementEnabled()) {
      throw new NotFoundException();
    }
  }

  @Get('/engagement/channels')
  engagementChannels(@GetOrgFromRequest() org: Organization) {
    this.checkEngagement();
    return this._commentsService.engagementChannels(org.id);
  }

  @Get('/engagement/:integration/mentions')
  mentions(
    @GetOrgFromRequest() org: Organization,
    @Param('integration') integration: string
  ) {
    this.checkEngagement();
    return this._commentsService.mentions(org.id, integration);
  }

  @Get('/engagement/:integration/search')
  search(
    @GetOrgFromRequest() org: Organization,
    @Param('integration') integration: string,
    @Query() query: EngagementSearchDto
  ) {
    this.checkEngagement();
    return this._commentsService.search(org.id, integration, {
      query: query.q,
      recent: query.sort === 'recent',
      topic: query.mode === 'topic',
    });
  }

  @Post('/engagement/:integration/posts/:post/reply')
  @CheckPolicies([AuthorizationActions.Create, Sections.ADMIN])
  replyToPost(
    @GetOrgFromRequest() org: Organization,
    @Param('integration') integration: string,
    @Param('post') post: string,
    @Body() body: EngagementReplyDto
  ) {
    this.checkEngagement();
    return this._commentsService.replyToPost(
      org.id,
      integration,
      post,
      body.message
    );
  }

  @Get('/:integration/posts')
  posts(
    @GetOrgFromRequest() org: Organization,
    @Param('integration') integration: string
  ) {
    this.check();
    return this._commentsService.posts(org.id, integration);
  }

  @Get('/:integration/posts/:post')
  comments(
    @GetOrgFromRequest() org: Organization,
    @Param('integration') integration: string,
    @Param('post') post: string
  ) {
    this.check();
    return this._commentsService.comments(org.id, integration, post);
  }

  @Post('/:integration/comments/:comment/reply')
  // replying, hiding, deleting and auto-replies speak for the brand: admins only
  @CheckPolicies([AuthorizationActions.Create, Sections.ADMIN])
  reply(
    @GetOrgFromRequest() org: Organization,
    @Param('integration') integration: string,
    @Param('comment') comment: string,
    @Body() body: CommentReplyDto
  ) {
    this.check();
    return this._commentsService.reply(org.id, integration, comment, body.message);
  }

  @Put('/:integration/comments/:comment/hide')
  @CheckPolicies([AuthorizationActions.Create, Sections.ADMIN])
  hide(
    @GetOrgFromRequest() org: Organization,
    @Param('integration') integration: string,
    @Param('comment') comment: string,
    @Body() body: CommentHideDto
  ) {
    this.check();
    return this._commentsService.hide(org.id, integration, comment, body.hidden);
  }

  @Delete('/:integration/comments/:comment')
  @CheckPolicies([AuthorizationActions.Create, Sections.ADMIN])
  remove(
    @GetOrgFromRequest() org: Organization,
    @Param('integration') integration: string,
    @Param('comment') comment: string
  ) {
    this.check();
    return this._commentsService.remove(org.id, integration, comment);
  }

  @Post('/:integration/posts/:post/rules')
  @CheckPolicies([AuthorizationActions.Create, Sections.ADMIN])
  createRule(
    @GetOrgFromRequest() org: Organization,
    @Param('integration') integration: string,
    @Param('post') post: string,
    @Body() body: CommentRuleDto
  ) {
    this.check();
    return this._commentsService.createRule(org.id, integration, post, body);
  }

  @Put('/rules/:id')
  @CheckPolicies([AuthorizationActions.Create, Sections.ADMIN])
  setRuleActive(
    @GetOrgFromRequest() org: Organization,
    @Param('id') id: string,
    @Body() body: CommentRuleActiveDto
  ) {
    this.check();
    return this._commentsService.setRuleActive(org.id, id, body.active);
  }

  @Delete('/rules/:id')
  @CheckPolicies([AuthorizationActions.Create, Sections.ADMIN])
  deleteRule(
    @GetOrgFromRequest() org: Organization,
    @Param('id') id: string
  ) {
    this.check();
    return this._commentsService.deleteRule(org.id, id);
  }
}
