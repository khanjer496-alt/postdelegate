import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Param,
  Patch,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { User } from '@prisma/client';
import { ContentReportService } from '@gitroom/nestjs-libraries/database/prisma/content-reports/content.report.service';
import {
  ListContentReportsDto,
  UpdateContentReportStatusDto,
} from '@gitroom/nestjs-libraries/dtos/content-reports/content.report.dto';
import { GetUserFromRequest } from '@gitroom/nestjs-libraries/user/user.from.request';

@ApiTags('Admin')
@Controller('/admin/content-reports')
export class AdminContentReportsController {
  constructor(private _reports: ContentReportService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  list(@GetUserFromRequest() user: User, @Query() query: ListContentReportsDto) {
    this.assertSuperAdmin(user);
    return this._reports.list(query.page);
  }

  @Patch('/:id')
  updateStatus(
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Body() body: UpdateContentReportStatusDto
  ) {
    this.assertSuperAdmin(user);
    return this._reports.updateStatus(id, body.status);
  }

  private assertSuperAdmin(user: User) {
    if (!user?.isSuperAdmin) {
      throw new ForbiddenException();
    }
  }
}
