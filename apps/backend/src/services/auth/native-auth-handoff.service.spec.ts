import { createHash } from 'node:crypto';
import { ioRedis } from '@gitroom/nestjs-libraries/redis/redis.service';
import { NativeAuthHandoffService } from './native-auth-handoff.service';

jest.mock('@gitroom/nestjs-libraries/redis/redis.service', () => ({
  ioRedis: { status: 'ready', set: jest.fn(), eval: jest.fn() },
}));

const verifier = 'V'.repeat(43);
const challenge = createHash('sha256').update(verifier).digest('base64url');
const state = 'S'.repeat(43);
const proof = { challenge, state };

const set = ioRedis.set as jest.Mock;
const evaluate = ioRedis.eval as jest.Mock;
const service = new NativeAuthHandoffService();

let previousRedisUrl: string | undefined;

beforeEach(() => {
  previousRedisUrl = process.env.REDIS_URL;
  process.env.REDIS_URL = 'redis://unit-test.invalid';
  jest.resetAllMocks();
});

afterEach(() => {
  if (previousRedisUrl === undefined) delete process.env.REDIS_URL;
  else process.env.REDIS_URL = previousRedisUrl;
});

describe.each(['android', 'ios'] as const)('%s codes', (platform) => {
  it('stores a short-lived session under a key that only contains a hash of the code', async () => {
    set.mockResolvedValue('OK');
    const code = await service.issue(platform, 'browser-session', proof);
    expect(code).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(set).toHaveBeenCalledWith(
      `postdelegate:${platform}-auth:${createHash('sha256')
        .update(code)
        .digest('hex')}`,
      JSON.stringify({ challenge, state, session: 'browser-session' }),
      'EX',
      90,
      'NX'
    );
    expect(set.mock.calls[0][1]).not.toContain(code);
  });

  it('leaves the code available after a wrong verifier or state, then consumes it only once', async () => {
    const entries = new Map<string, string>();
    set.mockImplementation(async (key, value) => {
      entries.set(key, value);
      return 'OK';
    });
    evaluate.mockImplementation(
      async (script, keyCount, key, expectedChallenge, expectedState) => {
        expect(script).toContain("redis.call('DEL', KEYS[1])");
        expect(keyCount).toBe(1);
        const value = entries.get(key);
        if (!value) return null;
        const entry = JSON.parse(value);
        if (
          entry.challenge !== expectedChallenge ||
          entry.state !== expectedState
        ) {
          return null;
        }
        entries.delete(key);
        return entry.session;
      }
    );
    const code = await service.issue(platform, 'browser-session', proof);

    await expect(
      service.consume(platform, { code, state, verifier: 'X'.repeat(43) })
    ).resolves.toBeNull();
    await expect(
      service.consume(platform, { code, state: 'Z'.repeat(43), verifier })
    ).resolves.toBeNull();
    const exchange = { code, state, verifier };
    const other = platform === 'ios' ? 'android' : 'ios';
    await expect(service.consume(other, exchange)).resolves.toBeNull();
    const results = await Promise.all([
      service.consume(platform, exchange),
      service.consume(platform, exchange),
    ]);
    expect(results).toEqual(['browser-session', null]);
  });

  it('fails closed when Redis is unconfigured', async () => {
    delete process.env.REDIS_URL;
    await expect(
      service.issue(platform, 'browser-session', proof)
    ).rejects.toMatchObject({ status: 503 });
    await expect(
      service.consume(platform, { code: 'C'.repeat(43), state, verifier })
    ).rejects.toMatchObject({ status: 503 });
    expect(set).not.toHaveBeenCalled();
    expect(evaluate).not.toHaveBeenCalled();
  });
});
