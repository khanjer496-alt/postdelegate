import { IsIn, IsOptional } from 'class-validator';
import { Exclude, Expose, Transform } from 'class-transformer';

// Optional attribution must fit Stripe metadata and be safe to URL-encode.
export const checkoutMetadataValue = (value: unknown) =>
  typeof value === 'string' &&
  value.length <= 500 &&
  !/[\uD800-\uDFFF]/u.test(value)
    ? value
    : undefined;

const attribution = ({ value }: { value: unknown }) =>
  checkoutMetadataValue(value);

// Providers spread this DTO into subscription metadata. Only accept named
// fields so a client can't replace the service that routes webhook events.
// The controller reads skipTrial separately.
@Exclude()
export class BillingSubscribeDto {
  @Expose()
  @IsIn(['MONTHLY', 'YEARLY'])
  period: 'MONTHLY' | 'YEARLY';

  @Expose()
  @IsIn(['STANDARD', 'PRO', 'TEAM', 'ULTIMATE'])
  billing: 'STANDARD' | 'PRO' | 'TEAM' | 'ULTIMATE';

  @Expose()
  @IsOptional()
  @IsIn(['slideshow-maker'])
  from?: 'slideshow-maker';

  @Expose()
  @Transform(attribution)
  utm: string;

  @Expose()
  @Transform(attribution)
  dub: string;

  @Expose()
  @Transform(attribution)
  datafast_session_id: string;

  @Expose()
  @Transform(attribution)
  datafast_visitor_id: string;

  @Expose()
  @Transform(attribution)
  fbc: string;

  @Expose()
  @Transform(attribution)
  fbp: string;

  // The visitor id of our site analytics (Pulse), saved on the checkout and
  // the subscription so the revenue is credited to the visit. Anything but
  // the 32 lowercase hex characters Pulse makes is dropped instead of failing
  // the checkout.
  @Expose()
  @Transform(({ value }) =>
    typeof value === 'string' && /^[0-9a-f]{32}$/.test(value)
      ? value
      : undefined
  )
  pulse_vid: string;
}
