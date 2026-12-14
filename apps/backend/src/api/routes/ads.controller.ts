import {
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Post,
  Put,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Organization, User } from '@prisma/client';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { GetUserFromRequest } from '@gitroom/nestjs-libraries/user/user.from.request';
import { CheckPolicies } from '@gitroom/backend/services/auth/permissions/permissions.ability';
import {
  AuthorizationActions,
  Sections,
} from '@gitroom/backend/services/auth/permissions/permission.exception.class';
import {
  adsEnabled,
  AdsService,
} from '@gitroom/nestjs-libraries/database/prisma/ads/ads.service';
import {
  AdAccountSelectDto,
  AdStatusDto,
  BoostPostDto,
} from '@gitroom/nestjs-libraries/dtos/ads/boost.post.dto';

// Boosting published posts with the customer's own ad account (PD_FF_ADS).
// Every call is scoped to the caller's organization.
@ApiTags('Ads')
@Controller('/ads')
export class AdsController {
  constructor(private _adsService: AdsService) {}

  private check(org: Organization) {
    if (!adsEnabled(org.id)) {
      throw new NotFoundException();
    }
  }

  @Get('/channels')
  channels(@GetOrgFromRequest() org: Organization) {
    this.check(org);
    return this._adsService.channels(org.id);
  }

  // picking the ad account and boosting spend the customer's money: admins only
  @Get('/:integration/accounts')
  @CheckPolicies([AuthorizationActions.Create, Sections.ADMIN])
  accounts(
    @GetOrgFromRequest() org: Organization,
    @Param('integration') integration: string
  ) {
    this.check(org);
    return this._adsService.accounts(org.id, integration);
  }

  @Put('/:integration/account')
  @CheckPolicies([AuthorizationActions.Create, Sections.ADMIN])
  selectAccount(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('integration') integration: string,
    @Body() body: AdAccountSelectDto
  ) {
    this.check(org);
    return this._adsService.selectAccount(org.id, user.id, integration, body);
  }

  @Get('/:integration/posts')
  posts(
    @GetOrgFromRequest() org: Organization,
    @Param('integration') integration: string
  ) {
    this.check(org);
    return this._adsService.posts(org.id, integration);
  }

  @Get('/:integration/boosts')
  boosts(
    @GetOrgFromRequest() org: Organization,
    @Param('integration') integration: string
  ) {
    this.check(org);
    return this._adsService.boosts(org.id, integration);
  }

  // the boosts that may still spend on or through the channel, listed
  // before it is disconnected or deleted
  @Get('/:integration/live')
  live(
    @GetOrgFromRequest() org: Organization,
    @Param('integration') integration: string
  ) {
    this.check(org);
    return this._adsService.liveBoosts(org.id, integration);
  }

  @Post('/:integration/boosts')
  @CheckPolicies([AuthorizationActions.Create, Sections.ADMIN])
  boost(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('integration') integration: string,
    @Body() body: BoostPostDto
  ) {
    this.check(org);
    return this._adsService.boost(org.id, user.id, integration, body);
  }

  @Put('/boosts/:id/status')
  @CheckPolicies([AuthorizationActions.Create, Sections.ADMIN])
  setStatus(
    @GetOrgFromRequest() org: Organization,
    @Param('id') id: string,
    @Body() body: AdStatusDto
  ) {
    this.check(org);
    return this._adsService.setStatus(org.id, id, body.active);
  }

  // stops a boost left unfinished on the ad platform and frees its post
  @Post('/boosts/:id/discard')
  @CheckPolicies([AuthorizationActions.Create, Sections.ADMIN])
  discard(@GetOrgFromRequest() org: Organization, @Param('id') id: string) {
    this.check(org);
    return this._adsService.discard(org.id, id);
  }
}
