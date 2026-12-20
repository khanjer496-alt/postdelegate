import { createHash } from 'node:crypto';
import { SecretCrypto } from '@gitroom/nestjs-libraries/database/prisma/secrets/secret.crypto';
import { ioRedis } from '@gitroom/nestjs-libraries/redis/redis.service';

// Neither an Apple credential nor an email address belongs in a Redis key.
// A provider login can be switched to a different PostDelegate account, so a
// grant follows the verified Apple subject, not the workspace or user row.
function grantKey(stage: 'pending' | 'active', value: string) {
  const hash = createHash('sha256').update(value).digest('hex');
  return 'postdelegate:apple:' + stage + ':' + hash;
}

// The shared client can wait indefinitely for reconnection. Grant retention
// is optional, account deletion and authentication must still finish.
async function bounded<T>(operation: () => Promise<T>): Promise<T | undefined> {
  if (!process.env.REDIS_URL || ioRedis.status !== 'ready') return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      operation(),
      new Promise<undefined>((resolve) => {
        timer = setTimeout(() => resolve(undefined), 1500);
      }),
    ]);
  } catch {
    // Redis and crypto errors can contain arguments. Never surface them.
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

// New accounts take two requests. Only the identity token returns to the
// client. An abandoned signup leaves no persistent grant.
export async function stageAppleGrant(idToken: string, refreshToken: string) {
  if (!idToken || !refreshToken || typeof refreshToken !== 'string') return;
  await bounded(async () => {
    if (!SecretCrypto.isEnabled()) return;
    const key = grantKey('pending', idToken);
    await ioRedis.set(key, SecretCrypto.encrypt(refreshToken, key), 'EX', 600);
  });
}

// Called only after Apple's identity token has been verified and associated
// with a real PostDelegate account. Direct identity tokens never overwrite a
// grant from the server's code exchange.
export async function rememberAppleGrant(idToken: string, subject: string) {
  if (!idToken || !subject) return;
  const pending = grantKey('pending', idToken);
  const active = grantKey('active', subject);
  const token = await bounded(async () => {
    if (!SecretCrypto.isEnabled()) return;
    const value = await ioRedis.getdel(pending);
    if (!SecretCrypto.isEncrypted(value)) return;
    return SecretCrypto.encrypt(SecretCrypto.decrypt(value, pending), active);
  });
  if (SecretCrypto.isEncrypted(token)) {
    // Match the longest PostDelegate login lifetime and bound retention if
    // a user never signs in again.
    await bounded(() => ioRedis.set(active, token, 'EX', 365 * 24 * 60 * 60));
  }
}

export async function takeAppleGrant(subject: string) {
  if (!subject) return;
  return bounded(async () => {
    const key = grantKey('active', subject);
    const value = await ioRedis.getdel(key);
    if (SecretCrypto.isEncrypted(value)) {
      return SecretCrypto.decrypt(value, key);
    }
  });
}
