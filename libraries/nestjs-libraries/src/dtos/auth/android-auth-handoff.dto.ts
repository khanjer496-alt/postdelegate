import { IsString, Length, Matches } from 'class-validator';

const proofPattern = /^[A-Za-z0-9_-]{43}$/;

export class AuthorizeAndroidDto {
  @IsString()
  @Matches(proofPattern)
  challenge: string;

  @IsString()
  @Matches(proofPattern)
  state: string;

  @IsString()
  @Length(1, 128)
  accountId: string;
}

export class ExchangeAndroidDto {
  @IsString()
  @Matches(proofPattern)
  code: string;

  @IsString()
  @Matches(proofPattern)
  state: string;

  @IsString()
  @Matches(proofPattern)
  verifier: string;
}
