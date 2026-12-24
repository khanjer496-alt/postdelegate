import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  Equals,
  IsArray,
  IsOptional,
  IsBoolean,
  IsDateString,
  ValidateIf,
  IsIn,
  IsInt,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import {
  AD_OBJECTIVES,
  AdObjective,
  SPECIAL_AD_CATEGORIES,
  SpecialAdCategory,
} from '@gitroom/nestjs-libraries/integrations/social/social.integrations.interface';

export const MAX_BOOST_DAYS = 30;
export const MAX_BOOST_COUNTRIES = 25;
// keeps the total (daily x days) inside a 32-bit integer
export const MAX_DAILY_BUDGET = Math.floor(2147483647 / MAX_BOOST_DAYS);

// A boost the customer confirmed (PD_FF_ADS). Amounts are in the minor unit
// of the ad account's currency. currency and totalBudget repeat what the
// confirmation showed, the boost is refused when they no longer match.
export class BoostPostDto {
  // made when the confirmation opens: a double click or a retried request
  // sends the same key and never creates a second campaign
  @IsString()
  @Matches(/^[A-Za-z0-9-]{16,64}$/)
  idempotencyKey: string;

  @IsString()
  @MinLength(1)
  @MaxLength(100)
  postId: string;

  @IsString()
  @MinLength(1)
  @MaxLength(512)
  releaseId: string;

  @IsDateString()
  postVersion: string;

  @IsString()
  @MinLength(1)
  @MaxLength(64)
  adAccountId: string;

  @IsString()
  @MinLength(1)
  @MaxLength(64)
  adsIntegrationId: string;

  @Matches(/^[a-f0-9]{64}$/)
  linkVersion: string;

  @Equals(true)
  confirmed: boolean;

  @IsIn(AD_OBJECTIVES)
  objective: AdObjective;

  @IsInt()
  @Min(1)
  @Max(MAX_DAILY_BUDGET)
  dailyBudget: number;

  @IsInt()
  @Min(1)
  @Max(MAX_BOOST_DAYS)
  days: number;

  @IsInt()
  @Min(1)
  @Max(MAX_DAILY_BUDGET * MAX_BOOST_DAYS)
  totalBudget: number;

  @IsString()
  @Matches(/^[A-Z]{3}$/)
  currency: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_BOOST_COUNTRIES)
  @ArrayUnique()
  @Matches(/^[A-Z]{2}$/, { each: true })
  countries: string[];

  // empty when the ad is about none of them
  @IsArray()
  @ArrayMaxSize(SPECIAL_AD_CATEGORIES.length)
  @ArrayUnique()
  @IsIn(SPECIAL_AD_CATEGORIES, { each: true })
  specialAdCategories: SpecialAdCategory[];
}

export class AdAccountSelectDto {
  @Matches(/^[a-f0-9]{64}$/)
  accountVersion: string;

  // the channel the ads run through (the ads connection the account came from)
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  adsIntegrationId: string;

  @IsString()
  @MinLength(1)
  @MaxLength(64)
  adAccountId: string;

  // the admin confirms the Facebook user who connected the ads connection
  // agreed to their ad account being used here
  @Equals(true)
  ownerConsent: boolean;

  // who the ads benefit and who pays for them, sent for EU countries
  // (Digital Services Act); the account's defaults or the channel name
  // when left out
  @IsOptional()
  @IsString()
  @MaxLength(100)
  beneficiary?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  payor?: string;
}

export class AdStatusDto {
  @IsBoolean()
  active: boolean;

  // A pause never requires a current quote or a healthy connection.
  @ValidateIf((body) => body.active)
  @Equals(true)
  confirmed?: boolean;

  @ValidateIf((body) => body.active)
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  adAccountId?: string;

  @ValidateIf((body) => body.active)
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  adsIntegrationId?: string;

  @ValidateIf((body) => body.active)
  @Matches(/^[A-Z]{3}$/)
  currency?: string;

  @ValidateIf((body) => body.active)
  @IsInt()
  @Min(1)
  @Max(MAX_DAILY_BUDGET * MAX_BOOST_DAYS)
  maxTotal?: number;

  @ValidateIf((body) => body.active)
  @IsDateString()
  version?: string;
}
