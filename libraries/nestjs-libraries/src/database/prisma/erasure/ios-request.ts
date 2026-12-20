import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, mkdir, open, rename, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { SecretCrypto } from '../secrets/secret.crypto';

// A file alone never authorizes erasure. The committed, disabled account must
// carry this same random request id in its existing unique deletion suffix.
export interface IosErasureRequest {
  id: string;
  requestedAt: string;
  userId: string;
  workspaceId: string;
  ownedIds: string[];
  email: string; // encrypted at rest, used only for the completion notice
  pictureId: string | null;
}

export const iosTombstone = (request: IosErasureRequest) => {
  const digest = createHash('md5')
    .update(request.email.toLowerCase())
    .digest('hex');
  return `deleted_${digest}_ios_${request.id}`;
};

export const validIosRequestId = (id: string) =>
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(
    id
  );

// Never fall back to ephemeral storage. Only the service account may access
// this directory. /config is the persistent volume shared with erase-account.
export class IosErasureQueue {
  constructor(private readonly root = '/config') {}

  private async directory(create = false) {
    const dir = join(this.root, 'erasure-requests');
    const parent = await lstat(this.root);
    if (!parent.isDirectory() || parent.mode & 0o022) {
      throw new Error('Unsafe erasure storage');
    }
    if (create) await mkdir(dir, { recursive: true, mode: 0o700 });
    const stat = await lstat(dir);
    if (
      !stat.isDirectory() ||
      stat.uid !== process.getuid() ||
      (stat.mode & 0o777) !== 0o700
    ) {
      throw new Error('Unsafe erasure queue');
    }
    return dir;
  }

  async stage(data: Omit<IosErasureRequest, 'id' | 'requestedAt'>) {
    const request: IosErasureRequest = {
      ...data,
      id: randomUUID(),
      requestedAt: new Date().toISOString(),
    };
    const sealed = SecretCrypto.encrypt(
      JSON.stringify(request),
      'ios-erasure:' + request.id
    );
    if (!SecretCrypto.isEncrypted(sealed))
      throw new Error('Erasure encryption unavailable');
    const dir = await this.directory(true);
    const tmp = join(dir, '.' + request.id);
    const file = await open(tmp, 'wx', 0o600);
    try {
      await file.writeFile(sealed);
      await file.sync();
    } finally {
      await file.close();
    }
    await rename(tmp, join(dir, request.id));
    const folder = await open(dir, 'r');
    try {
      await folder.sync();
    } finally {
      await folder.close();
    }
    return request;
  }

  async read(id: string): Promise<IosErasureRequest> {
    if (!validIosRequestId(id)) throw new Error('Invalid iOS request id');
    const file = await open(
      join(await this.directory(), id),
      constants.O_RDONLY | constants.O_NOFOLLOW
    );
    try {
      const stat = await file.stat();
      if (
        !stat.isFile() ||
        stat.uid !== process.getuid() ||
        (stat.mode & 0o777) !== 0o600 ||
        stat.nlink !== 1
      ) {
        throw new Error('Unsafe erasure request');
      }
      const value = await file.readFile('utf8');
      if (!SecretCrypto.isEncrypted(value))
        throw new Error('Unsealed erasure request');
      const request = JSON.parse(
        SecretCrypto.decrypt(value, 'ios-erasure:' + id)
      );
      if (request.id !== id) throw new Error('Mismatched iOS request');
      return request;
    } finally {
      await file.close();
    }
  }

  async remove(id: string) {
    if (!validIosRequestId(id)) throw new Error('Invalid iOS request id');
    await unlink(join(await this.directory(), id));
  }
}
