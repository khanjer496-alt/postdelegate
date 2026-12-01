import { IsString, IsUrl, MaxLength } from 'class-validator';

export class ProductBriefFromLinkDto {
  @IsString()
  @MaxLength(2048)
  @IsUrl({
    protocols: ['http', 'https'],
    require_protocol: true,
    require_tld: false,
    disallow_auth: true,
  })
  url: string;
}
