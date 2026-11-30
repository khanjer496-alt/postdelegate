import { Redis } from 'ioredis';

// Create a mock Redis implementation for testing environments
class MockRedis {
  private data: Map<string, any> = new Map();
  private readonly counterExpiresAt = new Map<string, number>();

  private read(key: string) {
    const expiresAt = this.counterExpiresAt.get(key);
    if (expiresAt !== undefined && expiresAt <= Date.now()) {
      this.counterExpiresAt.delete(key);
      this.data.delete(key);
    }
    return this.data.get(key);
  }

  async get(key: string) {
    return this.read(key);
  }

  reserveCounter(key: string, limit: number, seconds: number) {
    const count = Number(this.read(key) ?? 0);
    if (count >= limit) {
      return false;
    }
    this.data.set(key, count + 1);
    if (count === 0) {
      this.counterExpiresAt.set(key, Date.now() + seconds * 1000);
    }
    return true;
  }

  async set(key: string, value: any) {
    this.counterExpiresAt.delete(key);
    this.data.set(key, value);
    return 'OK';
  }

  async del(...keys: string[]) {
    keys.forEach((key) => {
      this.data.delete(key);
      this.counterExpiresAt.delete(key);
    });
    return keys.length;
  }

  async incr(key: string) {
    const next = (Number(this.read(key)) || 0) + 1;
    this.data.set(key, next);
    return next;
  }

  async rpush(key: string, value: any) {
    this.data.set(key, [...(this.data.get(key) || []), value]);
    return this.data.get(key).length;
  }

  async lrange(key: string, start: number, end: number) {
    const list = this.data.get(key) || [];
    return list.slice(start, end === -1 ? undefined : end + 1);
  }

  async expire() {
    return 1;
  }

  // Plain expire/set do not track expiration in this fallback.
  async ttl() {
    return -1;
  }

  // Add other Redis methods as needed for your tests
}

// Use real Redis if REDIS_URL is defined, otherwise use MockRedis.
const redisUrl = process.env.REDIS_URL;
const mockRedis = redisUrl ? undefined : new MockRedis();
export const ioRedis = redisUrl
  ? new Redis(redisUrl, {
      maxRetriesPerRequest: null,
      connectTimeout: 10000,
    })
  : (mockRedis as unknown as Redis); // Type cast to Redis to maintain interface compatibility

const RESERVE_COUNTER = `
  local count = tonumber(redis.call('GET', KEYS[1]) or '0')
  if count >= tonumber(ARGV[1]) then
    return 0
  end
  local next = redis.call('INCR', KEYS[1])
  if next == 1 then
    redis.call('EXPIRE', KEYS[1], ARGV[2])
  end
  return 1
`;

// Check the limit and increment in one operation. Denied requests leave
// the shared counter alone so another caller may reserve its remaining share.
export async function reserveRedisCounter(
  key: string,
  limit: number,
  seconds: number
): Promise<boolean> {
  if (mockRedis) {
    return mockRedis.reserveCounter(key, limit, seconds);
  }
  return (await ioRedis.eval(RESERVE_COUNTER, 1, key, limit, seconds)) === 1;
}
