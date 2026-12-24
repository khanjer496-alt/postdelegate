import {
  PrismaRepository,
  PrismaTransaction,
} from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { createHash } from 'crypto';
import { Prisma, Provider, Role } from '@prisma/client';
import { IosErasureRequest, iosTombstone } from '../erasure/ios-request';
import { AuthService } from '@gitroom/helpers/auth/auth.service';
import { UserDetailDto } from '@gitroom/nestjs-libraries/dtos/users/user.details.dto';
import { EmailNotificationsDto } from '@gitroom/nestjs-libraries/dtos/users/email-notifications.dto';
import { TimezoneDto } from '@gitroom/nestjs-libraries/dtos/users/timezone.dto';
import { makeId } from '@gitroom/nestjs-libraries/services/make.is';

const hash = (value: string) => createHash('md5').update(value).digest('hex');

// Even a disabled teammate counts as another person. Only an active co-owner
// can take over. Non-owned workspaces are never part of the erasure scope.
async function iosScope(tx: Prisma.TransactionClient, userId: string, workspaceId: string) {
  const memberships = await tx.userOrganization.findMany({
    where: { userId, organization: { deletedAt: null } },
    select: {
      role: true, disabled: true, organizationId: true,
      organization: { select: {
        name: true, paymentId: true, subscription: { select: {
          id: true, provider: true, identifier: true, subscriptionTier: true, period: true,
        } },
        users: { select: {
          userId: true, role: true, disabled: true, user: { select: { deletedAt: true } },
        } },
      } },
    },
    orderBy: { organizationId: 'asc' },
  });
  if (!memberships.some(m => m.organizationId === workspaceId && !m.disabled)) {
    throw new ConflictException({ code: 'WORKSPACE_CHANGED' });
  }
  const ownedIds: string[] = [];
  const billing = createHash('sha256');
  const sharedWorkspaces: string[] = [];
  let hasSubscription = false;
  for (const { role, organizationId, organization, disabled } of memberships) {
    if (role !== Role.SUPERADMIN) continue;
    const others = organization.users.filter(m => m.userId !== userId);
    if (others.some(m => m.role === Role.SUPERADMIN && !m.disabled && !m.user.deletedAt)) continue;
    if (others.length || disabled) {
      sharedWorkspaces.push(organization.name.split('###')[0]);
      continue;
    }
    ownedIds.push(organizationId);
    billing.update(JSON.stringify([organizationId, organization.paymentId, organization.subscription]));
    if (organization.subscription) hasSubscription = true;
  }
  return {
    ownedIds,
    billingScope: billing.digest('hex'),
    info: { hasSubscription, hasAdditionalMembers: sharedWorkspaces.length > 0, sharedWorkspaces },
  };
}

@Injectable()
export class UsersRepository {
  constructor(
    private _user: PrismaRepository<'user'>,
    private _media: PrismaRepository<'media'>,
    private _transaction: PrismaTransaction
  ) {}

  async switchUserCredentials(currentUserId: string, targetUserId: string) {
    const current = await this._user.model.user.findUnique({
      where: { id: currentUserId },
    });
    const target = await this._user.model.user.findUnique({
      where: { id: targetUserId },
    });

    if (!current || !target) {
      throw new Error('User not found');
    }

    const currentCredentials = {
      email: current.email,
      password: current.password,
      providerName: current.providerName,
      providerId: current.providerId,
      account: current.account,
      connectedAccount: current.connectedAccount,
      activated: current.activated,
    };
    const targetCredentials = {
      email: target.email,
      password: target.password,
      providerName: target.providerName,
      providerId: target.providerId,
      account: target.account,
      connectedAccount: target.connectedAccount,
      activated: target.activated,
    };

    // (email, providerName) is unique and checked per-statement, so park the
    // current user on a throwaway email first, then fill each freed slot
    await this._transaction.model.$transaction([
      this._user.model.user.update({
        where: { id: current.id },
        data: { email: `switch-${makeId(10)}-${current.email}` },
      }),
      this._user.model.user.update({
        where: { id: target.id },
        data: currentCredentials,
      }),
      this._user.model.user.update({
        where: { id: current.id },
        data: targetCredentials,
      }),
    ]);

    return {
      kept: { id: current.id, email: targetCredentials.email },
      switched: { id: target.id, email: currentCredentials.email },
    };
  }

  getImpersonateUser(name: string) {
    return this._user.model.user.findMany({
      where: {
        deletedAt: null,
        OR: [
          {
            name: {
              contains: name,
            },
          },
          {
            email: {
              contains: name,
            },
          },
          {
            id: {
              contains: name,
            },
          },
        ],
      },
      select: {
        id: true,
        name: true,
        email: true,
      },
      take: 10,
    });
  }

  getUserById(id: string) {
    return this._user.model.user.findFirst({
      where: {
        id,
        deletedAt: null,
      },
    });
  }

  // Only a lastOnline older than `before`, or one still at the sign-up time
  // (`signUpUntil`), is written, so requests racing each other write it once
  updateLastOnline(id: string, before: Date, signUpUntil?: Date) {
    return this._user.model.user.updateMany({
      where: {
        id,
        OR: [
          { lastOnline: { lt: before } },
          ...(signUpUntil ? [{ lastOnline: { lte: signUpUntil } }] : []),
        ],
      },
      data: {
        lastOnline: new Date(),
      },
    });
  }

  getUserByEmail(email: string) {
    return this._user.model.user.findFirst({
      where: {
        email: {
          equals: email,
          mode: 'insensitive',
        },
        providerName: Provider.LOCAL,
        deletedAt: null,
      },
      include: {
        picture: {
          select: {
            id: true,
            path: true,
          },
        },
      },
    });
  }

  // an account of this email that signs in with a provider (Google, GitHub...)
  getProviderUserByEmail(email: string) {
    return this._user.model.user.findFirst({
      where: {
        email: {
          equals: email,
          mode: 'insensitive',
        },
        providerName: { not: Provider.LOCAL },
        deletedAt: null,
      },
      select: {
        id: true,
        email: true,
        providerName: true,
      },
    });
  }

  getUserWithActiveSubscriptionByEmail(email: string, excludeUserId: string) {
    return this._user.model.user.findFirst({
      where: {
        email,
        id: { not: excludeUserId },
        deletedAt: null,
        organizations: {
          some: {
            role: Role.SUPERADMIN,
            organization: {
              subscription: { is: { deletedAt: null } },
            },
          },
        },
      },
      select: { id: true, email: true, providerName: true },
    });
  }

  // A workspace stops allowing a trial once it had a trial or a plan, so an
  // owner email (also once deleted) that owns such a workspace already had one
  async getUserWithUsedTrialByOrg(organizationId: string) {
    const owners = await this._user.model.user.findMany({
      where: {
        organizations: {
          some: { organizationId, role: Role.SUPERADMIN },
        },
      },
      select: { email: true },
    });
    if (!owners.length) {
      return null;
    }

    return this._user.model.user.findFirst({
      where: {
        OR: owners.flatMap(({ email }) => [
          { email: { equals: email, mode: 'insensitive' as const } },
          { email: { startsWith: `deleted_${hash(email.toLowerCase())}_` } },
        ]),
        organizations: {
          some: {
            role: Role.SUPERADMIN,
            organization: { allowTrial: false },
          },
        },
      },
      select: { id: true },
    });
  }

  activateUser(id: string) {
    return this._user.model.user.update({
      where: {
        id,
      },
      data: {
        activated: true,
      },
    });
  }

  getUserByProvider(providerId: string, provider: Provider) {
    return this._user.model.user.findFirst({
      where: {
        providerId,
        providerName: provider,
        deletedAt: null,
      },
    });
  }

  getIosScope(userId: string, workspaceId: string) {
    return this._transaction.model.$transaction(tx => iosScope(tx, userId, workspaceId));
  }

  async deleteAccount(userId: string, ios?: {
    request: IosErasureRequest;
    retireChannels: (tx: Prisma.TransactionClient, orgId: string) => Promise<void>;
  }) {
    const user = await this._user.model.user.findUnique({
      where: {
        id: userId,
      },
    });

    if (!user || user.deletedAt) {
      if (ios) throw new ConflictException({ code: 'WORKSPACE_CHANGED' });
      return;
    }

    // Hash the identifying fields instead of removing the row, the random
    // suffix keeps [email, providerName] unique if the same email is deleted
    // more than once
    return this._transaction.model.$transaction(async (tx) => {
      if (ios) {
        const request = ios.request;
        // Match the exact staged account and revalidate memberships after
        // external billing and provider calls. The FK row locks also fence
        // concurrent additions until private workspaces are deactivated.
        await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`;
        if (request.ownedIds.length) {
          await tx.$queryRaw`SELECT id FROM "Organization" WHERE id IN (${Prisma.join(request.ownedIds)}) ORDER BY id FOR UPDATE`;
        }
        const scope = await iosScope(tx, userId, request.workspaceId);
        if (request.userId !== userId || scope.info.hasAdditionalMembers ||
            JSON.stringify(scope.ownedIds) !== JSON.stringify(request.ownedIds)) {
          throw new ConflictException({ code: 'WORKSPACE_CHANGED' });
        }
        for (const orgId of request.ownedIds) {
          await ios.retireChannels(tx, orgId);
          await tx.organization.update({
            where: { id: orgId, deletedAt: null },
            data: { deletedAt: new Date(), contentReports: { deleteMany: { organizationId: orgId } } },
          });
        }
        await tx.userOrganization.deleteMany({
          where: { userId, organizationId: { notIn: request.ownedIds }, organization: { deletedAt: null } },
        });
        await tx.oAuthAuthorization.deleteMany({ where: { userId } });
      }
      const deleted = await tx.user.update({
        where: {
          id: userId,
          ...(ios && { deletedAt: null, email: ios.request.email, pictureId: ios.request.pictureId, isSuperAdmin: false }),
        },
        data: {
          email: ios ? iosTombstone(ios.request) : `deleted_${hash(user.email.toLowerCase())}_${makeId(5)}`,
          ...(ios && { activated: false, sessionVersion: { increment: 1 } }),
          password: null,
          name: user.name ? hash(user.name) : null,
          lastName: user.lastName ? hash(user.lastName) : null,
          providerId: user.providerId ? hash(user.providerId) : null,
          bio: null,
          ip: null,
          agent: null,
          account: null,
          pictureId: null,
          deletedAt: new Date(),
        },
      });
      await tx.contentReport.updateMany({
        where: { reporterId: userId },
        data: { reporterId: null, details: null },
      });
      await tx.contentReport.updateMany({
        where: { targetUserId: userId },
        data: { targetUserId: null },
      });
      return deleted;
    }, ios ? { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 30000 } : undefined);
  }

  updatePassword(id: string, password: string) {
    return this._user.model.user.update({
      where: {
        id,
        providerName: Provider.LOCAL,
      },
      data: {
        password: AuthService.hashPassword(password),
      },
    });
  }

  changeAudienceSize(userId: string, audience: number) {
    return this._user.model.user.update({
      where: {
        id: userId,
      },
      data: {
        audience,
      },
    });
  }

  async getPersonal(userId: string) {
    const user = await this._user.model.user.findUnique({
      where: {
        id: userId,
      },
      select: {
        id: true,
        name: true,
        bio: true,
        picture: {
          select: {
            id: true,
            path: true,
          },
        },
      },
    });

    return user;
  }

  async changePersonal(userId: string, body: UserDetailDto) {
    // the picture must be a media of an organization the user belongs to; the
    // current one is sent back on every save and is left alone
    const current = body.picture
      ? await this._user.model.user.findUnique({
          where: {
            id: userId,
          },
          select: {
            pictureId: true,
          },
        })
      : null;

    if (body.picture && current?.pictureId !== body.picture.id) {
      const picture = await this._media.model.media.findFirst({
        where: {
          id: body.picture.id,
          deletedAt: null,
          organization: {
            users: {
              some: {
                userId,
                disabled: false,
              },
            },
          },
        },
        select: {
          id: true,
        },
      });

      if (!picture) {
        throw new BadRequestException('Picture not found');
      }
    }

    await this._user.model.user.update({
      where: {
        id: userId,
      },
      data: {
        name: body.fullname,
        bio: body.bio,
        picture: body.picture
          ? {
              connect: {
                id: body.picture.id,
              },
            }
          : {
              disconnect: true,
            },
      },
    });
  }

  async getEmailNotifications(userId: string) {
    return this._user.model.user.findUnique({
      where: {
        id: userId,
      },
      select: {
        sendSuccessEmails: true,
        sendFailureEmails: true,
        sendStreakEmails: true,
        sendOnboardingEmails: true,
      },
    });
  }

  async updateEmailNotifications(userId: string, body: EmailNotificationsDto) {
    await this._user.model.user.update({
      where: {
        id: userId,
      },
      data: {
        sendSuccessEmails: body.sendSuccessEmails,
        sendFailureEmails: body.sendFailureEmails,
        sendStreakEmails: body.sendStreakEmails,
        sendOnboardingEmails: body.sendOnboardingEmails,
      },
    });
  }

  // Invalidates every session this user has, including the one asking, by
  // moving the generation every issued session carries. Returns nothing: the
  // caller's own cookie is cleared by the controller.
  async signOutEverywhere(userId: string) {
    await this._user.model.user.update({
      where: {
        id: userId,
      },
      data: {
        sessionVersion: {
          increment: 1,
        },
      },
    });
  }

  async updateTimezone(userId: string, body: TimezoneDto) {
    await this._user.model.user.update({
      where: {
        id: userId,
      },
      data: {
        timezoneName: body.timezoneName || null,
      },
      select: {
        id: true,
      },
    });
  }
}
