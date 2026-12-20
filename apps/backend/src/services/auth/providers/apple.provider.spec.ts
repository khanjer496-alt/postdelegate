import 'reflect-metadata';
import { SecretCrypto } from '@gitroom/nestjs-libraries/database/prisma/secrets/secret.crypto';
import { ioRedis } from '@gitroom/nestjs-libraries/redis/redis.service';
import { AppleProvider, revokeAppleGrant } from './apple.provider';
import { rememberAppleGrant, stageAppleGrant, takeAppleGrant } from './apple.grant';

const mockStored = new Map<string, string>();
jest.mock('@gitroom/nestjs-libraries/redis/redis.service', () => ({
  ioRedis: {
    status: 'ready',
    set: jest.fn(async (key: string, value: string) => {
      mockStored.set(key, value);
      return 'OK';
    }),
    getdel: jest.fn(async (key: string) => {
      const value = mockStored.get(key);
      mockStored.delete(key);
      return value ?? null;
    }),
  },
}));
jest.mock('jsonwebtoken', () => ({
  decode: jest.fn(() => null),
  sign: jest.fn(() => 'fake-client-secret'),
}));

describe('Sign in with Apple revocation', () => {
  const original = process.env;
  const request = jest.fn();
  const originalFetch = global.fetch;
  const id = 'sample-id-token';
  const refresh = 'sample-refresh-grant';
  const subject = 'apple-subject';

  beforeEach(() => {
    process.env = {
      ...original,
      REDIS_URL: 'redis://mock',
      TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
      TOKEN_ENCRYPTION_KEY_PREVIOUS: '',
      APPLE_CLIENT_ID: 'example.app',
      APPLE_TEAM_ID: 'mock-team',
      APPLE_KEY_ID: 'mock-key',
      APPLE_PRIVATE_KEY: 'mock-key-value',
    };
    global.fetch = request;
    mockStored.clear();
    jest.clearAllMocks();
  });

  afterEach(() => {
    global.fetch = originalFetch;
    process.env = original;
  });

  it('stages only encrypted data and sends the grant only to Apple on deletion', async () => {
    request.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ id_token: id, refresh_token: refresh }),
    });
    await expect(new AppleProvider().getToken('one-time-code')).resolves.toBe(id);
    expect(ioRedis.set).toHaveBeenCalledWith(expect.any(String), expect.any(String), 'EX', 600);
    expect(await takeAppleGrant(subject)).toBeUndefined();
    await rememberAppleGrant('wrong-identity-token', subject);
    expect(mockStored.size).toEqual(1);
    await rememberAppleGrant(id, subject);
    expect(mockStored.size).toEqual(1);
    for (const [key, value] of (ioRedis.set as jest.Mock).mock.calls) {
      expect(key).not.toContain(id);
      expect(key).not.toContain(subject);
      expect(value).not.toContain(refresh);
      expect(SecretCrypto.isEncrypted(value)).toBe(true);
    }
    request.mockResolvedValueOnce({ status: 200 });
    await expect(revokeAppleGrant(subject)).resolves.toBe('complete');
    expect(request).toHaveBeenLastCalledWith(
      'https://appleid.apple.com/auth/revoke',
      expect.objectContaining({ method: 'POST', redirect: 'error' })
    );
    expect(Object.fromEntries(new URLSearchParams(request.mock.calls[1][1].body))).toEqual({
      client_id: 'example.app',
      client_secret: 'fake-client-secret',
      token: refresh,
      token_type_hint: 'refresh_token',
    });
    expect(mockStored.size).toBe(0);
    await expect(revokeAppleGrant(subject)).resolves.toBe('manual');
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('never stores a plaintext grant, even on self-hosted installs', async () => {
    delete process.env.TOKEN_ENCRYPTION_KEY;
    await stageAppleGrant(id, refresh);
    await rememberAppleGrant(id, subject);
    expect(ioRedis.set).not.toHaveBeenCalled();
    await expect(revokeAppleGrant(subject)).resolves.toBe('manual');
    expect(request).not.toHaveBeenCalled();
  });

  it('rejects ciphertext from another Apple identity', async () => {
    await stageAppleGrant(id, refresh);
    await rememberAppleGrant(id, subject);
    const grant = [...mockStored.values()][0];
    await stageAppleGrant('second-id', 'second-grant');
    await rememberAppleGrant('second-id', 'second-subject');
    const key = [...mockStored.keys()][1];
    mockStored.set(key, grant);
    await expect(revokeAppleGrant('second-subject')).resolves.toBe('manual');
    expect(request).not.toHaveBeenCalled();
  });

  it('still completes deletion if Redis or Apple is unavailable', async () => {
    (ioRedis.getdel as jest.Mock).mockRejectedValueOnce(new Error('connection lost'));
    await expect(revokeAppleGrant(subject)).resolves.toBe('manual');
    await stageAppleGrant(id, refresh);
    await rememberAppleGrant(id, subject);
    request.mockRejectedValueOnce(new Error('unavailable'));
    await expect(revokeAppleGrant(subject)).resolves.toBe('manual');
    expect(mockStored.size).toBe(0);
  });
});
