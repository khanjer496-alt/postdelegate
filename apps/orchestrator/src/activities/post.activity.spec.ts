// the activity module pulls in temporal, every provider and the database
jest.mock('nestjs-temporal-core', () => ({
  Activity: () => () => undefined,
  ActivityMethod: () => () => undefined,
  TemporalService: class {},
}));
jest.mock('@gitroom/nestjs-libraries/database/prisma/posts/posts.service', () => ({ PostsService: class {} }));
jest.mock('@gitroom/nestjs-libraries/database/prisma/notifications/notification.service', () => ({ NotificationService: class {}, NotificationType: {} }));
jest.mock('@gitroom/nestjs-libraries/integrations/integration.manager', () => ({ IntegrationManager: class {} }));
jest.mock('@gitroom/nestjs-libraries/integrations/refresh.integration.service', () => ({ RefreshIntegrationService: class {} }));
jest.mock('@gitroom/nestjs-libraries/database/prisma/integrations/integration.service', () => ({ IntegrationService: class {} }));
jest.mock('@gitroom/nestjs-libraries/database/prisma/webhooks/webhooks.service', () => ({ WebhooksService: class {} }));
jest.mock('@gitroom/nestjs-libraries/database/prisma/subscriptions/subscription.service', () => ({ SubscriptionService: class {} }));
jest.mock('@gitroom/nestjs-libraries/dtos/webhooks/ssrf.safe.dispatcher', () => ({ ssrfSafeFetch: jest.fn() }));
jest.mock('@gitroom/nestjs-libraries/temporal/temporal.heartbeat', () => ({
  setHeartbeatDetails: jest.fn(),
  withHeartbeat: (fn: () => Promise<unknown>) => fn(),
}));

import { PostActivity } from './post.activity';
import {
  BadBody,
  RefreshToken,
} from '@gitroom/nestjs-libraries/integrations/social.abstract';
import { TokenEncryptionError } from '@gitroom/nestjs-libraries/database/prisma/integrations/token.encryption';
import { stripHtmlValidation } from '@gitroom/helpers/utils/strip.html.validation';
import { countLength } from '@gitroom/helpers/utils/count.length';
import { publicationScheduledFor } from '@gitroom/nestjs-libraries/integrations/publication.progress';

describe('PostActivity posting limits backstop', () => {
  const integration = {
    id: 'i-r',
    organizationId: 'org-1',
    providerIdentifier: 'reddit',
    internalId: 'u1',
    token: 'token',
  } as any;
  const posts = [
    {
      id: 'p-1',
      parentPostId: null,
      organizationId: 'org-1',
      integrationId: 'i-r',
      content: 'hi',
      settings: '{}',
      image: '[]',
    },
  ] as any;

  const make = (
    problem: string | null,
    postingLimits: any = { perDay: 5, minSpacingMinutes: 10 }
  ) => {
    const provider = {
      editor: 'normal',
      postingLimits,
      postPending: jest.fn().mockResolvedValue([{ id: 'p-1', status: 'pending' }]),
      post: jest.fn(),
    };
    const postsService = {
      providerPublishProblem: jest.fn().mockResolvedValue(null),
      postingLimitProblem: jest.fn().mockResolvedValue(problem),
      recordProviderPublish: jest.fn().mockResolvedValue(undefined),
      updateTags: jest.fn().mockResolvedValue(posts),
      updateMedia: jest.fn().mockResolvedValue([]),
      getPostById: jest.fn().mockResolvedValue({ ...posts[0], integration }),
    };
    const activity = new PostActivity(
      postsService as any,
      {} as any,
      { getSocialIntegration: () => provider } as any,
      { getIntegrationById: jest.fn().mockResolvedValue(integration) } as any,
      {} as any,
      {} as any,
      { client: { getRawClient: () => ({ workflow: { start: jest.fn() } }) } } as any,
      {} as any
    );
    return { activity, provider, postsService };
  };

  it('fails a post over the limits with a terminal error before anything is sent', async () => {
    const message =
      'Reddit allows 5 posts a day per account, at least 10 minutes apart. Next allowed at 2026-11-02 12:06 UTC.';
    const { activity, provider, postsService } = make(message);
    const error = await activity
      .postSocialPending(integration, posts)
      .catch((err) => err);
    expect(postsService.postingLimitProblem).toHaveBeenCalledWith(
      integration,
      posts
    );
    expect(error).toBeInstanceOf(BadBody);
    expect(error.nonRetryable).toBe(true);
    expect(error.message).toBe(message);
    expect(provider.postPending).not.toHaveBeenCalled();
    expect(provider.post).not.toHaveBeenCalled();
  });

  it('only observes the exact loaded revision when a legacy workflow omits updatedAt', async () => {
    const { activity, provider, postsService } = make(null, null);
    const publishDate = new Date('2026-11-30T10:00:00Z');
    const updatedAt = new Date('2026-11-30T09:30:00Z');
    const source = { ...posts[0], publishDate: publishDate.toISOString() };
    const current = { ...posts[0], publishDate, updatedAt, integration };
    postsService.getPostById.mockResolvedValue(current);
    const observations: unknown[] = [];
    provider.postPending.mockImplementation(async () => {
      observations.push(publicationScheduledFor(source.id));
      return [{ id: source.id, status: 'pending' }];
    });
    Object.assign(provider, { observesPublicationProgress: true });

    await activity.postSocialPending(integration, [source]);
    postsService.getPostById.mockResolvedValue({ ...current, content: 'New edit' });
    await activity.postSocialPending(integration, [source]);

    expect(observations).toEqual([
      { scheduledFor: publishDate.getTime(), updatedAt: updatedAt.getTime() },
      undefined,
    ]);
    expect(provider.postPending).toHaveBeenCalledTimes(2);
  });

  it('publishes within the limits, and skips the check for networks without them', async () => {
    const limited = make(null);
    await limited.activity.postSocialPending(integration, posts);
    expect(limited.provider.postPending).toHaveBeenCalledTimes(1);

    const free = make(null, null);
    await free.activity.postSocialPending(integration, posts);
    expect(free.postsService.postingLimitProblem).not.toHaveBeenCalled();
    expect(free.provider.postPending).toHaveBeenCalledTimes(1);
  });
});

describe('PostActivity monthly cap backstop', () => {
  const integration = {
    id: 'i-x',
    organizationId: 'org-1',
    providerIdentifier: 'x',
    internalId: '42',
    token: 'token',
  } as any;
  const posts = [
    {
      id: 'p-1',
      parentPostId: null,
      organizationId: 'org-1',
      integrationId: 'i-x',
      content: 'hi',
      settings: '{}',
      image: '[]',
    },
  ] as any;

  const make = (problem: string | null) => {
    const provider = {
      editor: 'normal',
      postPending: jest.fn().mockResolvedValue([{ id: 'p-1', status: 'pending' }]),
      post: jest.fn(),
    };
    const postsService = {
      providerPublishProblem: jest.fn().mockResolvedValue(problem),
      recordProviderPublish: jest.fn().mockResolvedValue(undefined),
      updateTags: jest.fn().mockResolvedValue(posts),
      updateMedia: jest.fn().mockResolvedValue([]),
      getPostById: jest.fn().mockResolvedValue({ ...posts[0], integration }),
    };
    const integrationService = {
      getIntegrationById: jest.fn().mockResolvedValue(integration),
    };
    const activity = new PostActivity(
      postsService as any,
      {} as any,
      { getSocialIntegration: () => provider } as any,
      integrationService as any,
      {} as any,
      {} as any,
      { client: { getRawClient: () => ({ workflow: { start: jest.fn() } }) } } as any,
      {} as any
    );
    return { activity, provider, postsService };
  };

  it('publishes under the cap and records what went out', async () => {
    const { activity, provider, postsService } = make(null);
    await activity.postSocialPending(integration, posts);
    expect(provider.postPending).toHaveBeenCalledTimes(1);
    expect(postsService.providerPublishProblem).toHaveBeenCalledWith(
      'org-1',
      'x',
      posts
    );
    expect(postsService.recordProviderPublish).toHaveBeenCalledWith(
      'org-1',
      'x',
      ['p-1']
    );
  });

  it('fails over the cap with a terminal error and never calls the network', async () => {
    const { activity, provider, postsService } = make(
      'Monthly X post limit reached on the Starter plan (30).'
    );
    const error = await activity
      .postSocialPending(integration, posts)
      .catch((err) => err);
    expect(error).toBeInstanceOf(BadBody);
    // a non retryable bad_body: every workflow version marks the post ERROR
    // and notifies, Temporal never retries it
    expect(error.type).toBe('bad_body');
    expect(error.nonRetryable).toBe(true);
    expect(error.message).toBe(
      'Monthly X post limit reached on the Starter plan (30).'
    );
    expect(provider.postPending).not.toHaveBeenCalled();
    expect(provider.post).not.toHaveBeenCalled();
    expect(postsService.recordProviderPublish).not.toHaveBeenCalled();
  });

  it('still returns the published post when recording fails', async () => {
    const { activity, postsService } = make(null);
    postsService.recordProviderPublish.mockRejectedValue(new Error('db down'));
    await expect(
      activity.postSocialPending(integration, posts)
    ).resolves.toEqual([{ id: 'p-1', status: 'pending' }]);
  });
});

describe('PostActivity refresh failure cause', () => {
  const integration = {
    id: 'i-1',
    organizationId: 'org-1',
    providerIdentifier: 'bluesky',
    token: 'token',
  } as any;

  const make = (thrown: unknown) => {
    const refreshIntegrationService = {
      refresh: jest.fn().mockRejectedValue(thrown),
      setBetweenSteps: jest.fn().mockResolvedValue(undefined),
    };
    const integrationService = {
      getIntegrationById: jest.fn().mockResolvedValue(integration),
    };
    const integrationManager = {
      getSocialIntegration: jest.fn().mockReturnValue({ refreshWait: false }),
    };
    const activity = new PostActivity(
      {} as any,
      {} as any,
      integrationManager as any,
      integrationService as any,
      refreshIntegrationService as any,
      {} as any,
      {} as any,
      {} as any
    );
    return { activity, refreshIntegrationService };
  };

  const causeOf = (r: { setBetweenSteps: jest.Mock }) =>
    r.setBetweenSteps.mock.calls[0]?.[1];

  // whatever lands here is read out in the "connect it again" notification and
  // its email, so only a message the provider gave us may travel with it

  it('passes on the sentence a reConnect failure read', async () => {
    // reConnect is the one thing in the try that fails with a message worth
    // reading, and every implementation throws a plain Error - the one that
    // matters most says reconnecting will NOT help
    const page = make(
      new Error(
        'Your Facebook user has no permission to manage this page. Ask a page admin for full content access, then reconnect the channel'
      )
    );
    await expect(page.activity.refreshToken(integration)).resolves.toBe(false);
    expect(causeOf(page.refreshIntegrationService)).toBe(
      'Your Facebook user has no permission to manage this page. Ask a page admin for full content access, then reconnect the channel'
    );

    const gone = make(new Error('Page not found in your accounts'));
    await expect(gone.activity.refreshToken(integration)).resolves.toBe(false);
    expect(causeOf(gone.refreshIntegrationService)).toBe(
      'Page not found in your accounts'
    );

    // and one that arrives as a provider failure instead
    const { activity, refreshIntegrationService } = make(
      new RefreshToken('bluesky', '{}', {} as any, 'Refresh token has expired')
    );
    await expect(activity.refreshToken(integration)).resolves.toBe(false);
    expect(causeOf(refreshIntegrationService)).toBe('Refresh token has expired');
  });

  it('drops a failure of our own, whatever its message says', async () => {
    // the real shape of a decrypt failure: TokenEncryption catches openssl's
    // own error and rethrows this, and the message names an internal env var
    const encryption = make(
      new TokenEncryptionError(
        'A stored token could not be decrypted: it was tampered with or TOKEN_ENCRYPTION_KEY is not the key it was encrypted with'
      )
    );
    await expect(encryption.activity.refreshToken(integration)).resolves.toBe(
      false
    );
    expect(causeOf(encryption.refreshIntegrationService)).toBe('');

    const typed = make(new TypeError('Cannot read properties of null'));
    await expect(typed.activity.refreshToken(integration)).resolves.toBe(false);
    expect(causeOf(typed.refreshIntegrationService)).toBe('');

    const socket = make(
      Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' })
    );
    await expect(socket.activity.refreshToken(integration)).resolves.toBe(false);
    expect(causeOf(socket.refreshIntegrationService)).toBe('');
  });

  it('keeps the workflow cause, except the unmapped placeholder', async () => {
    const kept = make(new TypeError('Cannot read properties of null'));
    await expect(
      kept.activity.refreshTokenWithCause(
        integration,
        'Please re-authenticate your YouTube account'
      )
    ).resolves.toBe(false);
    expect(causeOf(kept.refreshIntegrationService)).toBe(
      'Please re-authenticate your YouTube account'
    );

    // lemmy rebuilds its RefreshToken with handleErrors' placeholder when it
    // could not map the response at all
    const unmapped = make(new TypeError('Cannot read properties of null'));
    await expect(
      unmapped.activity.refreshTokenWithCause(integration, 'Unknown Error')
    ).resolves.toBe(false);
    expect(causeOf(unmapped.refreshIntegrationService)).toBe('');
  });
});

describe('PostActivity state writes for postWorkflowV113', () => {
  const make = (postsService: any = {}, subscriptionService: any = {}, temporal: any = {}) =>
    new PostActivity(
      postsService,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      temporal,
      subscriptionService
    );
  const env = { ...process.env };
  afterEach(() => {
    process.env = { ...env };
  });

  it('changeStateIf passes the expected states through and reports whether it wrote', async () => {
    const changeStateIf = jest
      .fn()
      .mockResolvedValueOnce({ id: 'p-1' })
      .mockResolvedValueOnce(null);
    const activity = make({ changeStateIf });
    const release = { releaseId: 'x-1', releaseURL: 'https://x.com/1' };

    await expect(
      activity.changeStateIf('p-1', ['QUEUE'], 'ERROR', 'boom', [], release)
    ).resolves.toBe(true);
    expect(changeStateIf).toHaveBeenCalledWith(
      'p-1',
      ['QUEUE'],
      'ERROR',
      'boom',
      [],
      release
    );
    await expect(
      activity.changeStateIf('p-1', ['QUEUE'], 'ERROR', 'boom')
    ).resolves.toBe(false);
  });

  it('hasActiveSubscription tells a lapsed subscription apart', async () => {
    delete process.env.STRIPE_SECRET_KEY;
    const getSubscription = jest.fn().mockResolvedValue(null);
    await expect(
      make({}, { getSubscription }).hasActiveSubscription('org-1')
    ).resolves.toBe(true);
    expect(getSubscription).not.toHaveBeenCalled();

    process.env.STRIPE_SECRET_KEY = 'sk_test';
    await expect(
      make({}, { getSubscription }).hasActiveSubscription('org-1')
    ).resolves.toBe(false);
    getSubscription.mockResolvedValue({ id: 'sub-1' });
    await expect(
      make({}, { getSubscription }).hasActiveSubscription('org-1')
    ).resolves.toBe(true);
  });

  it('the missing-posts sweep starts the newest post workflow', async () => {
    const signalWithStart = jest.fn().mockResolvedValue(undefined);
    const activity = make(
      {
        recoverMissingMcpJob: jest.fn().mockResolvedValue(false),
      searchForMissingThreeHoursPosts: jest.fn().mockResolvedValue([
          {
            id: 'p-1',
            organizationId: 'org-1',
            integration: { providerIdentifier: 'x' },
          },
        ]),
      },
      {},
      { client: { getRawClient: () => ({ workflow: { signalWithStart } }) } }
    );

    await activity.searchForMissingThreeHoursPosts();

    expect(signalWithStart).toHaveBeenCalledWith(
      'postWorkflowV113',
      expect.objectContaining({
        workflowId: 'post_p-1',
        signal: 'poke',
        workflowIdConflictPolicy: 'USE_EXISTING',
      })
    );
  });
});

describe('the missing-posts sweep with a failing MCP recovery', () => {
  it('logs it and still starts the legacy posts after it', async () => {
    const signalWithStart = jest.fn().mockResolvedValue(undefined);
    const error = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const recoverMissingMcpJob = jest.fn(async (_org: string, id: string) => {
      if (id === 'mcp-1') throw new Error('fence unavailable');
      return false;
    });
    const activity = new PostActivity(
      {
        recoverMissingMcpJob,
        searchForMissingThreeHoursPosts: jest.fn().mockResolvedValue([
          { id: 'mcp-1', organizationId: 'org-1', integration: { providerIdentifier: 'x' } },
          { id: 'legacy-1', organizationId: 'org-1', integration: { providerIdentifier: 'x' } },
        ]),
      } as any,
      {} as any, {} as any, {} as any, {} as any, {} as any,
      { client: { getRawClient: () => ({ workflow: { signalWithStart } }) } } as any,
      {} as any
    );

    await expect(activity.searchForMissingThreeHoursPosts()).resolves.toBeUndefined();

    expect(signalWithStart).toHaveBeenCalledTimes(1);
    expect(signalWithStart).toHaveBeenCalledWith('postWorkflowV113', expect.objectContaining({ workflowId: 'post_legacy-1' }));
    expect(error).toHaveBeenCalledWith(expect.stringContaining('mcp-1'));
    error.mockRestore();
  });
});

describe('MCP final transformed payload validation', () => {
  const activity = (provider: any) => new PostActivity(
    { validatePosts: jest.fn().mockResolvedValue([{ valid: true, errors: true }]) } as any,
    {} as any, { getSocialIntegration: () => provider } as any,
    {} as any, {} as any, {} as any, {} as any, {} as any
  );
  const channel = { id: 'c', organizationId: 'o', providerIdentifier: 'fixture', additionalSettings: '[]' } as any;
  it('rejects a link/mention expansion over the limit before any provider publication', async () => {
    const publish = jest.fn();
    const worker = activity({ maxLength: () => 5, checkValidity: jest.fn().mockResolvedValue(true), post: publish });
    await expect((worker as any).assertMcpFinalPayload(channel, [{ message: 'expanded-long-url', media: [], settings: {} }])).rejects.toThrow('limit');
    expect(publish).not.toHaveBeenCalled();
  });
  it('checks provider rules using the exact final messages and resolved media paths', async () => {
    const checkValidity = jest.fn().mockResolvedValue(true);
    const worker = activity({ maxLength: () => 100, checkValidity });
    await (worker as any).assertMcpFinalPayload(channel, [{ message: 'ready', media: [{ path: '/local/file', url: 'https://media.test/file.png' }], settings: {} }]);
    expect(checkValidity).toHaveBeenCalledWith([[expect.objectContaining({ path: 'https://media.test/file.png' })]], {}, [], ['ready']);
  });
});

describe('MCP final payload length of an X post', () => {
  // X receives the composer HTML; its limit is on the visible text
  const xPost = (n: number) =>
    `<p>${'a'.repeat(n)} <strong>bold</strong></p><p>Read <a href="https://example.com/a/very/long/path">example.com/a/very/long/path</a></p>`;
  const worker = new PostActivity(
    { validatePosts: jest.fn().mockResolvedValue([{ valid: true, errors: true }]) } as any,
    {} as any,
    { getSocialIntegration: () => ({ editor: 'html', maxLength: () => 280, checkValidity: jest.fn().mockResolvedValue(true) }) } as any,
    {} as any, {} as any, {} as any, {} as any, {} as any
  );
  const x = { id: 'c', organizationId: 'o', providerIdentifier: 'x', additionalSettings: '[]' } as any;
  it('accepts 279 visible characters with paragraph, bold and link markup', async () => {
    await expect((worker as any).assertMcpFinalPayload(x, [{ message: xPost(241), media: [], settings: {} }])).resolves.toBeUndefined();
  });
  it('refuses 281 visible characters', async () => {
    await expect((worker as any).assertMcpFinalPayload(x, [{ message: xPost(243), media: [], settings: {} }])).rejects.toThrow('limit');
  });
});

describe('MCP final payload length of a markdown post', () => {
  // Discord and dev.to receive markdown; the limit is on the visible text the
  // composer counted (a link counts as its address)
  const html = (n: number) =>
    `<p>${'a'.repeat(n)} <strong>bold</strong></p><p>Read <a href="https://e.co">the documentation page</a></p>`;
  const message = (n: number) => stripHtmlValidation('markdown', html(n), true);
  const worker = new PostActivity(
    { validatePosts: jest.fn().mockResolvedValue([{ valid: true, errors: true }]) } as any,
    {} as any,
    { getSocialIntegration: () => ({ editor: 'markdown', maxLength: () => 100, checkValidity: jest.fn().mockResolvedValue(true) }) } as any,
    {} as any, {} as any, {} as any, {} as any, {} as any
  );
  const discord = { id: 'c', organizationId: 'o', providerIdentifier: 'discord', additionalSettings: '[]' } as any;
  it('accepts a post the composer counted under the limit', async () => {
    expect(countLength('discord', stripHtmlValidation('normal', html(70), true))).toBeLessThanOrEqual(100);
    await expect((worker as any).assertMcpFinalPayload(discord, [{ message: message(70), media: [], settings: {} }])).resolves.toBeUndefined();
  });
  it('refuses one over the limit', async () => {
    await expect((worker as any).assertMcpFinalPayload(discord, [{ message: message(90), media: [], settings: {} }])).rejects.toThrow('limit');
  });
  it('accepts a plain post exactly at the limit the composer counted', async () => {
    const plain = `<p>${'a'.repeat(100)}</p>`;
    expect(countLength('discord', stripHtmlValidation('normal', plain, true))).toBe(100);
    await expect((worker as any).assertMcpFinalPayload(discord, [{ message: stripHtmlValidation('markdown', plain, true), media: [], settings: {} }])).resolves.toBeUndefined();
    await expect((worker as any).assertMcpFinalPayload(discord, [{ message: stripHtmlValidation('markdown', `<p>${'a'.repeat(101)}</p>`, true), media: [], settings: {} }])).rejects.toThrow('limit');
  });
});

describe('V114 known published follow-up failures', () => {
  it('preserves the verified typed receipt before the legacy release writer, while legacy behavior stays unchanged', async () => {
    const { PublishedWithError } = require('@gitroom/nestjs-libraries/integrations/social.abstract');
    const integration: any = { id: 'c', organizationId: 'org', providerIdentifier: 'fixture', internalId: 'i', token: 'fixture', disabled: false, inBetweenSteps: false, refreshNeeded: false };
    const legacyRelease = jest.fn().mockResolvedValue({});
    const integrations = { getIntegrationById: jest.fn().mockResolvedValue(integration) };
    const activity = new PostActivity({ updateResolvedRelease: legacyRelease } as any, {} as any, {} as any, integrations as any, {} as any, {} as any, {} as any, {} as any);
    const error = new PublishedWithError('fixture', 'post', 'video', 'https://fixture.invalid/video', 'thumbnail failed');
    const result = await (activity as any).handleDisconnect(integration, async () => { throw error; }, true);
    expect(result).toEqual([expect.objectContaining({ id: 'post', postId: 'video', status: 'published', warning: expect.any(String) })]);
    expect(legacyRelease).not.toHaveBeenCalled();
    expect(integrations.getIntegrationById).not.toHaveBeenCalled();
    await expect((activity as any).handleDisconnect(integration, async () => { throw error; })).rejects.toBeInstanceOf(BadBody);
    expect(legacyRelease).toHaveBeenCalledTimes(1);
  });
});

describe('V114 when the network refuses the token', () => {
  const refused = new RefreshToken('fixture', '{}', '{}', 'Access token invalid, connect again');

  const make = (err: unknown, segment = 'root') => {
    const integration: any = { id: 'c', organizationId: 'org', providerIdentifier: 'fixture', token: 'expired' };
    // the real one keeps the attempt around the send
    const posts = {
      runMcpSegment: jest.fn((org, root, id, generation, hash, send) =>
        send(integration, { id }, id === root ? {} : { parent: 'live', previous: 'live' }, 'attempt')
      ),
    };
    const integrations = { getIntegrationById: jest.fn().mockResolvedValue({ ...integration, token: 'stored' }) };
    const refresher = {
      refresh: jest.fn().mockResolvedValue({ accessToken: 'new' }),
      setBetweenSteps: jest.fn().mockResolvedValue(undefined),
    };
    const activity = new PostActivity(posts as any, {} as any, { getSocialIntegration: () => ({}) } as any, integrations as any, refresher as any, {} as any, {} as any, {} as any);
    const send = jest
      .spyOn(activity as any, segment === 'root' ? 'postSocialInternal' : 'postCommentInternal')
      .mockRejectedValue(err);
    return { run: () => activity.mcpPublishSegment('org', 'root', segment, 0, 'hash'), send, refresher };
  };

  // the network can already have the post: sending it again could publish twice
  it.each(['root', 'comment'])('refreshes the token, and never sends the %s again', async (segment) => {
    const { run, send, refresher } = make(refused, segment);
    // the network asks to connect again, the channel first needs a look: the
    // post can still appear there, and only a second refusal needs a reconnect
    await expect(run()).rejects.toMatchObject({
      type: 'bad_body',
      message: expect.stringMatching(
        /is renewed now.*wait a few minutes.*create it again.*reconnect the channel/i
      ),
    });
    expect(send).toHaveBeenCalledTimes(1);
    expect(refresher.refresh).toHaveBeenCalledTimes(1);
    expect(refresher.refresh).toHaveBeenCalledWith(
      expect.objectContaining({ token: 'stored' }),
      'Access token invalid, connect again'
    );
  });

  it('reports what the network said when the token cannot be refreshed', async () => {
    const { run, refresher } = make(refused);
    refresher.refresh.mockResolvedValue(false);
    await expect(run()).rejects.toBe(refused);
  });

  it('reports what the network said when the database is unavailable', async () => {
    const { run, refresher } = make(refused);
    refresher.refresh.mockRejectedValue(new Error('database unavailable'));
    refresher.setBetweenSteps.mockRejectedValue(new Error('database unavailable'));
    await expect(run()).rejects.toBe(refused);
  });

  it('leaves the channel alone after any other failure', async () => {
    const { run, refresher } = make(new BadBody('fixture', '{}', '{}', 'Too long'));
    await expect(run()).rejects.toThrow('Too long');
    expect(refresher.refresh).not.toHaveBeenCalled();
  });
});
