// PD_FF_ENGAGEMENT off: every engagement route is a 404 and never reaches
// its service, and the channel list never offers the network delete
import { NotFoundException } from '@nestjs/common';

// heavy modules that are not under test
jest.mock('@gitroom/nestjs-libraries/integrations/social/nostr.provider', () => ({
  NostrProvider: class {
    identifier = 'nostr';
    name = 'Nostr';
  },
}));
jest.mock(
  '@gitroom/nestjs-libraries/integrations/refresh.integration.service',
  () => ({ RefreshIntegrationService: class {} })
);
jest.mock(
  '@gitroom/nestjs-libraries/integrations/integration.authorization.lifecycle.service',
  () => ({ IntegrationAuthorizationLifecycleService: class {} })
);
jest.mock(
  '@gitroom/nestjs-libraries/database/prisma/integrations/integration.repository',
  () => ({ IntegrationRepository: class {}, isOwnedIntegrationPicture: () => false })
);
jest.mock(
  '@gitroom/nestjs-libraries/database/prisma/autopost/autopost.repository',
  () => ({ AutopostRepository: class {} })
);
jest.mock(
  '@gitroom/nestjs-libraries/database/prisma/notifications/notification.service',
  () => ({ NotificationService: class {} })
);
jest.mock('@gitroom/backend/services/auth/permissions/permissions.service', () => ({
  PermissionsService: class {},
}));
jest.mock(
  '@gitroom/nestjs-libraries/database/prisma/organizations/organization.service',
  () => ({ OrganizationService: class {} })
);
jest.mock('@gitroom/nestjs-libraries/database/prisma/posts/posts.service', () => ({
  PostsService: class {},
}));
jest.mock('@gitroom/nestjs-libraries/upload/upload.factory', () => ({
  UploadFactory: { createStorage: () => ({}) },
}));
jest.mock('nestjs-temporal-core', () => ({ TemporalService: class {} }));
jest.mock('@gitroom/nestjs-libraries/upload/multer.stream.engine', () => ({
  streamUploadOptions: () => ({}),
}));
jest.mock('@gitroom/nestjs-libraries/database/prisma/media/media.service', () => ({
  MediaService: class {},
}));
jest.mock(
  '@gitroom/nestjs-libraries/database/prisma/clipping/clipping.service',
  () => ({ ClippingService: class {} })
);
jest.mock('@gitroom/nestjs-libraries/database/prisma/users/users.service', () => ({
  UsersService: class {},
}));
jest.mock(
  '@gitroom/nestjs-libraries/database/prisma/admin-stats/admin-stats.service',
  () => ({ AdminStatsService: class {} })
);
jest.mock(
  '@gitroom/nestjs-libraries/database/prisma/subscriptions/subscription.service',
  () => ({ SubscriptionService: class {} })
);
jest.mock('@gitroom/nestjs-libraries/chat/validation.schemas.helper', () => ({
  getValidationSchemas: jest.fn(),
}));
jest.mock('@gitroom/nestjs-libraries/dtos/webhooks/ssrf.safe.dispatcher', () => ({
  getSsrfSafeDispatcher: jest.fn(),
}));
jest.mock('@gitroom/backend/services/auth/auth.middleware', () => ({
  getSessionUser: jest.fn(async () => null),
}));
jest.mock('@gitroom/nestjs-libraries/redis/redis.service', () => {
  const data = new Map<string, string>();
  return {
    ioRedis: {
      data,
      get: jest.fn(async (key: string) => data.get(key) ?? null),
      set: jest.fn(async (key: string, value: string) => data.set(key, value)),
      del: jest.fn(async (key: string) => data.delete(key)),
    },
  };
});

jest.mock('@gitroom/nestjs-libraries/database/prisma/approvals/approval.policy.service', () => ({
  userActor: (user: { id: string }) => ({ type: 'user', userId: user.id }),
}));
jest.mock('@gitroom/nestjs-libraries/agent/agent.graph.service', () => ({
  AgentGraphService: class {},
}));
jest.mock('@gitroom/nestjs-libraries/openai/extract.content.service', () => ({
  ExtractContentService: class {},
}));
jest.mock('@gitroom/nestjs-libraries/short-linking/short.link.service', () => ({
  ShortLinkService: class {},
}));

import { CommentsController } from './comments.controller';
import { PostsController } from './posts.controller';
import { IntegrationsController } from './integrations.controller';

const org = { id: 'org' } as any;
const flag = process.env.PD_FF_ENGAGEMENT;
afterEach(() => {
  if (flag === undefined) delete process.env.PD_FF_ENGAGEMENT;
  else process.env.PD_FF_ENGAGEMENT = flag;
});

describe('engagement routes with PD_FF_ENGAGEMENT off', () => {
  beforeEach(() => {
    process.env.PD_FF_ENGAGEMENT = 'off';
  });

  it('answers 404 on the Mentions, Search and reply routes', async () => {
    const service = {
      engagementChannels: jest.fn(),
      mentions: jest.fn(),
      search: jest.fn(),
      replyToPost: jest.fn(),
    };
    const controller = new CommentsController(service as any);
    expect(() => controller.engagementChannels(org)).toThrow(NotFoundException);
    expect(() => controller.mentions(org, 'channel')).toThrow(NotFoundException);
    expect(() =>
      controller.search(org, 'channel', { q: 'brand', sort: 'top', mode: 'keyword' } as any)
    ).toThrow(NotFoundException);
    expect(() =>
      controller.replyToPost(org, 'channel', 'post', { message: 'hi' } as any)
    ).toThrow(NotFoundException);
    Object.values(service).forEach((call) => expect(call).not.toHaveBeenCalled());
  });

  it('answers 404 on /posts/:group/on-platform and never deletes the post here', () => {
    const posts = { deletePost: jest.fn() };
    const controller = new PostsController(posts as any, {} as any, {} as any, {} as any);
    expect(() => controller.deletePostOnPlatform(org, 'group', undefined as any)).toThrow(NotFoundException);
    expect(posts.deletePost).not.toHaveBeenCalled();
  });
});

describe('deleteOnPlatform in /integrations/list', () => {
  const list = async (value: string | undefined, provider: object) => {
    if (value === undefined) delete process.env.PD_FF_ENGAGEMENT;
    else process.env.PD_FF_ENGAGEMENT = value;
    const controller = new IntegrationsController(
      { getSocialIntegration: () => ({ editor: 'normal', ...provider }) } as any,
      {
        getIntegrationsList: async () => [
          {
            id: 'channel',
            name: 'Brand',
            internalId: 'brand',
            providerIdentifier: 'threads',
            postingTimes: '[]',
            disabled: false,
            inBetweenSteps: false,
            refreshNeeded: false,
          },
        ],
      } as any,
      {} as any,
      {} as any
    );
    const { integrations } = await controller.getIntegrationList(org);
    return integrations[0];
  };
  const offered = async (value: string | undefined, provider: object) =>
    (await list(value, provider)).deleteOnPlatform;
  const capable = { deletePublishedPost: jest.fn() };

  it('is false with the flag unset or off, true only when on', async () => {
    await expect(offered(undefined, capable)).resolves.toBe(false);
    await expect(offered('off', capable)).resolves.toBe(false);
    await expect(offered('on', capable)).resolves.toBe(true);
  });

  it("sends the dialog's notice, label and hint only with the flag on", async () => {
    const noted = {
      ...capable,
      deleteOnPlatformNotice: 'Billed per delete.',
      deleteOnPlatformLabel: 'Also unpublish it',
      deleteOnPlatformHint: 'Kept as a draft.',
    };
    for (const value of [undefined, 'off']) {
      const off = await list(value, noted);
      expect([off.deleteOnPlatformNotice, off.deleteOnPlatformLabel, off.deleteOnPlatformHint]).toEqual([undefined, undefined, undefined]);
    }
    const on = await list('on', noted);
    expect([on.deleteOnPlatformNotice, on.deleteOnPlatformLabel, on.deleteOnPlatformHint]).toEqual([
      'Billed per delete.',
      'Also unpublish it',
      'Kept as a draft.',
    ]);
  });

  it('is false for a network that cannot delete or lacks the permission', async () => {
    await expect(offered('on', {})).resolves.toBe(false);
    await expect(
      offered('on', { ...capable, deletePublishedAvailable: false })
    ).resolves.toBe(false);
  });
});
