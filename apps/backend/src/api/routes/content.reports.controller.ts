import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Organization, User } from '@prisma/client';
import { ContentReportService } from '@gitroom/nestjs-libraries/database/prisma/content-reports/content.report.service';
import { CreateContentReportDto } from '@gitroom/nestjs-libraries/dtos/content-reports/content.report.dto';
import { ThrottlerRealIpGuard } from '@gitroom/nestjs-libraries/throttler/throttler.provider';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { GetUserFromRequest } from '@gitroom/nestjs-libraries/user/user.from.request';

@ApiTags('Content reports')
@Controller('/content-reports')
export class ContentReportsController {
  constructor(private _reports: ContentReportService) {}

  @Get('/members')
  members(
    @GetOrgFromRequest() organization: Organization,
    @GetUserFromRequest() user: User
  ) {
    return this._reports.listOtherMembers(organization.id, user.id);
  }

  @UseGuards(ThrottlerRealIpGuard)
  @Throttle({ default: { limit: 20, ttl: 10 * 60 * 1000 } })
  @Post()
  report(
    @GetOrgFromRequest() organization: Organization,
    @GetUserFromRequest() user: User,
    @Body() body: CreateContentReportDto
  ) {
    return this._reports.reportWorkspace(organization.id, user.id, body);
  }
}
