import { Body, Controller, Param, Post, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { ContentReportService } from '@gitroom/nestjs-libraries/database/prisma/content-reports/content.report.service';
import { CreatePreviewReportDto } from '@gitroom/nestjs-libraries/dtos/content-reports/content.report.dto';
import { ThrottlerRealIpGuard } from '@gitroom/nestjs-libraries/throttler/throttler.provider';

@ApiTags('Public')
@Controller('/public/posts')
export class PublicContentReportsController {
  constructor(private _reports: ContentReportService) {}

  @UseGuards(ThrottlerRealIpGuard)
  @Throttle({ default: { limit: 10, ttl: 10 * 60 * 1000 } })
  @Post('/:id/reports')
  report(@Param('id') id: string, @Body() body: CreatePreviewReportDto) {
    return this._reports.reportPreview(id, body);
  }
}
