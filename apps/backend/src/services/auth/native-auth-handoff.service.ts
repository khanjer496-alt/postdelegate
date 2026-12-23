import type { NativePlatform } from '@gitroom/helpers/utils/native.auth';
import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { ioRedis } from '@gitroom/nestjs-libraries/redis/redis.service';
import type {
  AuthorizeNativeDto,
  ExchangeNativeDto,
} from '@gitroom/nestjs-libraries/dtos/auth/native-auth-handoff.dto';

const TTL_SECONDS = 90;
const REDIS_TIMEOUT_MS = 2_000;

const CONSUME_CODE = `
  local value = redis.call('GET', KEYS[1])
  if not value then return false end
  local handoff = cjson.decode(value)
  if handoff.challenge ~= ARGV[1] or handoff.state ~= ARGV[2] then
    return false
  end
  redis.call('DEL', KEYS[1])
  return handoff.session
`;

const codeKey = (platform: NativePlatform, code: string) =>
  `postdelegate:${platform}-auth:${createHash('sha256')
    .update(code)
    .digest('hex')}`;

@Injectable()
export class NativeAuthHandoffService {
  async issue(
    platform: NativePlatform,
    session: string,
    { challenge, state }: Pick<AuthorizeNativeDto, 'challenge' | 'state'>
  ) {
    const code = randomBytes(32).toString('base64url');
    const stored = await this.withRedis(() =>
      ioRedis.set(
        codeKey(platform, code),
        JSON.stringify({ challenge, state, session }),
        'EX',
        TTL_SECONDS,
        'NX'
      )
    );
    if (stored !== 'OK') {
      throw new ServiceUnavailableException('App sign-in is unavailable');
    }
    return code;
  }

  async consume(
    platform: NativePlatform,
    { code, state, verifier }: ExchangeNativeDto
  ) {
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    const session = await this.withRedis(() =>
      ioRedis.eval(CONSUME_CODE, 1, codeKey(platform, code), challenge, state)
    );
    return typeof session === 'string' ? session : null;
  }

  private async withRedis<T>(operation: () => Promise<T>): Promise<T> {
    if (!process.env.REDIS_URL || ioRedis.status !== 'ready') {
      throw new ServiceUnavailableException('App sign-in is unavailable');
    }

    // The shared client can wait indefinitely for reconnection. Bound this
    // authentication request and give no Redis errors or arguments to callers.
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        operation(),
        new Promise<never>((_, reject) => {
          timeout = setTimeout(() => reject(), REDIS_TIMEOUT_MS);
        }),
      ]);
    } catch {
      throw new ServiceUnavailableException('App sign-in is unavailable');
    } finally {
      clearTimeout(timeout);
    }
  }
}
