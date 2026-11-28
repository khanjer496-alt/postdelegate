import {
  Body,
  Controller,
  Headers,
  HttpCode,
  Post,
  UnsupportedMediaTypeException,
  UseGuards,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { ThrottlerRealIpGuard } from '@gitroom/nestjs-libraries/throttler/throttler.provider';
import { WaitlistService } from '@gitroom/nestjs-libraries/database/prisma/waitlist/waitlist.service';
import { JoinWaitlistDto } from '@gitroom/nestjs-libraries/dtos/waitlist/join.waitlist.dto';

@ApiTags('Public')
@Controller('/public/waitlist')
export class PublicWaitlistController {
  constructor(private _waitlistService: WaitlistService) {}

  // No auth, posted by the marketing site's "notify me when it's live" form.
  // JSON only: a JSON post from another site needs a CORS preflight, which
  // only the WAITLIST_ORIGINS pass (main.ts), so other sites can not sign
  // their visitors up from their browsers.
  @UseGuards(ThrottlerRealIpGuard)
  @Throttle({ default: { limit: 10, ttl: 3600000 } })
  @HttpCode(200)
  @Post('/')
  join(
    @Headers('content-type') contentType: string | undefined,
    @Body() body: JoinWaitlistDto
  ) {
    if (!/^application\/json\b/i.test(String(contentType || ''))) {
      throw new UnsupportedMediaTypeException();
    }

    return this._waitlistService.join(body);
  }
}
