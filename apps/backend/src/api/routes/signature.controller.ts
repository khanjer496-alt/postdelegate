import { Body, Controller, Delete, Get, Param, Post, Put } from '@nestjs/common';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { Organization, SignatureType } from '@prisma/client';
import { ApiTags } from '@nestjs/swagger';
import { SignatureService } from '@gitroom/nestjs-libraries/database/prisma/signatures/signature.service';
import { SignatureDto } from '@gitroom/nestjs-libraries/dtos/signature/signature.dto';
import {
  TikTokFormatGenerateDto,
  TikTokFormatPreviewDto,
} from '@gitroom/nestjs-libraries/dtos/signature/tiktok.format.dto';
import { TikTokFormatService } from '@gitroom/nestjs-libraries/openai/tiktok.format.service';
import { CheckPolicies } from '@gitroom/backend/services/auth/permissions/permissions.ability';
import {
  AuthorizationActions,
  Sections,
} from '@gitroom/backend/services/auth/permissions/permission.exception.class';

@ApiTags('Signatures')
@Controller('/signatures')
export class SignatureController {
  constructor(
    private readonly signatureService: SignatureService,
    private readonly tikTokFormatService: TikTokFormatService
  ) {}

  @Get('/')
  async getSignatures(@GetOrgFromRequest() org: Organization) {
    return this.signatureService.getSignaturesByOrgId(org.id);
  }

  @Get('/templates')
  async getTemplates(@GetOrgFromRequest() org: Organization) {
    return this.signatureService.getSignaturesByOrgId(
      org.id,
      SignatureType.TEMPLATE
    );
  }

  @Post('/templates/tiktok/preview')
  previewTikTok(@Body() body: TikTokFormatPreviewDto) {
    return this.tikTokFormatService.preview(body.url);
  }

  @Post('/templates/tiktok/generate')
  @CheckPolicies([AuthorizationActions.Create, Sections.AI])
  generateTikTokFormat(
    @GetOrgFromRequest() org: Organization,
    @Body() body: TikTokFormatGenerateDto
  ) {
    return this.tikTokFormatService.generate(org.id, body.caption);
  }

  @Get('/default')
  async getDefaultSignature(@GetOrgFromRequest() org: Organization) {
    return (await this.signatureService.getDefaultSignature(org.id)) || {};
  }

  @Post('/')
  async createSignature(
    @GetOrgFromRequest() org: Organization,
    @Body() body: SignatureDto
  ) {
    return this.signatureService.createOrUpdateSignature(org.id, body);
  }

  @Delete('/:id')
  async deleteSignature(
    @GetOrgFromRequest() org: Organization,
    @Param('id') id: string
  ) {
    return this.signatureService.deleteSignature(org.id, id);
  }

  @Put('/:id')
  async updateSignature(
    @Param('id') id: string,
    @GetOrgFromRequest() org: Organization,
    @Body() body: SignatureDto
  ) {
    return this.signatureService.createOrUpdateSignature(org.id, body, id);
  }
}
