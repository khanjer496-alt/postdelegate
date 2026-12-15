import {
  ACTIVATION_REPLY_TO,
  TRIAL_ONBOARDING_FROM,
  TrialOnboardingService,
  activationEmail,
  trialOnboardingEmail,
} from '@gitroom/nestjs-libraries/database/prisma/trial-onboarding/trial.onboarding.service';

jest.mock('@gitroom/nestjs-libraries/integrations/integration.manager', () => ({
  IntegrationManager: class {},
}));
const manager = { getMessagingOnlyIntegrations: () => ['inbox'] };
const HOUR = 60 * 60 * 1000;
const now = new Date(TRIAL_ONBOARDING_FROM.getTime() + 30 * 24 * HOUR);

describe('trialOnboardingEmail', () => {
  it('points to the connectors, approvals and Settings > AI on day 3', () => {
    const { subject, html } = trialOnboardingEmail(
      { step: 'day_3', channels: 2, agentApproval: true },
      'Acme',
      'https://app.test'
    );
    expect(subject).toBe('Let Claude or ChatGPT draft a week of posts');
    expect(html).toContain('https://postdelegate.com/docs/mcp/claude');
    expect(html).toContain('https://postdelegate.com/docs/mcp/chatgpt');
    expect(html).toContain('plans that support custom connectors');
    expect(html).toContain('https://postdelegate.com/docs/approvals');
    expect(html).toContain('https://app.test/settings?tab=ai');
    expect(html).toContain('Nothing goes out without you');
    expect(html).not.toContain('connect a channel');
  });

  it('only promises approval when the workspace requires it', () => {
    const { html } = trialOnboardingEmail(
      { step: 'day_3', channels: 2, agentApproval: false },
      'Acme'
    );
    expect(html).not.toContain('Nothing goes out without you');
    expect(html).toContain('Require approval for AI-created posts');
  });

  it('asks for a channel first on day 3 when there is none', () => {
    const { html } = trialOnboardingEmail(
      { step: 'day_3', channels: 0, agentApproval: true },
      'Acme',
      'https://app.test'
    );
    expect(html.indexOf('connect a channel')).toBeLessThan(
      html.indexOf('Claude')
    );
    expect(html).toContain('https://app.test/launches?onboarding=true');
  });

  it('never says Postiz or open source', () => {
    const all = [
      activationEmail({ kind: 'connect_channel', trialStarted: false }, 'A'),
      activationEmail({ kind: 'connect_channel', trialStarted: true }, 'A'),
      activationEmail({ kind: 'first_post' }, 'A'),
      trialOnboardingEmail(
        { step: 'day_3', channels: 0, agentApproval: false },
        'A'
      ),
      trialOnboardingEmail(
        { step: 'day_3', channels: 1, agentApproval: true },
        'A'
      ),
    ];
    for (const { subject, html } of all) {
      expect(`${subject} ${html}`).not.toMatch(/postiz|open source/i);
    }
  });
});

describe('TrialOnboardingService.sendDueEmails', () => {
  const trial = (orgId: string) => ({
    id: `sub-${orgId}`,
    organizationId: orgId,
    organization: { name: 'Acme' },
  });

  const make = () => {
    const repo = {
      getTrials: jest.fn().mockResolvedValue([]),
      getRecipients: jest.fn(async (orgId: string) => [
        { user: { email: `${orgId}@test.com` } },
        // one person who is an admin through two logins
        { user: { email: `${orgId}@test.com` } },
      ]),
      countChannels: jest.fn().mockResolvedValue(0),
      countPosts: jest.fn().mockResolvedValue(0),
      getAgentApproval: jest
        .fn()
        .mockResolvedValue({ requireAgentApproval: true }),
      claimSend: jest.fn().mockResolvedValue(true),
    };
    const email = {
      hasProvider: jest.fn().mockReturnValue(true),
      sendEmail: jest.fn(),
    };
    const service = new TrialOnboardingService(repo as any, email as any, manager as any);
    return { service, repo, email };
  };

  it('looks for the day 3 step one day wide, from its hour into the trial', async () => {
    const { service, repo } = make();
    await service.sendDueEmails(now);

    // day 1 was replaced by the activation emails
    expect(repo.getTrials).toHaveBeenCalledTimes(1);
    const [day3] = repo.getTrials.mock.calls;
    expect(day3[0]).toBe('day_3');
    expect(day3[2].getTime()).toBe(now.getTime() - 72 * HOUR);
    expect(day3[1].getTime()).toBe(now.getTime() - 96 * HOUR);
  });

  it('never looks at trials that started before the series shipped', async () => {
    const { service, repo } = make();
    await service.sendDueEmails(
      new Date(TRIAL_ONBOARDING_FROM.getTime() + 78 * HOUR)
    );

    expect(repo.getTrials).toHaveBeenCalledTimes(1);
    const [step, from, to] = repo.getTrials.mock.calls[0];
    expect(step).toBe('day_3');
    expect(from.getTime()).toBe(TRIAL_ONBOARDING_FROM.getTime());
    expect(to.getTime()).toBe(TRIAL_ONBOARDING_FROM.getTime() + 6 * HOUR);
  });

  it('sends once per address to the workspaces it could claim', async () => {
    const { service, repo, email } = make();
    repo.getTrials.mockImplementation(async (step: string) =>
      step === 'day_3' ? [trial('a'), trial('b')] : []
    );
    repo.claimSend.mockImplementation(async (orgId: string) => orgId !== 'b');

    expect(await service.sendDueEmails(now)).toEqual({ checked: 2, sent: 1 });
    expect(email.sendEmail).toHaveBeenCalledTimes(1);
    expect(email.sendEmail.mock.calls[0][0]).toBe('a@test.com');
    expect(email.sendEmail.mock.calls[0][1]).toBe(
      'Let Claude or ChatGPT draft a week of posts'
    );
    expect(email.sendEmail.mock.calls[0][3]).toBe('bottom');
    expect(repo.claimSend).toHaveBeenCalledWith('a', 'day_3');
  });

  it('claims nothing when every admin switched the emails off', async () => {
    const { service, repo, email } = make();
    repo.getTrials.mockImplementation(async (step: string) =>
      step === 'day_3' ? [trial('a')] : []
    );
    repo.getRecipients.mockResolvedValue([]);

    await service.sendDueEmails(now);

    expect(repo.claimSend).not.toHaveBeenCalled();
    expect(email.sendEmail).not.toHaveBeenCalled();
  });

  it('keeps going after a failing workspace', async () => {
    const { service, repo, email } = make();
    repo.getTrials.mockImplementation(async (step: string) =>
      step === 'day_3' ? [trial('a'), trial('b')] : []
    );
    repo.getRecipients.mockImplementation(async (orgId: string) => {
      if (orgId === 'a') {
        throw new Error('db');
      }
      return [{ user: { email: 'b@test.com' } }];
    });
    const warn = jest
      .spyOn((service as any)._logger, 'warn')
      .mockImplementation(() => undefined);

    expect(await service.sendDueEmails(now)).toEqual({ checked: 2, sent: 1 });
    expect(email.sendEmail.mock.calls[0][1]).toBe(
      'Let Claude or ChatGPT draft a week of posts'
    );
    // the org and the error code, never an address
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('org=a step=day_3 code=Error')
    );
    expect(warn.mock.calls[0][0]).not.toContain('@');
  });

  it('reads the approval policy, a workspace without settings has none', async () => {
    const { service, repo, email } = make();
    repo.getTrials.mockImplementation(async (step: string) =>
      step === 'day_3' ? [trial('a')] : []
    );
    repo.countChannels.mockResolvedValue(1);
    repo.getAgentApproval.mockResolvedValue(null);

    await service.sendDueEmails(now);

    expect(repo.getAgentApproval).toHaveBeenCalledWith('a');
    expect(email.sendEmail.mock.calls[0][2]).toContain(
      'Require approval for AI-created posts'
    );
  });

  it('does nothing without an email provider or when switched off', async () => {
    const { service, repo, email } = make();
    email.hasProvider.mockReturnValue(false);
    expect(await service.sendDueEmails(now)).toEqual({ checked: 0, sent: 0 });

    email.hasProvider.mockReturnValue(true);
    process.env.TRIAL_ONBOARDING_EMAILS_DISABLED = 'true';
    try {
      expect(await service.sendDueEmails(now)).toEqual({ checked: 0, sent: 0 });
    } finally {
      delete process.env.TRIAL_ONBOARDING_EMAILS_DISABLED;
    }
    expect(repo.getTrials).not.toHaveBeenCalled();
  });
});

describe('activationEmail', () => {
  it('asks for a first channel, personally, and escapes the workspace', () => {
    const { subject, html } = activationEmail(
      { kind: 'connect_channel', trialStarted: true },
      'Acme <Team>',
      'https://app.test'
    );
    expect(subject).toBe('Connect your first channel');
    expect(html).toContain('Acme &lt;Team&gt;');
    expect(html).toContain('https://app.test/launches?onboarding=true');
    expect(html).toContain('Reply to this email');
    expect(html).toContain('Naser, PostDelegate');
    expect(html).not.toContain('pick a plan first');
  });

  it('says the plan picker starts the trial when it was not started', () => {
    const { html } = activationEmail(
      { kind: 'connect_channel', trialStarted: false },
      'Acme'
    );
    expect(html).toContain('pick a plan first');
    expect(html).toContain('no card is needed');
  });

  it('shows the three steps to a first post', () => {
    const { subject, html } = activationEmail(
      { kind: 'first_post' },
      'Acme',
      'https://app.test'
    );
    expect(subject).toBe('Schedule your first post');
    expect(html).toContain('<ol');
    expect(html.match(/<li /g)).toHaveLength(3);
    expect(html).toContain('Create Post');
    expect(html).toContain('Add to Calendar');
    expect(html).toContain('https://app.test/launches"');
    expect(html).toContain('Naser, PostDelegate');
  });

  it('reads without a workspace name', () => {
    const { html } = activationEmail({ kind: 'first_post' }, '');
    expect(html).toContain('your workspace');
  });
});

describe('TrialOnboardingService.sendActivationEmails', () => {
  const signup = (id: string, trialStarted = true) => ({
    id,
    name: `Org ${id}`,
    subscription: trialStarted ? { id: `sub-${id}` } : null,
  });
  const firstChannel = (orgId: string, at: Date) => ({
    organizationId: orgId,
    _min: { createdAt: at },
  });

  const make = () => {
    const repo = {
      getSignups: jest.fn().mockResolvedValue([]),
      getFirstChannels: jest.fn().mockResolvedValue([]),
      getRecipients: jest.fn(async (orgId: string) => [
        { user: { email: `${orgId}@test.com` } },
        { user: { email: `${orgId}@test.com` } },
      ]),
      countChannels: jest.fn().mockResolvedValue(0),
      countPosts: jest.fn().mockResolvedValue(0),
      getSent: jest.fn().mockResolvedValue(null),
      getOrganizationName: jest.fn(async (orgId: string) => ({
        name: `Org ${orgId}`,
      })),
      isInternal: jest.fn().mockResolvedValue(null),
      claimSend: jest.fn().mockResolvedValue(true),
    };
    const email = {
      hasProvider: jest.fn().mockReturnValue(true),
      sendEmail: jest.fn(),
    };
    const service = new TrialOnboardingService(repo as any, email as any, manager as any);
    return { service, repo, email };
  };

  afterEach(() => {
    delete process.env.ACTIVATION_EMAILS_DISABLED;
    delete process.env.TRIAL_ONBOARDING_EMAILS_DISABLED;
    delete process.env.MEASUREMENT_INTERNAL_ONLY;
  });

  it('looks one day wide, a day after signing up or the first channel', async () => {
    const { service, repo } = make();
    await service.sendActivationEmails(now);

    const [steps, from, to] = repo.getSignups.mock.calls[0];
    // a workspace that got the retired day 1 email is not asked again
    expect(steps).toEqual(['activation_channel', 'day_1']);
    expect(to.getTime()).toBe(now.getTime() - 24 * HOUR);
    expect(from.getTime()).toBe(now.getTime() - 48 * HOUR);

    const [postSteps, postFrom, postTo] = repo.getFirstChannels.mock.calls[0];
    expect(repo.getFirstChannels.mock.calls[0][5]).toEqual(['inbox']);
    expect(postSteps).toEqual(['activation_post']);
    expect(postTo.getTime()).toBe(now.getTime() - 24 * HOUR);
    expect(postFrom.getTime()).toBe(now.getTime() - 48 * HOUR);
  });

  it('asks a workspace without a channel to connect one, once per address, with replies to support', async () => {
    const { service, repo, email } = make();
    repo.getSignups.mockResolvedValue([signup('a', false), signup('b')]);
    repo.countChannels.mockImplementation(async (orgId: string) =>
      orgId === 'b' ? 1 : 0
    );

    expect(await service.sendActivationEmails(now)).toEqual({
      checked: 2,
      sent: 1,
    });
    expect(email.sendEmail).toHaveBeenCalledTimes(1);
    const [to, subject, html, addTo, replyTo] = email.sendEmail.mock.calls[0];
    expect(to).toBe('a@test.com');
    expect(subject).toBe('Connect your first channel');
    expect(html).toContain('pick a plan first');
    expect(addTo).toBe('bottom');
    expect(replyTo).toBe(ACTIVATION_REPLY_TO);
    expect(ACTIVATION_REPLY_TO).toBe('support@postdelegate.com');
    expect(repo.countChannels).toHaveBeenCalledWith('a', ['inbox']);
    expect(repo.claimSend).toHaveBeenCalledWith('a', 'activation_channel');
    expect(repo.claimSend).toHaveBeenCalledTimes(1);
  });

  it('shows a workspace with a channel and no post how to schedule one', async () => {
    const { service, repo, email } = make();
    const at = new Date(now.getTime() - 30 * HOUR);
    repo.getFirstChannels.mockResolvedValue([
      firstChannel('a', at),
      firstChannel('b', at),
    ]);
    repo.countPosts.mockImplementation(async (orgId: string) =>
      orgId === 'b' ? 3 : 0
    );

    expect(await service.sendActivationEmails(now)).toEqual({
      checked: 2,
      sent: 1,
    });
    expect(email.sendEmail).toHaveBeenCalledTimes(1);
    expect(email.sendEmail.mock.calls[0][1]).toBe('Schedule your first post');
    expect(email.sendEmail.mock.calls[0][2]).toContain('Org a');
    expect(repo.claimSend).toHaveBeenCalledWith('a', 'activation_post');
  });

  it('skips the first post email when the retired day 1 email already was it', async () => {
    const { service, repo, email } = make();
    const at = new Date(now.getTime() - 30 * HOUR);
    repo.getFirstChannels.mockResolvedValue([
      firstChannel('after', at),
      firstChannel('before', at),
    ]);
    repo.getSent.mockImplementation(async (orgId: string) => ({
      // sent after the channel: the first post variant; before: connect one
      createdAt: new Date(at.getTime() + (orgId === 'after' ? HOUR : -HOUR)),
    }));

    await service.sendActivationEmails(now);

    expect(repo.getSent).toHaveBeenCalledWith('after', 'day_1');
    expect(email.sendEmail).toHaveBeenCalledTimes(1);
    expect(email.sendEmail.mock.calls[0][0]).toBe('before@test.com');
  });

  it('sends nothing when the email was claimed already (a retry or a second run)', async () => {
    const { service, repo, email } = make();
    repo.getSignups.mockResolvedValue([signup('a')]);
    repo.getFirstChannels.mockResolvedValue([
      firstChannel('b', new Date(now.getTime() - 30 * HOUR)),
    ]);
    repo.claimSend.mockResolvedValue(false);

    expect(await service.sendActivationEmails(now)).toEqual({
      checked: 2,
      sent: 0,
    });
    expect(email.sendEmail).not.toHaveBeenCalled();
  });

  it('claims nothing when every admin switched the getting started emails off', async () => {
    const { service, repo, email } = make();
    repo.getSignups.mockResolvedValue([signup('a')]);
    repo.getRecipients.mockResolvedValue([]);

    await service.sendActivationEmails(now);

    expect(repo.claimSend).not.toHaveBeenCalled();
    expect(email.sendEmail).not.toHaveBeenCalled();
  });

  it('skips workspaces Measurement marked internal or test', async () => {
    const { service, repo, email } = make();
    repo.getSignups.mockResolvedValue([signup('a'), signup('b')]);
    repo.isInternal.mockImplementation(async (orgId: string) =>
      orgId === 'a' ? { key: 'event' } : null
    );

    await service.sendActivationEmails(now);

    expect(email.sendEmail).toHaveBeenCalledTimes(1);
    expect(email.sendEmail.mock.calls[0][0]).toBe('b@test.com');
    expect(repo.claimSend).not.toHaveBeenCalledWith('a', 'activation_channel');
  });

  it('pages on, from the last workspace of a full page', async () => {
    const { service, repo } = make();
    const full = Array.from({ length: 200 }, (_, i) =>
      signup(`o${String(i).padStart(3, '0')}`)
    );
    repo.getSignups
      .mockResolvedValueOnce(full)
      .mockResolvedValueOnce([signup('z')]);
    repo.countChannels.mockResolvedValue(1);

    expect((await service.sendActivationEmails(now)).checked).toBe(201);
    expect(repo.getSignups.mock.calls[1][3]).toBe('o199');
  });

  it('keeps going after a failing workspace', async () => {
    const { service, repo, email } = make();
    repo.getSignups.mockResolvedValue([signup('a'), signup('b')]);
    repo.countChannels.mockImplementation(async (orgId: string) => {
      if (orgId === 'a') {
        throw new Error('db');
      }
      return 0;
    });
    const warn = jest
      .spyOn((service as any)._logger, 'warn')
      .mockImplementation(() => undefined);

    expect((await service.sendActivationEmails(now)).sent).toBe(1);
    expect(email.sendEmail.mock.calls[0][0]).toBe('b@test.com');
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('org=a step=activation_channel code=Error')
    );
    expect(warn.mock.calls[0][0]).not.toContain('@');
  });

  it.each([
    ['ACTIVATION_EMAILS_DISABLED'],
    ['TRIAL_ONBOARDING_EMAILS_DISABLED'],
    ['MEASUREMENT_INTERNAL_ONLY'],
  ])('does nothing with %s=true', async (key) => {
    const { service, repo } = make();
    process.env[key] = 'true';

    expect(await service.sendActivationEmails(now)).toEqual({
      checked: 0,
      sent: 0,
    });
    expect(repo.getSignups).not.toHaveBeenCalled();
    expect(repo.getFirstChannels).not.toHaveBeenCalled();
  });

  it('does nothing without an email provider', async () => {
    const { service, repo, email } = make();
    email.hasProvider.mockReturnValue(false);

    expect(await service.sendActivationEmails(now)).toEqual({
      checked: 0,
      sent: 0,
    });
    expect(repo.getSignups).not.toHaveBeenCalled();
  });
});
