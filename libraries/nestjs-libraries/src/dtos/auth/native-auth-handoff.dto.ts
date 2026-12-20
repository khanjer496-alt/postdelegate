import { IsString, Length, Matches } from 'class-validator';
import { NATIVE_PROOF } from '@gitroom/helpers/utils/native.auth';

export class AuthorizeNativeDto {
  @IsString()
  @Matches(NATIVE_PROOF)
  challenge: string;

  @IsString()
  @Matches(NATIVE_PROOF)
  state: string;

  @IsString()
  @Length(1, 128)
  accountId: string;
}

export class ExchangeNativeDto {
  @IsString()
  @Matches(NATIVE_PROOF)
  code: string;

  @IsString()
  @Matches(NATIVE_PROOF)
  state: string;

  @IsString()
  @Matches(NATIVE_PROOF)
  verifier: string;
}
