import type { Request, Response } from 'express';
import { ThrottlerRealIpGuard } from '@gitroom/nestjs-libraries/throttler/throttler.provider';
import { NativeAuthHandoffService } from '@gitroom/backend/services/auth/native-auth-handoff.service';
import { UsersService } from '@gitroom/nestjs-libraries/database/prisma/users/users.service';
import { getSessionUser } from '@gitroom/backend/services/auth/auth.middleware';
import {
  AndroidAuthController,
  IOSAuthController,
} from './native-auth.controller';

jest.mock('@gitroom/backend/services/auth/auth.middleware', () => ({
  getSessionUser: jest.fn(),
}));
jest.mock('@gitroom/backend/services/auth/native-auth-handoff.service', () => ({
  NativeAuthHandoffService: class {},
}));
jest.mock(
  '@gitroom/nestjs-libraries/database/prisma/users/users.service',
  () => ({
    UsersService: class {},
  })
);

const proof = {
  challenge: 'C'.repeat(43),
  state: 'S'.repeat(43),
  accountId: 'displayed-user',
};
const exchange = {
  code: 'O'.repeat(43),
  state: proof.state,
  verifier: 'V'.repeat(43),
};
const frontend = 'https://app.example.invalid';
const makeRequest = (
  headers: Record<string, string>,
  cookies = {},
  json = true
) =>
  ({
    cookies,
    get: (key: string) => headers[key],
    is: () => json,
  } as unknown as Request);

const users = {} as any;
const handoff = {
  issue: jest.fn().mockResolvedValue(exchange.code),
  consume: jest.fn().mockResolvedValue('browser-session'),
};
describe.each([
  { platform: 'android', Controller: AndroidAuthController },
  { platform: 'ios', Controller: IOSAuthController },
])('$platform handoff', ({ platform, Controller }) => {
  const controller = new Controller(handoff as any, users);
  const lookup = getSessionUser as jest.Mock;
  let previousFrontend: string | undefined;

  beforeEach(() => {
    previousFrontend = process.env.FRONTEND_URL;
    process.env.FRONTEND_URL = frontend;
    jest.clearAllMocks();
    lookup.mockResolvedValue({ id: proof.accountId });
  });

  afterEach(() => {
    if (previousFrontend === undefined) delete process.env.FRONTEND_URL;
    else process.env.FRONTEND_URL = previousFrontend;
  });

  it('exposes only the platform routes with inherited Nest injection, guards and throttling', () => {
    expect(Reflect.getMetadata('path', Controller)).toBe('/auth/' + platform);
    expect(Reflect.getMetadata('design:paramtypes', Controller)).toEqual([
      NativeAuthHandoffService,
      UsersService,
    ]);
    expect(Reflect.getMetadata('__guards__', Controller)).toContain(
      ThrottlerRealIpGuard
    );
    for (const route of ['authorize', 'exchange'] as const) {
      expect(Reflect.getMetadata('path', controller[route])).toBe('/' + route);
      expect(
        Reflect.getMetadata('THROTTLER:LIMITdefault', controller[route])
      ).toBe(10);
      expect(
        Reflect.getMetadata('design:paramtypes', controller, route)[1].name
      ).toMatch(/NativeDto$/);
    }
  });

  it('requires the exact frontend origin and JSON for authorization', async () => {
    const cookies = { auth: 'browser-session' };
    await expect(
      controller.authorize(
        makeRequest({ origin: 'https://other.example.invalid' }, cookies),
        proof
      )
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      controller.authorize(makeRequest({}, cookies), proof)
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      controller.authorize(
        makeRequest({ origin: frontend }, cookies, false),
        proof
      )
    ).rejects.toMatchObject({ status: 415 });
    expect(lookup).not.toHaveBeenCalled();
    expect(handoff.issue).not.toHaveBeenCalled();
  });

  it('authorizes a live browser cookie, never a standalone Auth header', async () => {
    await expect(
      controller.authorize(
        makeRequest({ origin: frontend, auth: 'header-session' }),
        proof
      )
    ).rejects.toMatchObject({ status: 401 });
    expect(lookup).not.toHaveBeenCalled();
    const request = makeRequest(
      { origin: frontend, auth: 'header-session' },
      { auth: 'browser-session' }
    );
    await expect(controller.authorize(request, proof)).resolves.toEqual({
      code: exchange.code,
    });
    expect(lookup).toHaveBeenCalledWith(users, 'browser-session');
    expect(handoff.issue).toHaveBeenCalledWith(
      platform,
      'browser-session',
      proof
    );
  });

  it('refuses authorization if the signed-in browser account changed after consent was shown', async () => {
    lookup.mockResolvedValue({ id: 'another-browser-user' });
    const request = makeRequest(
      { origin: frontend },
      { auth: 'browser-session' }
    );
    await expect(controller.authorize(request, proof)).rejects.toMatchObject({
      status: 409,
    });
    expect(handoff.issue).not.toHaveBeenCalled();
  });

  it('requires the native client marker and issues only a secure, HttpOnly cookie', async () => {
    const response = { cookie: jest.fn() } as unknown as Response;
    await expect(
      controller.exchange(
        makeRequest({ 'x-postdelegate-client': 'android-twa' }),
        exchange,
        response
      )
    ).rejects.toMatchObject({ status: 403 });
    const other = platform === 'ios' ? 'android-native' : 'ios-native';
    await expect(
      controller.exchange(
        makeRequest({ 'x-postdelegate-client': other }),
        exchange,
        response
      )
    ).rejects.toMatchObject({ status: 403 });
    expect(handoff.consume).not.toHaveBeenCalled();

    const native = makeRequest({
      'x-postdelegate-client': `${platform}-native`,
    });
    await expect(
      controller.exchange(native, exchange, response)
    ).resolves.toEqual({});
    expect(handoff.consume).toHaveBeenCalledWith(platform, exchange);
    expect(lookup).toHaveBeenCalledWith(users, 'browser-session');
    expect(response.cookie).toHaveBeenCalledWith(
      'auth',
      'browser-session',
      expect.objectContaining({
        secure: true,
        httpOnly: true,
      })
    );
  });

  it('does not issue an auth cookie for a revoked browser session', async () => {
    lookup.mockResolvedValue(null);
    const response = { cookie: jest.fn() } as unknown as Response;
    const native = makeRequest({
      'x-postdelegate-client': `${platform}-native`,
    });
    await expect(
      controller.exchange(native, exchange, response)
    ).rejects.toMatchObject({ status: 401 });
    expect(response.cookie).not.toHaveBeenCalled();
  });
});
