jest.mock('nestjs-temporal-core', () => ({ TemporalService: class {} }));
jest.mock('@gitroom/nestjs-libraries/integrations/integration.manager', () => ({ IntegrationManager: class {} }));
jest.mock('@gitroom/nestjs-libraries/integrations/refresh.integration.service', () => ({ RefreshIntegrationService: class {} }));
jest.mock('@gitroom/nestjs-libraries/database/prisma/integrations/integration.service', () => ({ IntegrationService: class {} }));

import {
  CommentsService,
  matchingRule,
} from '@gitroom/nestjs-libraries/database/prisma/comments/comments.service';
import {
  MissingPermission,
  PlatformLimit,
} from '@gitroom/nestjs-libraries/integrations/social.abstract';

const ruleCreated = new Date('2026-11-26T09:00:00.000Z');
const now = new Date('2026-11-26T09:01:00.000Z').getTime();
beforeEach(() => {
  jest.spyOn(Date, 'now').mockReturnValue(now);
});
afterEach(() => {
  jest.restoreAllMocks();
});
const rule = (over: any = {}) => ({
  id: 'rule-1',
  organizationId: 'org-1',
  integrationId: 'int-1',
  postId: 'media-1',
  keyword: 'Price',
  reply: 'Sent you the price list!',
  active: true,
  createdAt: ruleCreated,
  ...over,
});
const comment = (over: any = {}) => ({
  id: 'c-1',
  text: 'what is the PRICE?',
  username: 'fan',
  createdAt: '2026-11-26T09:00:30+0000',
  hidden: false,
  own: false,
  replies: [],
  ...over,
});

const setup = (comments: any[] = [comment()], rules: any[] = [rule()]) => {
  const provider = {
    commentPosts: jest.fn().mockResolvedValue([]),
    postComments: jest.fn().mockResolvedValue(comments),
    replyToComment: jest.fn().mockResolvedValue({ id: 'reply-1' }),
    hideComment: jest.fn().mockResolvedValue(undefined),
    deleteComment: jest.fn().mockResolvedValue(undefined),
  };
  const integration = {
    id: 'int-1',
    organizationId: 'org-1',
    internalId: 'ig-1',
    token: 'token',
    type: 'social',
    providerIdentifier: 'instagram-standalone',
    // the expiry check uses dayjs(), which reads the real clock, not the Date.now mock
    tokenExpiration: new Date(new Date().getTime() + 86400000),
    deletedAt: null,
    disabled: false,
    inBetweenSteps: false,
    refreshNeeded: false,
  };
  let claims = 0;
  const repository = {
    activeRules: jest.fn().mockResolvedValue(rules),
    rules: jest.fn().mockResolvedValue(rules),
    answered: jest.fn().mockResolvedValue([]),
    claim: jest.fn().mockImplementation(async () => ({ id: `claim-${++claims}` })),
    finish: jest.fn().mockResolvedValue(undefined),
    createRule: jest.fn().mockImplementation(async (org: string, data: any) => ({ id: 'rule-new', organizationId: org, ...data })),
    updateRule: jest.fn().mockResolvedValue({ count: 1 }),
    getRule: jest.fn().mockResolvedValue(rule()),
    deleteRule: jest.fn().mockResolvedValue({ count: 1 }),
    activeRuleChannels: jest.fn().mockResolvedValue([{ integrationId: 'int-1' }]),
  };
  const integrationService = {
    getIntegrationById: jest.fn().mockResolvedValue(integration),
    getIntegrationsList: jest.fn().mockResolvedValue([integration]),
  };
  const manager = { getSocialIntegration: jest.fn().mockReturnValue(provider) };
  const refresh = { refresh: jest.fn() };
  const start = jest.fn().mockResolvedValue({});
  const temporal = { client: { getRawClient: () => ({ workflow: { start } }) } };
  const service = new CommentsService(
    repository as any,
    integrationService as any,
    manager as any,
    refresh as any,
    temporal as any
  );
  return { service, provider, repository, integrationService, refresh, start };
};

describe('matchingRule', () => {
  it('matches the keyword anywhere in the comment, ignoring case', () => {
    expect(matchingRule([rule()], 'media-1', comment())?.id).toBe('rule-1');
    expect(matchingRule([rule()], 'media-1', comment({ text: 'nice' }))).toBeUndefined();
  });
  it('only answers comments on the rule post', () => {
    expect(matchingRule([rule()], 'media-2', comment())).toBeUndefined();
  });
  it('never answers the channel own comments', () => {
    expect(matchingRule([rule()], 'media-1', comment({ own: true }))).toBeUndefined();
  });
  it('leaves comments written before the rule existed alone', () => {
    expect(
      matchingRule([rule()], 'media-1', comment({ createdAt: '2026-11-26T08:59:59+0000' }))
    ).toBeUndefined();
    // Instagram timestamps have no milliseconds: the same second still counts
    expect(
      matchingRule(
        [rule({ createdAt: new Date('2026-11-26T09:00:00.700Z') })],
        'media-1',
        comment({ createdAt: '2026-11-26T09:00:00+0000' })
      )?.id
    ).toBe('rule-1');
  });
  it('only counts comments written after the rule was last turned on', () => {
    const resumed = rule({ activeSince: new Date('2026-11-26T09:00:45.000Z') });
    expect(matchingRule([resumed], 'media-1', comment())).toBeUndefined();
    expect(
      matchingRule([resumed], 'media-1', comment({ createdAt: '2026-11-26T09:00:50+0000' }))?.id
    ).toBe('rule-1');
  });
  it('never answers comments older than an hour', () => {
    expect(
      matchingRule([rule()], 'media-1', comment(), now + 61 * 60 * 1000)
    ).toBeUndefined();
  });
  it('skips inactive and blank keyword rules', () => {
    expect(matchingRule([rule({ active: false })], 'media-1', comment())).toBeUndefined();
    expect(matchingRule([rule({ keyword: '  ' })], 'media-1', comment())).toBeUndefined();
  });
});

describe('CommentsService auto-replies', () => {
  const flag = process.env.PD_FF_COMMENTS;
  beforeEach(() => {
    process.env.PD_FF_COMMENTS = 'on';
  });
  afterAll(() => {
    process.env.PD_FF_COMMENTS = flag;
  });

  it('stops the poller when the comments flag is off', async () => {
    const { service, provider } = setup();
    process.env.PD_FF_COMMENTS = 'off';
    expect(await service.runRules('int-1')).toBe(false);
    expect(provider.postComments).not.toHaveBeenCalled();
  });

  it('keeps polling when a token refresh fails, it may be a passing outage', async () => {
    const { service, integrationService, refresh, provider } = setup();
    integrationService.getIntegrationById.mockResolvedValue({
      ...(await integrationService.getIntegrationById()),
      tokenExpiration: new Date(now - 1000),
    });
    refresh.refresh.mockResolvedValue(false);
    expect(await service.runRules('int-1')).toBe(true);
    expect(provider.postComments).not.toHaveBeenCalled();
  });

  it('stops polling once the token has been expired for a day', async () => {
    const { service, integrationService, refresh } = setup();
    integrationService.getIntegrationById.mockResolvedValue({
      ...(await integrationService.getIntegrationById()),
      tokenExpiration: new Date(now - 25 * 60 * 60 * 1000),
    });
    refresh.refresh.mockResolvedValue(false);
    expect(await service.runRules('int-1')).toBe(false);
  });

  it('hides channels whose provider lacks the comments permission', async () => {
    const { service, provider } = setup();
    (provider as any).commentsAvailable = false;
    expect(await service.channels('org-1')).toEqual([]);
    expect(await service.runRules('int-1')).toBe(false);
  });

  it('answers a new matching comment once, through the provider', async () => {
    const { service, provider, repository } = setup([
      comment(),
      comment({ id: 'c-2', text: 'love it' }),
      comment({ id: 'c-3', own: true, text: 'price is in bio' }),
    ]);

    expect(await service.runRules('int-1')).toBe(true);

    expect(provider.postComments).toHaveBeenCalledWith('ig-1', 'token', 'media-1');
    expect(repository.claim).toHaveBeenCalledTimes(1);
    expect(repository.claim).toHaveBeenCalledWith('org-1', 'int-1', 'rule-1', 'c-1');
    expect(provider.replyToComment).toHaveBeenCalledWith(
      'ig-1',
      'token',
      'c-1',
      'Sent you the price list!'
    );
    expect(repository.finish).toHaveBeenCalledWith('claim-1', 'replied', 'reply-1');
  });

  it('does not answer a comment another run already claimed', async () => {
    const { service, provider, repository } = setup();
    repository.claim.mockResolvedValue(null);

    await service.runRules('int-1');

    expect(provider.replyToComment).not.toHaveBeenCalled();
  });

  it('records a failed reply and keeps going', async () => {
    const { service, provider, repository } = setup([
      comment(),
      comment({ id: 'c-2', text: 'price?' }),
    ]);
    provider.replyToComment
      .mockRejectedValueOnce(new Error('rate limited'))
      .mockResolvedValueOnce({ id: 'reply-2' });
    jest.spyOn(console, 'error').mockImplementation(() => undefined);

    await service.runRules('int-1');

    expect(repository.finish).toHaveBeenCalledWith('claim-1', 'failed', null);
    expect(repository.finish).toHaveBeenCalledWith('claim-2', 'replied', 'reply-2');
  });

  it('records a reply that failed but went out anyway as replied', async () => {
    const { service, provider, repository } = setup();
    provider.replyToComment.mockRejectedValueOnce(new Error('socket hang up'));
    (provider as any).commentReply = jest.fn().mockResolvedValue({ id: 'reply-9' });
    jest.spyOn(console, 'error').mockImplementation(() => undefined);

    await service.runRules('int-1');

    expect((provider as any).commentReply).toHaveBeenCalledWith(
      'ig-1',
      'token',
      'c-1',
      'Sent you the price list!'
    );
    expect(provider.replyToComment).toHaveBeenCalledTimes(1);
    expect(repository.finish).toHaveBeenCalledWith('claim-1', 'replied', 'reply-9');
  });

  it('records a failed reply when the lookup finds nothing or fails', async () => {
    const { service, provider, repository } = setup([
      comment(),
      comment({ id: 'c-2', text: 'price?' }),
    ]);
    provider.replyToComment.mockRejectedValue(new Error('500'));
    (provider as any).commentReply = jest
      .fn()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('500'));
    jest.spyOn(console, 'error').mockImplementation(() => undefined);

    await service.runRules('int-1');

    expect(repository.finish).toHaveBeenCalledWith('claim-1', 'failed', null);
    expect(repository.finish).toHaveBeenCalledWith('claim-2', 'failed', null);
  });

  it('stops the poller when there is no active rule', async () => {
    const { service, provider } = setup([comment()], []);
    expect(await service.runRules('int-1')).toBe(false);
    expect(provider.postComments).not.toHaveBeenCalled();
  });

  it('stops the poller when the channel is gone or off', async () => {
    const { service, integrationService, provider } = setup();
    integrationService.getIntegrationById.mockResolvedValue({
      ...(await integrationService.getIntegrationById()),
      disabled: true,
    });
    expect(await service.runRules('int-1')).toBe(false);
    expect(provider.postComments).not.toHaveBeenCalled();
  });

  it('answers while the comments view reads a post', async () => {
    const { service, provider, repository } = setup();
    repository.answered.mockResolvedValue([{ commentId: 'c-1', status: 'replied' }]);

    const result = await service.comments('org-1', 'int-1', 'media-1');

    expect(provider.replyToComment).toHaveBeenCalledTimes(1);
    expect(result.comments[0].id).toBe('c-1');
    expect(result.rules).toHaveLength(1);
    expect(result.autoReplies).toEqual({ 'c-1': 'replied' });
  });
});

describe('CommentsService rules', () => {
  it('saves a rule and starts the channel poller fresh', async () => {
    const { service, repository, start } = setup();

    await service.createRule('org-1', 'int-1', 'media-1', {
      keyword: ' price ',
      reply: ' Sent! ',
    });

    expect(repository.createRule).toHaveBeenCalledWith('org-1', {
      integrationId: 'int-1',
      postId: 'media-1',
      keyword: 'price',
      reply: 'Sent!',
    });
    expect(start).toHaveBeenCalledWith(
      'commentRulesWorkflowV1',
      expect.objectContaining({
        workflowId: 'comment-rules-int-1',
        taskQueue: 'main',
        workflowIdConflictPolicy: 'TERMINATE_EXISTING',
        // saving a rule opens the 2 hour fast-polling window
        args: [{ integrationId: 'int-1', fastUntil: now + 2 * 60 * 60 * 1000 }],
      })
    );
  });

  it('rejects a rule on a channel without comment support', async () => {
    const { service, integrationService } = setup();
    integrationService.getIntegrationById.mockResolvedValue(null);
    await expect(
      service.createRule('org-1', 'int-1', 'media-1', { keyword: 'a', reply: 'b' })
    ).rejects.toThrow();
  });
});

describe('CommentsService turning a rule back on', () => {
  it('restarts the rule clock so it never answers the backlog', async () => {
    const { service, repository, start } = setup();
    await service.setRuleActive('org-1', 'rule-1', true);
    expect(repository.updateRule).toHaveBeenCalledWith('org-1', 'rule-1', {
      active: true,
      activeSince: new Date(now),
    });
    expect(start).toHaveBeenCalled();
  });
  it('leaves the clock alone when a rule is paused', async () => {
    const { service, repository } = setup();
    await service.setRuleActive('org-1', 'rule-1', false);
    expect(repository.updateRule).toHaveBeenCalledWith('org-1', 'rule-1', { active: false });
  });
});

describe('CommentsService restarting the pollers of a channel that is back', () => {
  const flag = process.env.PD_FF_COMMENTS;
  beforeEach(() => {
    process.env.PD_FF_COMMENTS = 'optin';
  });
  afterAll(() => {
    process.env.PD_FF_COMMENTS = flag;
  });

  it('starts each channel with an active rule, keeping a poller that still runs', async () => {
    const { service, repository, start } = setup();
    repository.activeRuleChannels.mockResolvedValue([
      { integrationId: 'int-1' },
      { integrationId: 'int-2' },
    ]);

    await service.restartPollers('org-1');

    expect(repository.activeRuleChannels).toHaveBeenCalledWith('org-1', undefined);
    expect(start).toHaveBeenCalledTimes(2);
    expect(start).toHaveBeenCalledWith(
      'commentRulesWorkflowV1',
      expect.objectContaining({
        workflowId: 'comment-rules-int-2',
        taskQueue: 'main',
        // never a second poller, and never a restart of a running one
        workflowIdConflictPolicy: 'USE_EXISTING',
        // a reconnect is no rule change: no fast-polling window
        args: [{ integrationId: 'int-2', fastUntil: now }],
      })
    );
  });

  it('only looks at the channel that came back', async () => {
    const { service, repository, start } = setup();
    await service.restartPollers('org-1', 'int-1');
    expect(repository.activeRuleChannels).toHaveBeenCalledWith('org-1', 'int-1');
    expect(start).toHaveBeenCalledWith(
      'commentRulesWorkflowV1',
      expect.objectContaining({ workflowId: 'comment-rules-int-1' })
    );
  });

  it('starts nothing without an active rule or with the flag off', async () => {
    const { service, repository, start } = setup();
    repository.activeRuleChannels.mockResolvedValue([]);
    await service.restartPollers('org-1', 'int-1');
    expect(start).not.toHaveBeenCalled();

    process.env.PD_FF_COMMENTS = 'off';
    repository.activeRuleChannels.mockClear();
    await service.restartPollers('org-1', 'int-1');
    expect(repository.activeRuleChannels).not.toHaveBeenCalled();
  });

  it('never throws, it runs after the channel was saved', async () => {
    const { service, repository, start } = setup();
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    repository.activeRuleChannels.mockRejectedValueOnce(new Error('db'));
    await expect(service.restartPollers('org-1')).resolves.toBeUndefined();

    start.mockRejectedValueOnce(new Error('temporal down'));
    await expect(service.restartPollers('org-1')).resolves.toBeUndefined();
  });
});

describe('CommentsService mentions and public search (PD_FF_ENGAGEMENT)', () => {
  const found = {
    id: 'th-1',
    text: 'Loving @brand',
    username: 'fan',
    createdAt: '2026-11-26T09:00:00+0000',
    permalink: 'https://www.threads.com/@fan/post/abc',
  };
  const engagement = (over: any = {}) => {
    const context = setup();
    Object.assign(context.provider, {
      mentionPosts: jest.fn().mockResolvedValue([found]),
      searchPublicPosts: jest.fn().mockResolvedValue([found]),
      replyToPost: jest.fn().mockResolvedValue({ id: 'reply-9', url: 'https://www.threads.com/@brand/post/r9' }),
      searchLimitHint: '2,200 searches a day',
      maxLength: () => 500,
      ...over,
    });
    return context;
  };

  it('lists the channels that can read mentions or search, with what each can do', async () => {
    const { service } = engagement({ mentionsAvailable: false });
    expect(await service.engagementChannels('org-1')).toEqual([
      {
        id: 'int-1',
        name: undefined,
        picture: undefined,
        identifier: 'instagram-standalone',
        mentions: false,
        search: true,
        reply: true,
        replyMaxLength: 500,
        searchLimitHint: '2,200 searches a day',
      },
    ]);
  });

  it('lists no channel when the provider has neither or its permissions are not requested', async () => {
    const { service } = setup();
    expect(await service.engagementChannels('org-1')).toEqual([]);
    const off = engagement({ mentionsAvailable: false, searchAvailable: false });
    expect(await off.service.engagementChannels('org-1')).toEqual([]);
  });

  it('reads mentions and searches through the provider with the channel token', async () => {
    const { service, provider } = engagement();
    await expect(service.mentions('org-1', 'int-1')).resolves.toEqual([found]);
    expect((provider as any).mentionPosts).toHaveBeenCalledWith('ig-1', 'token', 25);

    await service.search('org-1', 'int-1', { query: '  coffee ', recent: true, topic: false });
    expect((provider as any).searchPublicPosts).toHaveBeenCalledWith(
      'ig-1',
      'token',
      { query: 'coffee', recent: true, topic: false },
      25
    );
    await expect(
      service.search('org-1', 'int-1', { query: '  ', recent: false, topic: false })
    ).rejects.toThrow('Write what to search for');
  });

  it('turns a missing permission into a reconnect message, a used quota into 429', async () => {
    const { service } = engagement({
      mentionPosts: jest
        .fn()
        .mockRejectedValue(new MissingPermission('Reconnect Threads to allow PostDelegate to read your mentions.')),
      searchPublicPosts: jest
        .fn()
        .mockRejectedValue(new PlatformLimit('Threads allows 2,200 searches a day')),
    });
    await expect(service.mentions('org-1', 'int-1')).rejects.toMatchObject({
      status: 409,
      message: 'Reconnect Threads to allow PostDelegate to read your mentions.',
    });
    await expect(
      service.search('org-1', 'int-1', { query: 'coffee', recent: false, topic: false })
    ).rejects.toMatchObject({ status: 429, message: 'Threads allows 2,200 searches a day' });
  });

  it('never shows one of our own errors to the customer', async () => {
    const { service } = engagement({
      mentionPosts: jest.fn().mockRejectedValue(new TypeError('x is undefined')),
    });
    await expect(service.mentions('org-1', 'int-1')).rejects.toMatchObject({
      status: 400,
      message: 'The platform did not answer. Try again in a moment.',
    });
  });

  it('replies to a found post as the channel', async () => {
    const { service, provider } = engagement();
    await expect(
      service.replyToPost('org-1', 'int-1', 'th-1', ' Thanks! ')
    ).resolves.toEqual({ id: 'reply-9', url: 'https://www.threads.com/@brand/post/r9' });
    expect((provider as any).replyToPost).toHaveBeenCalledWith('ig-1', 'token', 'th-1', 'Thanks!');
  });

  it.each([undefined, {}, { id: '' }])('does not confirm a reply without a receipt', async receipt => {
    const { service } = engagement({ replyToPost: jest.fn().mockResolvedValue(receipt) });
    await expect(service.replyToPost('org-1','int-1','th-1','Hi')).rejects.toMatchObject({status:504});
  });

  it('refuses a reply longer than the network allows', async () => {
    const { service, provider } = engagement();
    await expect(
      service.replyToPost('org-1', 'int-1', 'th-1', 'a'.repeat(501))
    ).rejects.toThrow('at most 500 characters');
    expect((provider as any).replyToPost).not.toHaveBeenCalled();
  });

  it('refuses a reply when the provider cannot reply to posts', async () => {
    const { service, provider } = engagement({ replyToPostAvailable: false });
    await expect(service.replyToPost('org-1', 'int-1', 'th-1', 'Hi')).rejects.toThrow('Not supported');
    expect((provider as any).replyToPost).not.toHaveBeenCalled();
  });

  it('finds no channel for another organization', async () => {
    const { service, integrationService } = engagement();
    integrationService.getIntegrationById.mockResolvedValue(null);
    await expect(service.mentions('org-2', 'int-1')).rejects.toThrow('Channel not found');
  });
});
