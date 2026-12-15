import {
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  Post,
  Query,
  RawBodyRequest,
  Req,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { json } from 'express';
import { MessagesService } from '@gitroom/nestjs-libraries/database/prisma/messages/messages.service';

export const MESSAGES_WEBHOOK_PATH = '/public/messages/webhook';

// The body parser main.ts mounts on MESSAGES_WEBHOOK_PATH: a messaging
// webhook (WhatsApp) can deliver a batch of updates, and its signature is
// checked over the raw body, kept like Nest's rawBody option
export const messagesWebhookBody = (req: any, res: any, next: any) =>
  json({
    limit: '2mb',
    verify: (request: any, _response: any, buffer: Buffer) => {
      request.rawBody = buffer;
    },
  })(req, res, next);

// No account: the webhook a messaging platform delivers direct messages to
// (WhatsApp, PD_FF_WHATSAPP), for providers whose messages can't be read back
// (messagesByWebhook). The provider verifies the URL (GET) and the signature
// of every delivery (POST, over the raw body); unknown providers are a 404.
@ApiTags('Public')
@Controller(MESSAGES_WEBHOOK_PATH)
export class PublicMessagesWebhookController {
  constructor(private _messagesService: MessagesService) {}

  @Get('/:provider')
  @Header('Content-Type', 'text/plain')
  @Header('Cache-Control', 'no-store')
  challenge(
    @Param('provider') provider: string,
    @Query() query: Record<string, string | undefined>
  ) {
    return this._messagesService.webhookChallenge(provider, query);
  }

  @Post('/:provider')
  @HttpCode(200)
  webhook(
    @Param('provider') provider: string,
    @Req() req: RawBodyRequest<Request>
  ) {
    return this._messagesService.webhook(
      provider,
      req.rawBody,
      // @ts-ignore
      req.headers
    );
  }
}
