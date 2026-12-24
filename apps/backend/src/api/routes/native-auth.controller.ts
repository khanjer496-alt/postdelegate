import {
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Header,
  HttpCode,
  Post,
  Req,
  Res,
  UnauthorizedException,
  UnsupportedMediaTypeException,
  UseGuards,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { NativeAuthHandoffService } from '@gitroom/backend/services/auth/native-auth-handoff.service';
import { getSessionUser } from '@gitroom/backend/services/auth/auth.middleware';
import { getAuthCookieOptions } from '@gitroom/helpers/subdomain/subdomain.management';
import {
  CLIENT_HEADER,
  NATIVE_CLIENT,
  NativePlatform,
} from '@gitroom/helpers/utils/native.auth';
import { UsersService } from '@gitroom/nestjs-libraries/database/prisma/users/users.service';
import {
  AuthorizeNativeDto,
  ExchangeNativeDto,
} from '@gitroom/nestjs-libraries/dtos/auth/native-auth-handoff.dto';
import { ThrottlerRealIpGuard } from '@gitroom/nestjs-libraries/throttler/throttler.provider';

const MINUTE = 60_000;
const AUTH_COOKIE_MAX_AGE = 365 * 24 * 60 * 60 * 1000;

@UseGuards(ThrottlerRealIpGuard)
abstract class NativeAuthController {
  protected abstract readonly platform: NativePlatform;

  constructor(
    private readonly handoff: NativeAuthHandoffService,
    private readonly users: UsersService
  ) {}

  @Post('/authorize')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 10, ttl: MINUTE } })
  async authorize(@Req() request: Request, @Body() body: AuthorizeNativeDto) {
    this.assertJson(request);
    if (!this.isFrontendOrigin(request.get('origin'))) {
      throw new ForbiddenException();
    }

    const session = request.cookies?.auth;
    if (typeof session !== 'string') {
      throw new UnauthorizedException();
    }
    const user = await getSessionUser(this.users, session);
    if (!user) {
      throw new UnauthorizedException();
    }
    if (user.id !== body.accountId) {
      throw new ConflictException(
        'The signed-in account changed. Review it and try again.'
      );
    }
    return { code: await this.handoff.issue(this.platform, session, body) };
  }

  @Post('/exchange')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 10, ttl: MINUTE } })
  async exchange(
    @Req() request: Request,
    @Body() body: ExchangeNativeDto,
    @Res({ passthrough: true }) response: Response
  ) {
    this.assertJson(request);
    if (request.get(CLIENT_HEADER) !== NATIVE_CLIENT[this.platform]) {
      throw new ForbiddenException();
    }

    const session = await this.handoff.consume(this.platform, body);
    if (!session || !(await getSessionUser(this.users, session))) {
      throw new UnauthorizedException('App sign-in is invalid or expired');
    }

    response.cookie('auth', session, {
      ...getAuthCookieOptions(),
      secure: true,
      httpOnly: true,
      maxAge: AUTH_COOKIE_MAX_AGE,
    });
    return {};
  }

  private assertJson(request: Request) {
    if (!request.is('application/json')) {
      throw new UnsupportedMediaTypeException();
    }
  }

  private isFrontendOrigin(origin?: string) {
    try {
      const frontend = new URL(process.env.FRONTEND_URL || '');
      return frontend.protocol === 'https:' && origin === frontend.origin;
    } catch {
      return false;
    }
  }
}

@ApiTags('Auth')
@Controller('/auth/android')
export class AndroidAuthController extends NativeAuthController {
  protected readonly platform = 'android';
}

@ApiTags('Auth')
@Controller('/auth/ios')
export class IOSAuthController extends NativeAuthController {
  protected readonly platform = 'ios';
}
