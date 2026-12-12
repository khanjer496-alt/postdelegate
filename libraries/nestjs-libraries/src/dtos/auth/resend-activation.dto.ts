import { IsDefined, IsEmail, IsString } from 'class-validator';

import { ActivationContext } from './create.org.user.dto';

export class ResendActivationDto extends ActivationContext {
  @IsString()
  @IsDefined()
  @IsEmail()
  email: string;
}

