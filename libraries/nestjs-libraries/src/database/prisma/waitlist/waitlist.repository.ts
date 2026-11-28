import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';

@Injectable()
export class WaitlistRepository {
  constructor(private _networkWaitlist: PrismaRepository<'networkWaitlist'>) {}

  // Joining again keeps the first row as it was (its consent time and source)
  async join(email: string, network: string, source: string) {
    try {
      await this._networkWaitlist.model.networkWaitlist.upsert({
        where: {
          email_network: {
            email,
            network,
          },
        },
        create: {
          email,
          network,
          source,
        },
        update: {},
        select: {
          id: true,
        },
      });
    } catch (err) {
      // two submits at once: the other one created the row
      if (
        !(
          err instanceof Prisma.PrismaClientKnownRequestError &&
          err.code === 'P2002'
        )
      ) {
        throw err;
      }
    }
  }

  // people still waiting, per network
  countWaiting() {
    return this._networkWaitlist.model.networkWaitlist.groupBy({
      by: ['network'],
      where: {
        notifiedAt: null,
      },
      _count: {
        _all: true,
      },
    });
  }
}
