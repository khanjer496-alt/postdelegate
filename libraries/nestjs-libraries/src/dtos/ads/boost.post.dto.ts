import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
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

  @IsIn(AD_OBJECTIVES)
  objective: AdObjective;

  @IsInt()
  @Min(1)
  dailyBudget: number;

  @IsInt()
  @Min(1)
  @Max(MAX_BOOST_DAYS)
  days: number;

  @IsInt()
  @Min(1)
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
  @ArrayUnique()
  @IsIn(SPECIAL_AD_CATEGORIES, { each: true })
  specialAdCategories: SpecialAdCategory[];
}

export class AdAccountSelectDto {
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  adAccountId: string;
}

export class AdStatusDto {
  @IsBoolean()
  active: boolean;
}
