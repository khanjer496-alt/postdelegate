import {
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Post,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Organization } from '@prisma/client';
import { IsIn, IsString, MaxLength, MinLength } from 'class-validator';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { CheckPolicies } from '@gitroom/backend/services/auth/permissions/permissions.ability';
import {
  AuthorizationActions,
  Sections,
} from '@gitroom/backend/services/auth/permissions/permission.exception.class';
import {
  MESSAGE_MAX_CHARS,
  messagesEnabled,
  MessagesService,
} from '@gitroom/nestjs-libraries/database/prisma/messages/messages.service';

class MessageSendDto {
  @IsString()
  @MinLength(1)
  // class-validator counts characters (code points); each platform's own
  // limit is checked by the service
  @MaxLength(MESSAGE_MAX_CHARS)
  message: string;
}

class MessageTemplateDto {
  @IsString()
  @MinLength(1)
  @MaxLength(512)
  name: string;

  @IsString()
  @MinLength(2)
  @MaxLength(10)
  language: string;

  @IsIn(['UTILITY', 'MARKETING'])
  category: 'UTILITY' | 'MARKETING';

  @IsString()
  @MinLength(1)
  @MaxLength(1024)
  body: string;
}

class MessageTemplateSendDto {
  // a phone number with its country code, or the id of a conversation
  @IsString()
  @MinLength(1)
  @MaxLength(512)
  to: string;

  @IsString()
  @MinLength(1)
  @MaxLength(512)
  name: string;

  @IsString()
  @MinLength(2)
  @MaxLength(10)
  language: string;
}

// The Messages inbox of a channel's direct messages (PD_FF_MESSAGES). Every
// call is scoped to the caller's organization. Direct messages are private
// conversations with customers, so reading them is admin-only too.
@ApiTags('Messages')
@Controller('/messages')
export class MessagesController {
  constructor(private _messagesService: MessagesService) {}

  private check() {
    if (!messagesEnabled()) {
      throw new NotFoundException();
    }
  }

  @Get('/channels')
  @CheckPolicies([AuthorizationActions.Read, Sections.ADMIN])
  channels(@GetOrgFromRequest() org: Organization) {
    this.check();
    return this._messagesService.channels(org.id);
  }

  @Get('/:integration/conversations')
  @CheckPolicies([AuthorizationActions.Read, Sections.ADMIN])
  conversations(
    @GetOrgFromRequest() org: Organization,
    @Param('integration') integration: string
  ) {
    this.check();
    return this._messagesService.conversations(org.id, integration);
  }

  @Get('/:integration/conversations/:conversation')
  @CheckPolicies([AuthorizationActions.Read, Sections.ADMIN])
  messages(
    @GetOrgFromRequest() org: Organization,
    @Param('integration') integration: string,
    @Param('conversation') conversation: string
  ) {
    this.check();
    return this._messagesService.messages(org.id, integration, conversation);
  }

  // the channel's message templates (WhatsApp) and their review status
  @Get('/:integration/templates')
  @CheckPolicies([AuthorizationActions.Read, Sections.ADMIN])
  templates(
    @GetOrgFromRequest() org: Organization,
    @Param('integration') integration: string
  ) {
    this.check();
    return this._messagesService.templates(org.id, integration);
  }

  @Post('/:integration/templates')
  @CheckPolicies([AuthorizationActions.Create, Sections.ADMIN])
  createTemplate(
    @GetOrgFromRequest() org: Organization,
    @Param('integration') integration: string,
    @Body() body: MessageTemplateDto
  ) {
    this.check();
    return this._messagesService.createTemplate(org.id, integration, body);
  }

  // one approved template to one person, never a list of recipients
  @Post('/:integration/templates/send')
  @CheckPolicies([AuthorizationActions.Create, Sections.ADMIN])
  sendTemplate(
    @GetOrgFromRequest() org: Organization,
    @Param('integration') integration: string,
    @Body() body: MessageTemplateSendDto
  ) {
    this.check();
    return this._messagesService.sendTemplate(org.id, integration, body);
  }

  @Post('/:integration/conversations/:conversation')
  // a message speaks for the brand: admins only, like comment replies
  @CheckPolicies([AuthorizationActions.Create, Sections.ADMIN])
  send(
    @GetOrgFromRequest() org: Organization,
    @Param('integration') integration: string,
    @Param('conversation') conversation: string,
    @Body() body: MessageSendDto
  ) {
    this.check();
    return this._messagesService.send(
      org.id,
      integration,
      conversation,
      body.message
    );
  }
}

// the controllers the API registers: none while the flag is off, so every
// inbox route is a 404 before any permission check
export const messagesControllers = () =>
  messagesEnabled() ? [MessagesController] : [];
