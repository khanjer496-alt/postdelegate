jest.mock('@gitroom/backend/services/auth/auth.service', () => ({ AuthService: class {} }));
jest.mock('@gitroom/nestjs-libraries/services/email.service', () => ({ EmailService: class {} }));
jest.mock('@gitroom/nestjs-libraries/integrations/social/farcaster.provider', () => ({ FarcasterProvider: class {} }));
jest.mock('@sentry/nestjs', () => ({ metrics: { count: jest.fn() } }));
jest.mock('@gitroom/nestjs-libraries/database/prisma/users/users.service', () => ({ UsersService: class {} }));
jest.mock('@gitroom/backend/services/auth/auth.middleware', () => ({ getSessionUser: jest.fn(async () => null) }));

import { ThrottlerRealIpGuard } from '@gitroom/nestjs-libraries/throttler/throttler.provider';
import { AuthController } from './auth.controller';
import { getSessionUser } from '@gitroom/backend/services/auth/auth.middleware';

// MeasurementService never throws; these flows only need it to answer
const measurement = {
  signupAttempt: jest.fn(async () => undefined),
  rememberHandoff: jest.fn(async () => undefined),
  handoff: jest.fn(async () => undefined),
};

const proto: any = AuthController.prototype;

const limitOf = (name: string) => ({
  guards: Reflect.getMetadata('__guards__', proto[name]) || [],
  limit: Reflect.getMetadata('THROTTLER:LIMITdefault', proto[name]),
  ttl: Reflect.getMetadata('THROTTLER:TTLdefault', proto[name]),
});

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

describe('AuthController rate limits', () => {
  it.each([
    ['login', 10, MINUTE],
    ['register', 10, HOUR],
    ['forgot', 5, HOUR],
    ['forgotReturn', 10, HOUR],
    ['activate', 20, HOUR],
    ['resendActivation', 5, HOUR],
    ['oauthExists', 30, 10 * MINUTE],
    ['oauthLink', 60, MINUTE],
  ])('%s is limited per client address', (name, limit, ttl) => {
    const found = limitOf(name);
    expect(found.guards).toContain(ThrottlerRealIpGuard);
    expect(found.limit).toBe(limit);
    expect(found.ttl).toBe(ttl);
  });
});

describe('AuthController account enumeration', () => {
  const make = (service: object) =>
    new AuthController(
      service as any,
      {} as any,
      {} as any,
      measurement as any
    );

  it('answers /forgot the same for every outcome', async () => {
    for (const forgot of [
      jest.fn().mockResolvedValue(true),
      jest.fn().mockResolvedValue(false),
      jest.fn().mockRejectedValue(new Error('smtp down')),
    ]) {
      expect(await make({ forgot }).forgot({ email: 'a@b.c' } as any)).toEqual({
        forgot: true,
      });
    }
  });

  it('answers /resend-activation the same for every outcome', async () => {
    for (const resendActivationEmail of [
      jest.fn().mockResolvedValue(true),
      jest.fn().mockResolvedValue(false),
      jest.fn().mockRejectedValue(new Error('User not found')),
    ]) {
      expect(
        await make({ resendActivationEmail }).resendActivation({
          email: 'a@b.c',
        } as any)
      ).toEqual({ success: true });
    }
  });
});

describe('AuthController referral cookie', () => {
  const response = () => {
    const res: any = {
      header: jest.fn(),
      cookie: jest.fn(),
      status: jest.fn(() => res),
      json: jest.fn(),
      send: jest.fn(),
    };
    return res;
  };

  it.each(['register', 'login'] as const)(
    '%s hands the referral cookie to the auth service',
    async (name) => {
      const routeAuth = jest
        .fn()
        .mockResolvedValue({ jwt: 'jwt', addedOrg: false });
      const controller = new AuthController(
        {
          routeAuth,
          getOrgFromCookie: jest.fn().mockReturnValue(false),
        } as any,
        { hasProvider: () => false } as any,
        {} as any,
        measurement as any
      );

      await (controller as any)[name](
        { cookies: { pd_ref: 'friend.1790000000000' } },
        { provider: 'LOCAL', email: 'a@b.c', password: 'secret' },
        response(),
        '1.1.1.1',
        'agent'
      );

      expect(routeAuth).toHaveBeenCalledWith(
        'LOCAL',
        expect.anything(),
        '1.1.1.1',
        'agent',
        false,
        'friend.1790000000000',
        true
      );
    }
  );
  it.each([
    ['register', 'android-twa'],
    ['register', 'android-native'],
    ['register', 'ios-native'],
    ['login', 'android-twa'],
    ['login', 'android-native'],
    ['login', 'ios-native'],
  ] as const)('%s declines affiliate attribution for %s and keeps the invite', async (name, client) => {
    const invite = { id: 'invite', orgId: 'workspace', role: 'USER' };
    const routeAuth = jest.fn().mockResolvedValue({ jwt: 'jwt', addedOrg: false });
    const controller = new AuthController(
      { routeAuth, getOrgFromCookie: jest.fn().mockReturnValue(invite) } as any,
      { hasProvider: () => false } as any,
      {} as any,
      measurement as any
    );

    await (controller as any)[name](
      { headers: { 'x-postdelegate-client': client }, cookies: { pd_ref: 'friend.1790000000000' } },
      { provider: 'LOCAL', email: 'a@b.c', password: 'secret', ref: 'friend' },
      response(),
      '1.1.1.1',
      'agent'
    );

    expect(routeAuth).toHaveBeenCalledWith(
      'LOCAL', expect.anything(), '1.1.1.1', 'agent', invite, undefined, false
    );
  });
});

describe('AuthController invite cookie', () => {
  const response = () => {
    const res: any = {
      cookie: jest.fn(),
      clearCookie: jest.fn(),
      header: jest.fn(),
      json: jest.fn(),
      send: jest.fn(),
    };
    res.status = jest.fn(() => res);
    return res;
  };
  const login = (addedOrg: unknown) =>
    new AuthController(
      {
        getOrgFromCookie: jest.fn(() => ({ id: 'i1', orgId: 'o1', role: 'USER' })),
        routeAuth: jest.fn(async () => ({ jwt: 'jwt', addedOrg })),
      } as any,
      {} as any,
      {} as any,
      measurement as any
    );

  it.each([
    ['joined', { organizationId: 'o1' }],
    ['already a member', { failed: 'already_member' }],
    ['refused', { failed: 'wrong_email' }],
  ])('spends the invite cookie on a sign in that %s', async (_, addedOrg) => {
    const res = response();
    await login(addedOrg).login(
      { cookies: { org: 'invite-token' } } as any,
      { provider: 'LOCAL' } as any,
      res,
      '1.1.1.1',
      'agent'
    );
    expect(res.clearCookie).toHaveBeenCalledWith('org', expect.objectContaining({ path: '/' }));
  });

  it('does not warn a member that their accepted invite was used', async () => {
    const res = response();
    await login({ failed: 'already_member' }).login(
      { cookies: { org: 'invite-token' } } as any,
      { provider: 'LOCAL' } as any,
      res,
      '1.1.1.1',
      'agent'
    );
    expect(res.cookie).not.toHaveBeenCalledWith('invite_error', expect.anything(), expect.anything());
  });
});

describe('AuthController activate does not switch another signed-in account', () => {
  const response = () => {
    const res: any = { cookie: jest.fn(), header: jest.fn(), json: jest.fn() };
    res.status = jest.fn(() => res);
    return res;
  };
  const make = (result: object) =>
    new AuthController(
      { activate: jest.fn(async () => result) } as any,
      {} as any,
      {} as any,
      measurement as any
    );
  const live = getSessionUser as jest.Mock;
  beforeEach(() => live.mockReset().mockResolvedValue(null));

  it('signs the activated user in when there is no cookie', async () => {
    const res = response();
    await make({ jwt: 'new-jwt', userId: 'u-new' }).activate({ cookies: {} } as any, 'code', 'v', res);
    expect(res.cookie).toHaveBeenCalledWith('auth', 'new-jwt', expect.anything());
    expect(res.header).toHaveBeenCalledWith('onboarding', 'true');
    expect(res.json).toHaveBeenCalledWith({ can: true });
  });

  it('replaces a stale or invalid cookie (not a live session)', async () => {
    const res = response();
    await make({ jwt: 'new-jwt', userId: 'u-new' }).activate(
      { cookies: { auth: 'stale' } } as any, 'code', 'v', res
    );
    expect(live).toHaveBeenCalledTimes(1);
    expect(res.cookie).toHaveBeenCalledWith('auth', 'new-jwt', expect.anything());
    expect(res.json).toHaveBeenCalledWith({ can: true });
  });

  it('activates but keeps the session of a different live account', async () => {
    live.mockResolvedValue({ id: 'u-other' });
    const res = response();
    await make({ jwt: 'new-jwt', userId: 'u-new' }).activate(
      { cookies: { auth: 'live-other' } } as any, 'code', 'v', res
    );
    expect(res.cookie).not.toHaveBeenCalled();
    expect(res.header).not.toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith({ can: true, signedInElsewhere: true });
  });

  it('keeps answering a failed activation the same way', async () => {
    const res = response();
    await make({ failed: 'expired' }).activate({ cookies: { auth: 'x' } } as any, 'code', 'v', res);
    expect(live).not.toHaveBeenCalled();
    expect(res.cookie).not.toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith({ can: false, reason: 'expired' });
  });
});

describe('iPhone authentication', () => {
  const headers = { 'x-postdelegate-client': 'ios-native', 'content-type': 'application/json' };
  const state = 'login-ios-apple-1234567890abcdef';
  const setup = () => {
    const response: any = {
      cookie: jest.fn(), clearCookie: jest.fn(), header: jest.fn(), redirect: jest.fn(),
      json: jest.fn(), send: jest.fn(), status: jest.fn(() => response),
    };
    const service = {
      oauthLink: jest.fn(),
      checkExists: jest.fn().mockResolvedValue({ jwt: 'user-session' }),
      getOrgFromCookie: jest.fn(() => false),
      routeAuth: jest.fn().mockResolvedValue({ jwt: 'user-session' }),
      resendActivationEmail: jest.fn(),
      activate: jest.fn().mockResolvedValue({ jwt: 'user-session', userId: 'u1' }),
    };
    const controller = new AuthController(
      service as any, { hasProvider: () => true } as any, {} as any, measurement as any
    );
    return { controller, response, service };
  };
  const frontend = process.env.FRONTEND_URL;
  beforeEach(() => {
    process.env.FRONTEND_URL = 'https://app.test';
  });
  afterEach(() => {
    if (frontend === undefined) delete process.env.FRONTEND_URL;
    else process.env.FRONTEND_URL = frontend;
  });

  it.each(['GOOGLE', 'APPLE'])('only asks %s for its fixed website callback', async provider => {
    const { controller, service, response } = setup();
    await controller.oauthLink(provider, { redirect_uri: 'https://other.test/' }, response, { headers } as any);
    const [cookie, nonce] = response.cookie.mock.calls[0];
    expect(cookie).toBe('ios_oauth_state');
    expect(nonce).toMatch(new RegExp('^login-ios-' + provider.toLowerCase() + '-[a-zA-Z0-9]{16}$'));
    expect(service.oauthLink).toHaveBeenCalledWith(provider, { state: nonce });
  });

  it('rejects unsupported sign-in providers in the iOS session', async () => {
    const { controller, response, service } = setup();
    await expect(controller.oauthLink('GITHUB', {}, response, { headers } as any)).rejects.toMatchObject({ status: 400 });
    expect(service.oauthLink).not.toHaveBeenCalled();
    expect(response.cookie).not.toHaveBeenCalled();
  });

  it('keeps normal web OAuth independent of phone sign-in', async () => {
    const { controller, service, response } = setup();
    await controller.oauthLink('GOOGLE', {}, response);
    expect(response.cookie).toHaveBeenCalledWith('oauth_state', expect.stringMatching(/^login-[a-zA-Z0-9]{16}$/), expect.anything());
    expect(service.oauthLink).toHaveBeenCalledWith('GOOGLE', { state: response.cookie.mock.calls[0][1] });
  });

  it.each(['provider-code', ''])('keeps Apple form_post in the phone flow on success or cancellation (%s)', code => {
    const { controller, response } = setup();
    controller.oauthRedirect('apple', code, state, response);
    expect(response.redirect).toHaveBeenCalledWith(303,
      'https://app.test/ios/sign-in?provider=apple&state=' + state + (code ? '&code=' + code : '')
    );
  });

  it.each([
    ['GOOGLE', state, ''],
    ['APPLE', 'other-state', ''],
    ['APPLE', state, 'https://other.test/'],
  ])('rejects the wrong provider, cookie or callback (%s %s %s)', async (provider, cookie, redirect) => {
    const { controller, response, service } = setup();
    await controller.oauthExists(
      { headers, cookies: { ios_oauth_state: cookie, oauth_state: state } } as any,
      'code', redirect, state, provider, response
    );
    expect(response.status).toHaveBeenCalledWith(400);
    expect(service.checkExists).not.toHaveBeenCalled();
  });

  it('uses the phone state cookie and returns the usual browser session', async () => {
    const { controller, response, service } = setup();
    await controller.oauthExists(
      { headers, cookies: { ios_oauth_state: state, oauth_state: 'unrelated' } } as any,
      'code', undefined as any, state, 'APPLE', response
    );
    expect(service.checkExists).toHaveBeenCalledWith('APPLE', 'code', undefined, state, state, false);
    expect(response.clearCookie).toHaveBeenCalledWith('ios_oauth_state', expect.anything());
    expect(response.cookie).toHaveBeenCalledWith('auth', 'user-session', expect.anything());
    expect(response.json).toHaveBeenCalledWith({ login: true });
  });

  it('selects the phone email on registration and resend without creating a browser session on activation', async () => {
    const { controller, response, service } = setup();
    const req = { headers } as any;
    await controller.register(req, { provider: 'LOCAL' } as any, response, 'ip', 'agent');
    expect(service.routeAuth.mock.calls[0][1].iosNative).toBe(true);
    expect(response.json).toHaveBeenCalledWith({ activate: true });
    await controller.resendActivation({ email: 'test@example.com' }, req);
    expect(service.resendActivationEmail).toHaveBeenCalledWith('test@example.com', expect.objectContaining({ iosNative: true }));
    await controller.activate(req, 'code', '', response);
    expect(response.cookie).not.toHaveBeenCalled();
    expect(response.header).not.toHaveBeenCalledWith('onboarding', 'true');
    expect(response.json).toHaveBeenCalledWith({ can: true });
  });
});
