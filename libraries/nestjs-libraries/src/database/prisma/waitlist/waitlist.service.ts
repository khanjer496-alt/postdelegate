import { BadRequestException, Injectable } from '@nestjs/common';
import { isEmail } from 'class-validator';
import { WaitlistRepository } from '@gitroom/nestjs-libraries/database/prisma/waitlist/waitlist.repository';
import { IntegrationManager } from '@gitroom/nestjs-libraries/integrations/integration.manager';
import { JoinWaitlistDto } from '@gitroom/nestjs-libraries/dtos/waitlist/join.waitlist.dto';

@Injectable()
export class WaitlistService {
  constructor(
    private _waitlistRepository: WaitlistRepository,
    private _integrationManager: IntegrationManager
  ) {}

  // The same answer for a new email, one already on the list and one that
  // has an account, so the form never tells who is signed up
  async join(body: JoinWaitlistDto) {
    const email = String(body.email || '')
      .trim()
      .toLowerCase();
    const network = String(body.network || '')
      .trim()
      .toLowerCase();

    // the DTO checks these too; repeated here for callers that skip the
    // ValidationPipe (tests, a future command), after trimming
    if (body.consent !== true) {
      throw new BadRequestException('Consent is required');
    }

    if (email.length > 254 || !isEmail(email)) {
      throw new BadRequestException('Invalid email');
    }

    if (!this._integrationManager.getWaitlistNetworks().includes(network)) {
      throw new BadRequestException('This network has no waitlist');
    }

    await this._waitlistRepository.join(
      email,
      network,
      String(body.source || '')
        .trim()
        .toLowerCase()
        .slice(0, 40)
    );

    return { ok: true };
  }

  // { instagram: 12, threads: 3 }, for the admin stats
  async countWaiting(): Promise<Record<string, number>> {
    const rows = await this._waitlistRepository.countWaiting();
    return Object.fromEntries(rows.map((row) => [row.network, row._count._all]));
  }
}
