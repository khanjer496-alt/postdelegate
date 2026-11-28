import {
  Equals,
  IsEmail,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';

// The public "notify me when it's live" form. The network is checked against
// the networks that are not offered yet by the service.
export class JoinWaitlistDto {
  @IsString()
  @MaxLength(254)
  @IsEmail()
  email: string;

  @IsString()
  @MaxLength(60)
  @Matches(/^[a-z0-9-]+$/i)
  network: string;

  // the form shows the consent line next to the button
  @Equals(true)
  consent: boolean;

  // where the form was, e.g. "platforms" or "pricing", for counting only
  @IsOptional()
  @IsString()
  @MaxLength(40)
  @Matches(/^[a-z0-9_-]*$/i)
  source?: string;
}
