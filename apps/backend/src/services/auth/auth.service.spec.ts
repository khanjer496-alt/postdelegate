// the real services pull in every social provider, the spec injects fakes
jest.mock('@gitroom/nestjs-libraries/database/prisma/users/users.service', () => ({ UsersService: class {} }));
jest.mock('@gitroom/nestjs-libraries/database/prisma/organizations/organization.service', () => ({ OrganizationService: class {} }));
jest.mock('@gitroom/nestjs-libraries/services/email.service', () => ({
  EmailService: class {},
  emailButton: (href: string, label: string) => `<a href="${href}">${label}</a>`,
}));
jest.mock('@gitroom/backend/services/auth/providers/providers.manager', () => ({ AuthProviderManager: class {} }));
jest.mock('./providers/apple.grant', () => ({ rememberAppleGrant: jest.fn() }));
jest.mock('@gitroom/nestjs-libraries/newsletter/newsletter.service', () => ({
  NewsletterService: { register: jest.fn().mockResolvedValue(undefined) },
}));

import { AuthService } from './auth.service';
import { rememberAppleGrant } from './providers/apple.grant';
import { CreateOrgUserDto } from '@gitroom/nestjs-libraries/dtos/auth/create.org.user.dto';
import { LoginUserDto } from '@gitroom/nestjs-libraries/dtos/auth/login.user.dto';
import { AuthService as Tokens } from '@gitroom/helpers/auth/auth.service';

// MeasurementService never throws; these flows only need it to answer
const measurement = {
  activated: jest.fn(async () => undefined),
};

const localUser = (over: Record<string, unknown> = {}) => ({
  id: 'u1',
  email: 'a@example.com',
  password: 'hash-1',
  providerName: 'LOCAL',
  activated: true,
  ...over,
});

const setup = (user: any) => {
  const users = {
    getUserById: jest.fn(async () => user),
    getUserByEmail: jest.fn(async () => user),
    updatePassword: jest.fn(async () => ({})),
    activateUser: jest.fn(async () => ({})),
    getProviderUserByEmail: jest.fn(async () => null as any),
  };
  const emails = { sendEmailSync: jest.fn(async () => undefined) };
  const lockout = {
    isLocked: jest.fn(async () => false),
    recordFailure: jest.fn(),
    clear: jest.fn(),
  };
  const service = new AuthService(
    users as any,
    {} as any,
    emails as any,
    {} as any,
    {} as any,
    lockout as any,
    measurement as any
  );
  return { service, users, emails, lockout };
};

const linkToken = (html: string) => html.match(/\/auth\/[a-z]+\/([^"]+)"/)![1];
const flush = () => new Promise((resolve) => setImmediate(resolve));

describe('AuthService tokens', () => {
  beforeAll(() => {
    process.env.JWT_SECRET = 'unit-test-secret';
    process.env.FRONTEND_URL = 'https://app.example.com';
  });

  describe('password reset', () => {
    it('emails a reset token that expires in 20 minutes and is not a session', async () => {
      const { service, emails } = setup(localUser());
      await service.forgot('a@example.com');
      await flush();
      const token = linkToken((emails.sendEmailSync.mock.calls[0] as any[])[2]);
      const payload: any = Tokens.verifyTypedJWT(token, 'reset');
      expect(payload.exp - payload.iat).toBe(20 * 60);
      expect(payload.id).toBe('u1');
      expect(() => Tokens.verifyTypedJWT(token, 'session')).toThrow();
    });

    it('clears the login lockout once the password is reset', async () => {
      const { service, emails, lockout } = setup(localUser());
      await service.forgot('a@example.com');
      await flush();
      const token = linkToken((emails.sendEmailSync.mock.calls[0] as any[])[2]);

      expect(await service.forgotReturn({ token, password: 'new-pass-1' } as any)).toBeTruthy();
      expect(lockout.clear).toHaveBeenCalledWith('a@example.com');
    });

    it('does not clear the lockout for a link that did not reset', async () => {
      const { service, lockout } = setup(localUser());
      const token = Tokens.signTypedJWT(
        'reset',
        { id: 'u1', pv: Tokens.passwordFingerprint('hash-1') },
        -10
      );
      expect(await service.forgotReturn({ token, password: 'x' } as any)).toBe(false);
      expect(lockout.clear).not.toHaveBeenCalled();
    });

    it('tells a Google account to sign in with Google instead', async () => {
      const { service, users, emails } = setup(null);
      users.getUserByEmail.mockResolvedValue(null as any);
      users.getProviderUserByEmail.mockResolvedValue({
        id: 'g1',
        email: 'g@example.com',
        providerName: 'GOOGLE',
      });
      expect(await service.forgot('g@example.com')).toBe(false);
      await flush();
      const [to, , html] = emails.sendEmailSync.mock.calls[0] as any[];
      expect(to).toBe('g@example.com');
      expect(html).toContain('signs in with Google');
      expect(html).not.toContain('/auth/forgot/');
    });

    it('resets the password once', async () => {
      const { service, users, emails } = setup(localUser());
      await service.forgot('a@example.com');
      await flush();
      const token = linkToken((emails.sendEmailSync.mock.calls[0] as any[])[2]);

      expect(await service.forgotReturn({ token, password: 'new-pass-1' } as any)).toBeTruthy();
      expect(users.updatePassword).toHaveBeenCalledWith('u1', 'new-pass-1');

      // the password hash changed, so the same link is dead
      users.getUserById.mockResolvedValue(localUser({ password: 'hash-2' }) as any);
      expect(await service.forgotReturn({ token, password: 'again-pass-2' } as any)).toBe(false);
      expect(users.updatePassword).toHaveBeenCalledTimes(1);
    });

    it('refuses a session, activation or invite token', async () => {
      const { service, users } = setup(localUser());
      const pv = Tokens.passwordFingerprint('hash-1');
      for (const typ of ['session', 'activation', 'invite'] as const) {
        const token = Tokens.signTypedJWT(typ, { id: 'u1', pv });
        expect(await service.forgotReturn({ token, password: 'x' } as any)).toBe(false);
      }
      const legacy = Tokens.signJWT({ id: 'u1', expires: '2999-01-01 00:00:00' });
      expect(await service.forgotReturn({ token: legacy, password: 'x' } as any)).toBe(false);
      expect(users.updatePassword).not.toHaveBeenCalled();
    });

    it('refuses an expired reset token', async () => {
      const { service, users } = setup(localUser());
      const token = Tokens.signTypedJWT(
        'reset',
        { id: 'u1', pv: Tokens.passwordFingerprint('hash-1') },
        -10
      );
      expect(await service.forgotReturn({ token, password: 'x' } as any)).toBe(false);
      expect(users.updatePassword).not.toHaveBeenCalled();
    });

    it('does not email or reveal anything for an unknown account', async () => {
      const { service, users, emails } = setup(null);
      users.getUserByEmail.mockResolvedValue(null as any);
      expect(await service.forgot('nobody@example.com')).toBe(false);
      await flush();
      expect(emails.sendEmailSync).not.toHaveBeenCalled();
    });
  });

  describe('activation', () => {
    it('keeps iPhone activation out of checkout and the token out of the HTTP URL', async () => {
      const { service, emails } = setup(localUser({ activated: false }));
      await service.resendActivationEmail('a@example.com', {
        iosNative: true, billingReturn: '/billing?intent=pay&plan=pro&period=yearly', language: 'ar',
      });
      const html = (emails.sendEmailSync.mock.calls[0] as any[])[2];
      const url = new URL(html.match(/href="([^"]+)"/)[1]);
      expect(url.origin + url.pathname + url.search).toBe('https://app.example.com/ios/activate');
      const code = new URLSearchParams(url.hash.slice(1)).get('code')!;
      expect(Tokens.verifyTypedJWT(code, 'activation').id).toBe('u1');
      expect(() => Tokens.verifyTypedJWT(code, 'session')).toThrow();
    });

    it('includes only a validated plan review and locale in the activation link', async () => {
      const { service, emails } = setup(localUser({ activated: false }));
      const target = '/billing?intent=pay&plan=pro&period=yearly';
      for (const billingReturn of [target, '/billing?finishTrial=true', 'https://example.org/']) {
        emails.sendEmailSync.mockClear();
        await service.resendActivationEmail('a@example.com', { language: 'ar', billingReturn });
        const html = (emails.sendEmailSync.mock.calls[0] as any[])[2];
        const url = new URL(html.match(/href="([^"]+)"/)[1]);
        expect(url.searchParams.get('lang')).toBe('ar');
        expect(url.searchParams.get('returnUrl')).toBe(billingReturn === target ? target : null);
        expect(Tokens.verifyTypedJWT(url.pathname.split('/').pop()!, 'activation').id).toBe('u1');
      }
    });

    it('sends a token that carries only the id and email', async () => {
      const { service, emails } = setup(localUser({ activated: false }));
      expect(await service.resendActivationEmail('a@example.com')).toBe(true);
      await flush();
      const token = linkToken((emails.sendEmailSync.mock.calls[0] as any[])[2]);
      const payload: any = Tokens.verifyTypedJWT(token, 'activation');
      expect(Object.keys(payload).sort()).toEqual(['email', 'exp', 'iat', 'id', 'typ']);
      expect(payload.exp - payload.iat).toBe(2 * 24 * 3600);
      expect(JSON.stringify(payload)).not.toContain('hash-1');
      expect(() => Tokens.verifyTypedJWT(token, 'session')).toThrow();
    });

    it('activates with an activation token and returns a session', async () => {
      const { service, users } = setup(localUser({ activated: false }));
      const token = Tokens.signTypedJWT('activation', { id: 'u1', email: 'a@example.com' });
      const session = ((await service.activate(token, '')) as { jwt: string }).jwt;
      expect(users.activateUser).toHaveBeenCalledWith('u1');
      const payload: any = Tokens.verifyTypedJWT(session, 'session');
      expect(payload.id).toBe('u1');
      expect(payload.pv).toBe(Tokens.passwordFingerprint('hash-1'));
      // nothing but who it is travels in the session: the id, the password
      // fingerprint, and sv, the session generation that "sign out of all
      // devices" bumps. No user data, and no claim trusted for authorization.
      expect(Object.keys(payload).sort()).toEqual([
        'exp',
        'iat',
        'id',
        'pv',
        'sv',
        'typ',
      ]);
    });

    it('does not activate with a session, reset or legacy token', async () => {
      const { service, users } = setup(localUser({ activated: false }));
      for (const token of [
        Tokens.signTypedJWT('session', { id: 'u1' }),
        Tokens.signTypedJWT('reset', { id: 'u1' }),
        Tokens.signJWT({ id: 'u1', email: 'a@example.com', activated: false }),
      ]) {
        expect(await service.activate(token, '')).toEqual({ failed: 'invalid' });
      }
      expect(users.activateUser).not.toHaveBeenCalled();
    });

    it('says an expired link expired, not that the user is activated', async () => {
      const { service } = setup(localUser({ activated: false }));
      const token = Tokens.signTypedJWT(
        'activation',
        { id: 'u1', email: 'a@example.com' },
        -10
      );
      expect(await service.activate(token, '')).toEqual({ failed: 'expired' });
    });

    it('says an activated user is already activated', async () => {
      const { service } = setup(localUser({ activated: true }));
      const token = Tokens.signTypedJWT('activation', { id: 'u1', email: 'a@example.com' });
      expect(await service.activate(token, '')).toEqual({ failed: 'activated' });
    });

    it('answers a resend the same way for unknown and activated accounts', async () => {
      const unknown = setup(null);
      unknown.users.getUserByEmail.mockResolvedValue(null as any);
      const activated = setup(localUser({ activated: true }));
      expect(await unknown.service.resendActivationEmail('x@example.com')).toBe(false);
      expect(await activated.service.resendActivationEmail('a@example.com')).toBe(false);
      await flush();
      expect(unknown.emails.sendEmailSync).not.toHaveBeenCalled();
      expect(activated.emails.sendEmailSync).not.toHaveBeenCalled();
    });
  });

  describe('invite cookie', () => {
    const invite = (typ: any, extra: object = {}) =>
      Tokens.signTypedJWT(typ, {
        email: 'b@example.com',
        role: 'USER',
        orgId: 'o1',
        id: 'i1',
        timeLimit: '2999-01-01 00:00:00',
        ...extra,
      });

    it('accepts an invite token only', () => {
      const { service } = setup(null);
      expect(service.getOrgFromCookie(invite('invite'))).toMatchObject({ orgId: 'o1' });
      expect(service.getOrgFromCookie(invite('session'))).toBe(false);
      expect(service.getOrgFromCookie(invite('reset'))).toBe(false);
      expect(
        service.getOrgFromCookie(
          Tokens.signJWT({ email: 'b@example.com', role: 'USER', orgId: 'o1', id: 'i1', timeLimit: '2999-01-01 00:00:00' })
        )
      ).toBe(false);
    });
  });
});

describe('AuthService affiliate attribution at registration', () => {
  beforeAll(() => {
    process.env.JWT_SECRET = 'unit-test-secret';
    process.env.FRONTEND_URL = 'https://app.example.com';
    delete process.env.DISABLE_REGISTRATION;
  });

  const created = (email: string) => ({
    id: 'org-new',
    users: [{ user: { id: 'user-new', email } }],
  });

  const setupRegistration = () => {
    const users = {
      getUserByEmail: jest.fn(async () => null),
      getUserByProvider: jest.fn(async () => null),
      getUserById: jest.fn(async () => ({ id: 'user-new', password: '' })),
    };
    const organizations = {
      createOrgAndUser: jest.fn(async (body: any) => created(body.email)),
      addUserToOrg: jest.fn(async () => ({ organizationId: 'org-invited' })),
    };
    const emails = { sendEmailSync: jest.fn(async () => undefined) };
    const providers = {
      getProvider: jest.fn(() => ({
        getUser: jest.fn(async () => ({ id: 'g-1', email: 'g@example.com' })),
      })),
    };
    const affiliates = { attributeOrganization: jest.fn(async () => true) };
    const service = new AuthService(
      users as any,
      organizations as any,
      emails as any,
      providers as any,
      affiliates as any,
      { isLocked: jest.fn(async () => false), recordFailure: jest.fn(), clear: jest.fn() } as any,
      measurement as any
    );
    return { service, affiliates };
  };

  it('retains an Apple grant only after account creation', async () => {
    const { service } = setupRegistration();
    (rememberAppleGrant as jest.Mock).mockClear();
    await service.routeAuth(
      'APPLE',
      { provider: 'APPLE', providerToken: 'verified-token', company: 'Team' } as any,
      '203.0.113.1',
      'agent'
    );
    expect(rememberAppleGrant).toHaveBeenCalledWith('verified-token', 'g-1');
  });

  it('attributes an email registration with the referral cookie', async () => {
    const { service, affiliates } = setupRegistration();

    await service.routeAuth(
      'LOCAL' as any,
      Object.assign(new CreateOrgUserDto(), {
        email: 'New@Example.com',
        password: 'secret',
        provider: 'LOCAL',
        company: 'Acme',
      }),
      '1.1.1.1',
      'agent',
      false,
      'friend.1790000000000'
    );

    expect(affiliates.attributeOrganization).toHaveBeenCalledWith({
      organizationId: 'org-new',
      userId: 'user-new',
      email: 'new@example.com',
      cookie: 'friend.1790000000000',
      code: undefined,
    });
  });

  it('passes the sign-up ?ref= code when there is no referral cookie', async () => {
    const { service, affiliates } = setupRegistration();

    await service.routeAuth(
      'LOCAL' as any,
      Object.assign(new CreateOrgUserDto(), {
        email: 'new@example.com',
        password: 'secret',
        provider: 'LOCAL',
        company: 'Acme',
        ref: 'friend',
      }),
      '1.1.1.1',
      'agent',
      false,
      undefined
    );

    expect(affiliates.attributeOrganization).toHaveBeenCalledWith({
      organizationId: 'org-new',
      userId: 'user-new',
      email: 'new@example.com',
      cookie: undefined,
      code: 'friend',
    });
  });

  it('passes the sign-up ?ref= code of an OAuth registration', async () => {
    const { service, affiliates } = setupRegistration();

    await service.routeAuth(
      'GOOGLE' as any,
      {
        provider: 'GOOGLE',
        providerToken: 'token',
        company: 'Acme',
        ref: 'friend',
      } as any,
      '1.1.1.1',
      'agent',
      false,
      undefined
    );

    expect(affiliates.attributeOrganization).toHaveBeenCalledWith(
      expect.objectContaining({ cookie: undefined, code: 'friend' })
    );
  });

  it('attributes an OAuth registration with the referral cookie', async () => {
    const { service, affiliates } = setupRegistration();

    await service.routeAuth(
      'GOOGLE' as any,
      { provider: 'GOOGLE', providerToken: 'token', company: 'Acme' } as any,
      '1.1.1.1',
      'agent',
      false,
      'friend.1790000000000'
    );

    expect(affiliates.attributeOrganization).toHaveBeenCalledWith({
      organizationId: 'org-new',
      userId: 'user-new',
      email: 'g@example.com',
      cookie: 'friend.1790000000000',
      code: undefined,
    });
  });

  it.each(['LOCAL', 'GOOGLE'] as const)(
    'skips affiliate attribution and accepts a team invite for %s registration', async (provider) => {
      const { service, affiliates } = setupRegistration();
      const result = await service.routeAuth(
        provider,
        Object.assign(new CreateOrgUserDto(), {
          email: 'new@example.com',
          password: 'secret',
          provider,
          providerToken: 'token',
          company: 'Acme',
          ref: 'friend',
        }),
        '1.1.1.1',
        'agent',
        { id: 'invite', orgId: 'org-invited', role: 'USER' },
        'friend.1790000000000',
        false
      );

      expect(result.addedOrg).toEqual({ organizationId: 'org-invited' });
      expect(affiliates.attributeOrganization).not.toHaveBeenCalled();
    }
  );

  it('does not attribute when an existing OAuth user signs in', async () => {
    const { service, affiliates } = setupRegistration();
    (service as any)._userService.getUserByProvider = jest.fn(async () => ({
      id: 'existing',
    }));

    await service.routeAuth(
      'GOOGLE' as any,
      { provider: 'GOOGLE', providerToken: 'token', company: 'Acme' } as any,
      '1.1.1.1',
      'agent',
      false,
      'friend.1790000000000'
    );

    expect(affiliates.attributeOrganization).not.toHaveBeenCalled();
  });
});

describe('AuthService login lockout', () => {
  const { LoginLockoutService } = require('@gitroom/nestjs-libraries/services/login.lockout.service');
  // no expiry needed here, the window is covered by login.lockout.service.spec.ts
  const fakeRedis = () => {
    const data = new Map<string, string>();
    return {
      get: async (key: string) => data.get(key) ?? null,
      set: async (key: string, value: string) => void data.set(key, value),
      incr: async (key: string) => {
        const next = Number(data.get(key) || 0) + 1;
        data.set(key, String(next));
        return next;
      },
      expire: async () => 1,
      del: async (...keys: string[]) => keys.forEach((key) => data.delete(key)),
    };
  };

  beforeAll(() => {
    process.env.JWT_SECRET = 'unit-test-secret';
  });

  const setupLogin = (user: any) => {
    const lockout = new LoginLockoutService();
    lockout.redis = fakeRedis();
    const users = {
      getUserByEmail: jest.fn(async () => user),
      getUserById: jest.fn(async () => user),
    };
    const service = new AuthService(
      users as any, {} as any, {} as any, {} as any, {} as any, lockout,
      measurement as any
    );
    const login = (email: string, password: string) =>
      service.routeAuth(
        'LOCAL' as any,
        Object.assign(new LoginUserDto(), { email, password, provider: 'LOCAL' }),
        '203.0.113.1',
        'agent'
      );
    return { service, lockout, users, login };
  };
  const goodUser = () => localUser({ password: Tokens.hashPassword('right-password') });
  const GENERIC = 'Invalid user name or password';

  it('rejects the 11th attempt with the generic error even with the right password', async () => {
    const { login, users } = setupLogin(goodUser());
    for (let i = 0; i < 10; i++) {
      await expect(login('a@example.com', 'wrong')).rejects.toThrow(GENERIC);
    }
    users.getUserByEmail.mockClear();
    await expect(login('a@example.com', 'right-password')).rejects.toThrow(GENERIC);
  });

  it('answers the same for an account that does not exist', async () => {
    const { login } = setupLogin(null);
    for (let i = 0; i < 10; i++) {
      await expect(login('ghost@example.com', 'whatever')).rejects.toThrow(GENERIC);
    }
    await expect(login('ghost@example.com', 'whatever')).rejects.toThrow(GENERIC);
  });

  it('a successful login clears the failures', async () => {
    const { login } = setupLogin(goodUser());
    for (let i = 0; i < 9; i++) {
      await expect(login('a@example.com', 'wrong')).rejects.toThrow(GENERIC);
    }
    await expect(login('a@example.com', 'right-password')).resolves.toMatchObject({ addedOrg: false });
    for (let i = 0; i < 9; i++) {
      await expect(login('a@example.com', 'wrong')).rejects.toThrow(GENERIC);
    }
    await expect(login('a@example.com', 'right-password')).resolves.toBeTruthy();
  });

  it('does not lock other accounts', async () => {
    const { login, lockout } = setupLogin(goodUser());
    for (let i = 0; i < 10; i++) {
      await expect(login('victim@example.com', 'wrong')).rejects.toThrow(GENERIC);
    }
    expect(await lockout.isLocked('other@example.com')).toBe(false);
    await expect(login('other@example.com', 'right-password')).resolves.toBeTruthy();
  });
});

describe('AuthService invites and provider accounts', () => {
  beforeAll(() => {
    process.env.JWT_SECRET = 'unit-test-secret';
    process.env.NOT_SECURED = 'true';
  });
  afterAll(() => {
    delete process.env.NOT_SECURED;
  });

  const invite = { orgId: 'o1', role: 'USER' as const, id: 'i1', email: 'a@example.com' };

  const setupInvites = (over: { localUser?: any; providerUser?: any } = {}) => {
    const users = {
      getUserByEmail: jest.fn(async () => over.localUser ?? null),
      getUserByProvider: jest.fn(async () => over.providerUser ?? null),
      getUserById: jest.fn(async () => over.providerUser || over.localUser),
    };
    const organizations = {
      addUserToOrg: jest.fn(async () => ({ organizationId: 'o1' })),
      createOrgAndUser: jest.fn(),
    };
    const providers = {
      getProvider: jest.fn(() => ({
        getToken: jest.fn(async () => 'access'),
        getUser: jest.fn(async () => ({ id: 'g-1', email: 'a@example.com' })),
      })),
    };
    const service = new AuthService(
      users as any,
      organizations as any,
      {} as any,
      providers as any,
      {} as any,
      { isLocked: jest.fn(async () => false), recordFailure: jest.fn(), clear: jest.fn() } as any,
      measurement as any
    );
    return { service, organizations };
  };

  it('accepts the invite when an existing user signs in with a password', async () => {
    const { service, organizations } = setupInvites({
      localUser: localUser({ password: Tokens.hashPassword('right-password') }),
    });

    const result = await service.routeAuth(
      'LOCAL' as any,
      Object.assign(new LoginUserDto(), {
        email: 'a@example.com',
        password: 'right-password',
        provider: 'LOCAL',
      }),
      '203.0.113.1',
      'agent',
      invite
    );

    expect(organizations.addUserToOrg).toHaveBeenCalledWith('u1', 'i1', 'o1', 'USER', 'a@example.com');
    expect(result.addedOrg).toEqual({ organizationId: 'o1' });
  });

  it('associates a grant to the verified Apple subject on sign-in, never a pending signup', async () => {
    (rememberAppleGrant as jest.Mock).mockClear();
    const pending = setupInvites();
    await expect(pending.service.checkExists('APPLE', 'code')).resolves.toEqual({ token: 'access' });
    expect(rememberAppleGrant).not.toHaveBeenCalled();
    const existing = setupInvites({ providerUser: { id: 'account', password: '' } });
    await existing.service.checkExists('APPLE', 'code');
    expect(rememberAppleGrant).toHaveBeenCalledWith('access', 'g-1');
  });

  it('accepts the invite when an existing user signs in with Google', async () => {
    const { service, organizations } = setupInvites({
      providerUser: { id: 'g-user', password: '' },
    });

    const result = await service.checkExists('GOOGLE', 'code', undefined, 's', 's', invite);

    expect(organizations.addUserToOrg).toHaveBeenCalledWith('g-user', 'i1', 'o1', 'USER', 'a@example.com');
    expect(result.addedOrg).toEqual({ organizationId: 'o1' });
  });

  it('does not make a second account for an email that signs in with a password', async () => {
    const { service, organizations } = setupInvites({ localUser: localUser() });

    await expect(service.checkExists('GOOGLE', 'code', undefined, 's', 's')).rejects.toThrow(
      'Sign in with your email and password instead'
    );
    await expect(
      service.routeAuth(
        'GOOGLE' as any,
        { provider: 'GOOGLE', providerToken: 'token', company: 'Acme' } as any,
        '1.1.1.1',
        'agent'
      )
    ).rejects.toThrow('Sign in with your email and password instead');
    expect(organizations.createOrgAndUser).not.toHaveBeenCalled();
  });

  it('tells an unactivated password account to activate before signing in', async () => {
    const { service } = setupInvites({ localUser: localUser({ activated: false }) });
    await expect(service.checkExists('GOOGLE', 'code', undefined, 's', 's')).rejects.toThrow(
      'not activated yet. Activate it from the email we sent you'
    );
  });
});


describe('disabled crypto login entry points', () => {
  const originalEnv = process.env;
  beforeEach(() => {
    process.env = { ...originalEnv, NOT_SECURED: 'true', NEYNAR_SECRET_KEY: 'example-channel-key' };
    delete process.env.AUTH_WALLET_LOGIN_ENABLED;
    delete process.env.WALLET_LOGIN_ENABLED;
    delete process.env.FARCASTER_LOGIN_ENABLED;
  });
  afterAll(() => { process.env = originalEnv; });
  it.each(['WALLET', 'FARCASTER'])('refuses %s challenge, exchange and direct registration before provider or database activity', async provider => {
    const { AuthProviderManager } = jest.requireActual('./providers/providers.manager');
    const resolve = jest.fn();
    const createOrgAndUser = jest.fn();
    const manager = new AuthProviderManager({ get: resolve } as any);
    const service = new AuthService({} as any, { createOrgAndUser } as any, {} as any, manager, {} as any, {} as any, measurement as any);
    expect(() => service.oauthLink(provider, { publicKey: 'example' })).toThrow('sign-in method is disabled');
    await expect(service.checkExists(provider, 'example-token')).rejects.toThrow('sign-in method is disabled');
    const body = Object.assign(new CreateOrgUserDto(), { provider, providerToken: 'example-token' });
    await expect(service.routeAuth(provider as any, body, '127.0.0.1', 'unit-test')).rejects.toThrow('sign-in method is disabled');
    expect(resolve).not.toHaveBeenCalled();
    expect(createOrgAndUser).not.toHaveBeenCalled();
  });
  it('keeps normal LOCAL password login available with crypto login flags absent', async () => {
    process.env.JWT_SECRET = 'unit-test-secret';
    const { AuthProviderManager } = jest.requireActual('./providers/providers.manager');
    const resolve = jest.fn();
    const manager = new AuthProviderManager({ get: resolve } as any);
    const { users, emails, lockout } = setup(localUser({ password: Tokens.hashPassword('example-password') }));
    const service = new AuthService(users as any, {} as any, emails as any, manager, {} as any, lockout as any, measurement as any);
    const body = Object.assign(new LoginUserDto(), { provider: 'LOCAL', email: 'a@example.com', password: 'example-password' });
    await expect(service.routeAuth('LOCAL' as any, body, '127.0.0.1', 'unit-test')).resolves.toMatchObject({ addedOrg: false, jwt: expect.any(String) });
    expect(resolve).not.toHaveBeenCalled();
  });

});
