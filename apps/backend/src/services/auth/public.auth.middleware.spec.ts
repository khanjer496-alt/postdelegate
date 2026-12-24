jest.mock(
  '@gitroom/nestjs-libraries/database/prisma/organizations/organization.service',
  () => ({ OrganizationService: class {} })
);
jest.mock('@gitroom/nestjs-libraries/database/prisma/oauth/oauth.service', () => ({
  OAuthService: class {},
}));
jest.mock('@gitroom/nestjs-libraries/services/exception.filter', () => ({
  HttpForbiddenException: class extends Error {},
}));
jest.mock('@gitroom/nestjs-libraries/sentry/initialize.sentry', () => ({
  setSentryUserContext: () => undefined,
}));

import { PublicAuthMiddleware } from '@gitroom/backend/services/auth/public.auth.middleware';

const superAdminOrg = { id: 'org-admin', subscription: {} };
const otherOrg = { id: 'org-other', subscription: {} };

const run = async (headers: Record<string, string>) => {
  const organizationService = {
    getOrgByApiKey: jest.fn(async (key: string) =>
      key === 'admin-key' ? superAdminOrg : null
    ),
    canUseSuperAdminApi: jest.fn(async () => true),
    getOrgByIdWithSubscription: jest.fn(async (id: string) =>
      id === otherOrg.id ? otherOrg : null
    ),
  };
  const oauthService = {
    getOrgByOAuthToken: jest.fn(async (token: string) =>
      token === 'pos_token'
        ? {
            organization: superAdminOrg,
            userId: 'user-1',
            oauthApp: { name: 'My app' },
          }
        : null
    ),
  };
  const middleware = new PublicAuthMiddleware(
    organizationService as any,
    oauthService as any
  );
  const req: any = { headers, method: 'GET', path: '/public/v1/posts' };
  const res: any = {
    status: jest.fn(function (this: any, code: number) {
      this.statusCode = code;
      return this;
    }),
    json: jest.fn(),
  };
  const next = jest.fn();

  await middleware.use(req, res, next);
  return { req, res, next, organizationService, oauthService };
};

describe('PublicAuthMiddleware x-postiz-org override', () => {
  const env = { ...process.env };
  beforeEach(() => {
    delete process.env.STRIPE_SECRET_KEY;
    delete process.env.ENABLE_SUPER_ADMIN_API;
  });
  afterAll(() => {
    process.env = env;
  });

  it('answers 404 to the header unless ENABLE_SUPER_ADMIN_API=true, even for a super admin key', async () => {
    const { req, res, next, organizationService } = await run({
      authorization: 'admin-key',
      'x-postiz-org': otherOrg.id,
    });

    expect(res.statusCode).toBe(404);
    expect(next).not.toHaveBeenCalled();
    expect(req.org.id).toBe(superAdminOrg.id);
    expect(organizationService.getOrgByIdWithSubscription).not.toHaveBeenCalled();
  });

  it('lets the request through as its own org without the header', async () => {
    const { req, next } = await run({ authorization: 'admin-key' });

    expect(next).toHaveBeenCalled();
    expect(req.org.id).toBe(superAdminOrg.id);
  });

  it('acts as the other org for a super admin key once enabled', async () => {
    process.env.ENABLE_SUPER_ADMIN_API = 'true';

    const { req, next } = await run({
      authorization: 'admin-key',
      'x-postiz-org': otherOrg.id,
    });

    expect(next).toHaveBeenCalled();
    expect(req.org.id).toBe(otherOrg.id);
  });

  it('keeps refusing OAuth tokens once enabled', async () => {
    process.env.ENABLE_SUPER_ADMIN_API = 'true';
    const middleware = new PublicAuthMiddleware(
      { canUseSuperAdminApi: jest.fn(async () => true) } as any,
      {
        getOrgByOAuthToken: jest.fn(async () => ({
          organization: superAdminOrg,
        })),
      } as any
    );
    const res: any = {
      status: jest.fn(function (this: any, code: number) {
        this.statusCode = code;
        return this;
      }),
      json: jest.fn(),
    };
    const next = jest.fn();

    await middleware.use(
      { headers: { authorization: 'pos_token', 'x-postiz-org': otherOrg.id } } as any,
      res,
      next
    );

    expect(res.statusCode).toBe(403);
    expect(next).not.toHaveBeenCalled();
  });
});

describe('MCP credential audience', () => {
  it.each([
    'mca_secret',
    'Bearer mca_secret',
    'bearer   mca_secret',
    'Bearer\tmca_secret',
    ' Bearer MCA_secret ',
  ])('rejects %s before legacy resolver or SUPERADMIN context', async authorization => {
    const { req, res, next, organizationService } = await run({ authorization });
    expect(res.statusCode).toBe(401); expect(next).not.toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith({ msg: 'This credential is only valid for MCP.' });
    expect(organizationService.getOrgByApiKey).not.toHaveBeenCalled(); expect(req.org).toBeUndefined();
  });
});

describe('PublicAuthMiddleware Authorization forms', () => {
  const env = { ...process.env };
  beforeEach(() => {
    delete process.env.STRIPE_SECRET_KEY;
    delete process.env.ENABLE_SUPER_ADMIN_API;
  });
  afterAll(() => {
    process.env = env;
  });

  it.each([
    'admin-key',
    'Bearer admin-key',
    'bearer admin-key',
    'BEARER admin-key',
    'Bearer   admin-key',
    '  Bearer admin-key  ',
  ])('takes the API key sent as "%s"', async (authorization) => {
    const { req, next, organizationService, oauthService } = await run({
      authorization,
    });

    expect(next).toHaveBeenCalledTimes(1);
    expect(req.org.id).toBe(superAdminOrg.id);
    expect(req.isOAuthApp).toBe(false);
    expect(organizationService.getOrgByApiKey).toHaveBeenCalledWith('admin-key');
    expect(oauthService.getOrgByOAuthToken).not.toHaveBeenCalled();
  });

  it.each(['pos_token', 'Bearer pos_token', 'bearer  pos_token'])(
    'takes the OAuth token sent as "%s" and keeps its user and app',
    async (authorization) => {
      const { req, next, organizationService, oauthService } = await run({
        authorization,
      });

      expect(next).toHaveBeenCalledTimes(1);
      expect(req.org.id).toBe(superAdminOrg.id);
      expect(req.isOAuthApp).toBe(true);
      expect(req.oauthUserId).toBe('user-1');
      expect(req.oauthAppName).toBe('My app');
      expect(oauthService.getOrgByOAuthToken).toHaveBeenCalledWith('pos_token');
      expect(organizationService.getOrgByApiKey).not.toHaveBeenCalled();
    }
  );

  it.each([
    ['wrong-key', 'Invalid API key'],
    ['Bearer wrong-key', 'Invalid API key'],
    ['pos_wrong', 'Invalid OAuth token'],
    ['Bearer pos_wrong', 'Invalid OAuth token'],
    // a ChatGPT directory token is for its own MCP address only
    ['pdt_token', 'Invalid API key'],
    ['Bearer pdt_token', 'Invalid API key'],
    // only one prefix is taken off, and no other scheme is
    ['Bearer Bearer admin-key', 'Invalid API key'],
    ['Beareradmin-key', 'Invalid API key'],
    ['Basic admin-key', 'Invalid API key'],
  ])('refuses "%s" with "%s"', async (authorization, msg) => {
    const { req, res, next } = await run({ authorization });

    expect(res.statusCode).toBe(401);
    expect(res.json).toHaveBeenCalledWith({ msg });
    expect(next).not.toHaveBeenCalled();
    expect(req.org).toBeUndefined();
  });

  it.each(['', 'Bearer', 'bearer', 'Bearer ', 'Bearer    ', 'Bearer\tadmin-key'])(
    'finds no key in "%s"',
    async (authorization) => {
      const { req, res, next, organizationService, oauthService } = await run({
        authorization,
      });

      expect(res.statusCode).toBe(401);
      expect(res.json).toHaveBeenCalledWith({ msg: 'No API Key found' });
      expect(next).not.toHaveBeenCalled();
      expect(req.org).toBeUndefined();
      expect(organizationService.getOrgByApiKey).not.toHaveBeenCalled();
      expect(oauthService.getOrgByOAuthToken).not.toHaveBeenCalled();
    }
  );

  it('still needs a subscription when billing is on', async () => {
    process.env.STRIPE_SECRET_KEY = 'sk_test';
    const next = jest.fn();
    const res: any = {
      status: jest.fn(() => res),
      json: jest.fn(() => res),
    };

    await new PublicAuthMiddleware(
      { getOrgByApiKey: async () => ({ id: 'org-1' }) } as any,
      {} as any
    ).use({ headers: { authorization: 'Bearer key' } } as any, res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ msg: 'No subscription found' });
    expect(next).not.toHaveBeenCalled();
  });

  describe('with an x-postiz-org header', () => {
    it.each(['admin-key', 'Bearer admin-key'])(
      'answers 404 to "%s" unless ENABLE_SUPER_ADMIN_API=true',
      async (authorization) => {
        const { res, next, organizationService } = await run({
          authorization,
          'x-postiz-org': otherOrg.id,
        });

        expect(res.statusCode).toBe(404);
        expect(next).not.toHaveBeenCalled();
        expect(
          organizationService.getOrgByIdWithSubscription
        ).not.toHaveBeenCalled();
      }
    );

    it('acts as the other org for "Bearer admin-key" once enabled', async () => {
      process.env.ENABLE_SUPER_ADMIN_API = 'true';
      const { req, next } = await run({
        authorization: 'Bearer admin-key',
        'x-postiz-org': otherOrg.id,
      });

      expect(next).toHaveBeenCalledTimes(1);
      expect(req.org.id).toBe(otherOrg.id);
      expect(req.authOrgId).toBe(superAdminOrg.id);
    });

    it.each(['pos_token', 'Bearer pos_token', 'bearer  pos_token'])(
      'never lets the OAuth token "%s" act as another org',
      async (authorization) => {
        process.env.ENABLE_SUPER_ADMIN_API = 'true';
        const { req, res, next, organizationService } = await run({
          authorization,
          'x-postiz-org': otherOrg.id,
        });

        expect(res.statusCode).toBe(403);
        expect(next).not.toHaveBeenCalled();
        expect(req.org.id).toBe(superAdminOrg.id);
        expect(
          organizationService.getOrgByIdWithSubscription
        ).not.toHaveBeenCalled();
      }
    );
  });
});
