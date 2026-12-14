import { IsIn, IsOptional } from 'class-validator';

export class DeletePostDto {
  // also delete the published post on the network, when its channel can
  // (PD_FF_ENGAGEMENT)
  @IsOptional()
  @IsIn(['true', 'false'])
  onPlatform?: 'true' | 'false';
}
