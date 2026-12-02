import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Request } from 'express';
import { isAndroidAppRequest } from '@gitroom/helpers/utils/android.twa';

@Injectable()
export class WebAffiliatesGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    return !isAndroidAppRequest(context.switchToHttp().getRequest<Request>());
  }
}
