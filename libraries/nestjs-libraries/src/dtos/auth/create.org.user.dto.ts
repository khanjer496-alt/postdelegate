import {
  IsDefined,
  IsEmail,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  ValidateBy,
  ValidateIf,
} from 'class-validator';
import { Provider } from '@prisma/client';
import { Exclude, Transform } from 'class-transformer';
import { parseReferralCode } from '@gitroom/helpers/affiliate/affiliate.cookie';

// Applies only when setting a password. Sign-in keeps accepting existing
// passwords. Check common sequences locally, never send a password off-site.
export const PASSWORD_LENGTH = 'Use 15–64 characters.';
export const PASSWORD_COMMON = 'Choose a less common password.';
const passwordError = (value: unknown) => {
  // Count Unicode code points rather than UTF-16 code units.
  if (typeof value !== 'string' || value.length > 128) return PASSWORD_LENGTH;
  const length = Array.from(value).length;
  if (length < 15 || length > 64) return PASSWORD_LENGTH;
  const lower = value.trim().toLowerCase();
  if (
    !lower ||
    /^(.)\1+$/u.test(lower) ||
    /^(?:password|letmein|qwerty|postdelegate|iloveyou|welcome|admin|1234567890|123456789|abc123)[0-9!@#$%_.-]*$/.test(
      lower
    ) ||
    [
      'passwordpassword',
      'qwertyuiopasdfgh',
      'qwertyuiopasdfghjkl',
      'abcdefghijklmnopqrstuvwxyz',
    ].includes(lower)
  ) {
    return PASSWORD_COMMON;
  }
};

export const NewPassword = () =>
  ValidateBy({
    name: 'newPassword',
    validator: {
      validate: (value) => !passwordError(value),
      defaultMessage: (args) => passwordError(args?.value) || PASSWORD_LENGTH,
    },
  });

export class ActivationContext {
  // Set only by the controller, never from registration form fields.
  @Exclude()
  iosNative?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  billingReturn?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2)
  language?: string;
}

export class CreateOrgUserDto extends ActivationContext {
  @NewPassword()
  @ValidateIf((o) => o.provider === 'LOCAL' || !o.providerToken)
  password: string;

  @IsString()
  @IsDefined()
  provider: Provider;

  @IsString()
  @IsDefined()
  @ValidateIf((o) => !o.password)
  providerToken: string;

  @IsEmail()
  @IsDefined()
  @ValidateIf((o) => o.provider === 'LOCAL' || !o.providerToken)
  email: string;

  @IsString()
  @IsDefined()
  @MinLength(3)
  @MaxLength(128)
  company: string;

  @Transform(({ value }) =>
    typeof value === 'string' && value.length <= 2500 ? value : undefined
  )
  @IsOptional()
  @IsString()
  acquisition?: string;

  datafast_visitor_id: string;

  // the ?ref= code of the sign-up page, sent when the visitor did not allow
  // the referral cookie. A malformed value is dropped here, never refused, so
  // it can't fail the sign-up
  @Transform(({ value }) =>
    typeof value === 'string' ? parseReferralCode(value) : undefined
  )
  @IsOptional()
  @IsString()
  ref?: string;
}
