import { IsIn, IsOptional } from 'class-validator';
import { Exclude, Transform } from 'class-transformer';

export class BillingSubscribeDto {
  // The controller reads this boolean separately. Never copy it into
  // subscription metadata when the provider spreads the transformed DTO.
  @Exclude({ toClassOnly: true })
  private declare skipTrial?: boolean;

  @IsIn(['MONTHLY', 'YEARLY'])
  period: 'MONTHLY' | 'YEARLY';

  @IsIn(['STANDARD', 'PRO', 'TEAM', 'ULTIMATE'])
  billing: 'STANDARD' | 'PRO' | 'TEAM' | 'ULTIMATE';

  @IsOptional()
  @IsIn(['slideshow-maker'])
  from?: 'slideshow-maker';

  utm: string;

  dub: string;

  datafast_session_id: string;
  datafast_visitor_id: string;

  // Facebook pixel cookies (_fbc / _fbp), saved on the subscription for the
  // trial and conversion events. A value that doesn't fit Stripe metadata
  // (500 chars) is dropped instead of failing the checkout.
  @Transform(({ value }) =>
    typeof value === 'string' && value.length <= 500 ? value : undefined
  )
  fbc: string;

  @Transform(({ value }) =>
    typeof value === 'string' && value.length <= 500 ? value : undefined
  )
  fbp: string;

  // The visitor id of our site analytics (Pulse), saved on the checkout and
  // the subscription so the revenue is credited to the visit. Anything but
  // the 32 lowercase hex characters Pulse makes is dropped instead of failing
  // the checkout.
  @Transform(({ value }) =>
    typeof value === 'string' && /^[0-9a-f]{32}$/.test(value)
      ? value
      : undefined
  )
  pulse_vid: string;
}
