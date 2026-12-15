import { TrialOnboardingRepository } from '@gitroom/nestjs-libraries/database/prisma/trial-onboarding/trial.onboarding.repository';

describe('TrialOnboardingRepository activation filters', () => {
  const makeRepo = () => {
    const organization = { findMany: jest.fn().mockResolvedValue([]) };
    const integration = { groupBy: jest.fn().mockResolvedValue([]), count: jest.fn() };
    const userOrganization = { findMany: jest.fn().mockResolvedValue([]) };
    const repo = new TrialOnboardingRepository(
      {} as any,
      {} as any,
      { model: { userOrganization } } as any,
      { model: { integration } } as any,
      {} as any,
      {} as any,
      { model: { organization } } as any,
      {} as any
    );
    return { repo, organization, integration, userOrganization };
  };

  const from = new Date('2026-11-26T00:00:00.000Z');
  const to = new Date('2026-11-27T00:00:00.000Z');

  // in a trial or not started one yet; paying, lifetime, cancelled, ended
  // and our own workspaces are left out
  const expectActivationWorkspace = (where: any, steps: string[]) => {
    expect(where.deletedAt).toBeNull();
    expect(where.isTrailing).toBe(true);
    expect(where.users).toEqual({
      none: { user: { isSuperAdmin: true } },
    });
    expect(where.trialOnboardingEmails).toEqual({
      none: { step: { in: steps } },
    });
    expect(where.OR).toEqual([
      { allowTrial: true, subscription: { is: null } },
      {
        subscription: {
          is: { deletedAt: null, isLifetime: false, cancelAt: null },
        },
      },
    ]);
  };

  it('lists the signups of the window that did not get the steps', async () => {
    const { repo, organization } = makeRepo();
    await repo.getSignups(['activation_channel', 'day_1'], from, to, 'c1', 50);

    const args = organization.findMany.mock.calls[0][0];
    expectActivationWorkspace(args.where, ['activation_channel', 'day_1']);
    expect(args.where.createdAt).toEqual({ gte: from, lt: to });
    expect(args.where.id).toEqual({ gt: 'c1' });
    expect(args.orderBy).toEqual({ id: 'asc' });
    expect(args.take).toBe(50);
  });

  it('lists the workspaces whose first connected channel is in the window', async () => {
    const { repo, integration } = makeRepo();
    await repo.getFirstChannels(['activation_post'], from, to, undefined, 50, ['inbox']);
    await repo.countChannels('org', ['inbox']);
    expect(integration.count.mock.calls[0][0].where).toMatchObject({
      organizationId: 'org',
      providerIdentifier: { notIn: ['inbox'] },
    });

    const args = integration.groupBy.mock.calls[0][0];
    expect(args.by).toEqual(['organizationId']);
    // connected channels only, like the channel counts
    expect(args.where).toMatchObject({
      deletedAt: null,
      disabled: false,
      inBetweenSteps: false,
      providerIdentifier: { notIn: ['inbox'] },
    });
    expect(args.where.createdAt).toEqual({ lt: to });
    expect(args.where.organizationId).toBeUndefined();
    expectActivationWorkspace(args.where.organization, ['activation_post']);
    expect(args.having).toEqual({
      createdAt: { _min: { gte: from, lt: to } },
    });
  });

  it('sends only to admins who kept the getting started emails on', async () => {
    const { repo, userOrganization } = makeRepo();
    await repo.getRecipients('org');

    const { where } = userOrganization.findMany.mock.calls[0][0];
    expect(where.disabled).toBe(false);
    expect(where.user).toMatchObject({ sendOnboardingEmails: true });
  });
});
