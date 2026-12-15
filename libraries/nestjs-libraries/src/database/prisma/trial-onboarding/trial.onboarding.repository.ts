import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { Injectable } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { CHANNEL_CONNECTED } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.state';

@Injectable()
export class TrialOnboardingRepository {
  constructor(
    private _subscription: PrismaRepository<'subscription'>,
    private _trialOnboardingEmail: PrismaRepository<'trialOnboardingEmail'>,
    private _userOrg: PrismaRepository<'userOrganization'>,
    private _integration: PrismaRepository<'integration'>,
    private _post: PrismaRepository<'post'>,
    private _approvalSettings: PrismaRepository<'approvalSettings'>,
    private _organization: PrismaRepository<'organization'>,
    private _measurementEvent: PrismaRepository<'measurementEvent'>
  ) {}

  // A workspace the activation emails are for: in its trial, or signed up
  // and not started it yet (no plan and the trial still allowed). One that
  // pays, has a lifetime plan, cancelled or ended its trial is not, and
  // neither is one a super admin belongs to (ours, like the staging ones).
  private activationWorkspace(steps: string[]): Prisma.OrganizationWhereInput {
    return {
      deletedAt: null,
      isTrailing: true,
      users: {
        none: {
          user: {
            isSuperAdmin: true,
          },
        },
      },
      trialOnboardingEmails: {
        none: {
          step: {
            in: steps,
          },
        },
      },
      OR: [
        {
          allowTrial: true,
          subscription: { is: null },
        },
        {
          subscription: {
            is: {
              deletedAt: null,
              isLifetime: false,
              cancelAt: null,
            },
          },
        },
      ],
    };
  }

  // The workspaces created in the window that didn't get any of `steps`, a
  // page at a time
  getSignups(
    steps: string[],
    from: Date,
    to: Date,
    cursor: string | undefined,
    take: number
  ) {
    return this._organization.model.organization.findMany({
      where: {
        ...this.activationWorkspace(steps),
        createdAt: {
          gte: from,
          lt: to,
        },
        ...(cursor ? { id: { gt: cursor } } : {}),
      },
      select: {
        id: true,
        name: true,
        subscription: {
          select: {
            id: true,
          },
        },
      },
      orderBy: {
        id: 'asc',
      },
      take,
    });
  }

  // The workspaces whose first connected channel was connected in the window
  // and that didn't get any of `steps`, a page at a time
  getFirstChannels(
    steps: string[],
    from: Date,
    to: Date,
    cursor: string | undefined,
    take: number,
    messagingOnly: string[]
  ) {
    return this._integration.model.integration.groupBy({
      by: ['organizationId'],
      where: {
        ...CHANNEL_CONNECTED,
        providerIdentifier: { notIn: messagingOnly },
        // a workspace with a channel since `to` still has its first before it
        createdAt: {
          lt: to,
        },
        organization: this.activationWorkspace(steps),
        ...(cursor ? { organizationId: { gt: cursor } } : {}),
      },
      having: {
        createdAt: {
          _min: {
            gte: from,
            lt: to,
          },
        },
      },
      _min: {
        createdAt: true,
      },
      orderBy: {
        organizationId: 'asc',
      },
      take,
    });
  }

  getOrganizationName(orgId: string) {
    return this._organization.model.organization.findUnique({
      where: {
        id: orgId,
      },
      select: {
        name: true,
      },
    });
  }

  // when the workspace got a step, if it did
  getSent(orgId: string, step: string) {
    return this._trialOnboardingEmail.model.trialOnboardingEmail.findUnique({
      where: {
        organizationId_step: {
          organizationId: orgId,
          step,
        },
      },
      select: {
        createdAt: true,
      },
    });
  }

  // a workspace Measurement marked internal or test, like the owner alerts
  isInternal(orgId: string) {
    return this._measurementEvent.model.measurementEvent.findFirst({
      where: {
        organizationId: orgId,
        kind: 'acquisition',
        internalOrTest: true,
      },
      select: {
        key: true,
      },
    });
  }

  // The workspaces whose trial started in the window and that didn't get this
  // step yet, a page at a time. The subscription row is created when the trial
  // starts, and a workspace that pays, ends its trial or cancels it drops out.
  getTrials(
    step: string,
    from: Date,
    to: Date,
    cursor: string | undefined,
    take: number
  ) {
    return this._subscription.model.subscription.findMany({
      where: {
        deletedAt: null,
        isLifetime: false,
        cancelAt: null,
        createdAt: {
          gte: from,
          lt: to,
        },
        organization: {
          deletedAt: null,
          isTrailing: true,
          trialOnboardingEmails: {
            none: {
              step,
            },
          },
        },
        // a plain id comparison, as a claimed row drops out of this filter
        // and a cursor on it would skip the next one
        ...(cursor ? { id: { gt: cursor } } : {}),
      },
      select: {
        id: true,
        organizationId: true,
        organization: {
          select: {
            name: true,
          },
        },
      },
      orderBy: {
        id: 'asc',
      },
      take,
    });
  }

  // the admins who can act on the tips, like the billing emails, minus the
  // ones who switched the getting started emails off
  getRecipients(orgId: string) {
    return this._userOrg.model.userOrganization.findMany({
      where: {
        organizationId: orgId,
        disabled: false,
        role: {
          in: [Role.SUPERADMIN, Role.ADMIN],
        },
        user: {
          deletedAt: null,
          activated: true,
          sendOnboardingEmails: true,
        },
      },
      select: {
        user: {
          select: {
            email: true,
          },
        },
      },
    });
  }

  // channels that can publish: not removed, switched off or half connected
  countChannels(orgId: string, messagingOnly: string[]) {
    return this._integration.model.integration.count({
      where: {
        organizationId: orgId,
        ...CHANNEL_CONNECTED,
        providerIdentifier: { notIn: messagingOnly },
      },
    });
  }

  // whether posts from AI agents wait for approval; a workspace without a
  // settings row publishes them directly
  getAgentApproval(orgId: string) {
    return this._approvalSettings.model.approvalSettings.findUnique({
      where: {
        organizationId: orgId,
      },
      select: {
        requireAgentApproval: true,
      },
    });
  }

  countPosts(orgId: string) {
    return this._post.model.post.count({
      where: {
        organizationId: orgId,
        deletedAt: null,
      },
    });
  }

  // The unique (organization, step) row makes the claim atomic: a retried or
  // a concurrent run finds the step taken and sends nothing
  async claimSend(orgId: string, step: string) {
    try {
      await this._trialOnboardingEmail.model.trialOnboardingEmail.create({
        data: {
          organizationId: orgId,
          step,
        },
        select: {
          id: true,
        },
      });
      return true;
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        return false;
      }
      throw err;
    }
  }
}
