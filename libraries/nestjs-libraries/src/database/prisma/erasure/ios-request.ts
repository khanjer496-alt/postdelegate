import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { link, lstat, mkdir, open, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { v5 as uuidv5 } from 'uuid';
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

// One private inbox entry per account, even across concurrent confirmations,
// process restarts and key rotation. Its id is a locator, never authority.
export const iosReviewId = (userId: string) =>
  uuidv5('postdelegate:ios:manual-review:v1:' + userId, uuidv5.URL);

export interface IosReviewRequest extends IosErasureRequest {
  identity: string;
  billingScope: string;
  hasSubscription: boolean;
}

export class IosReviewScopeChanged extends Error {}

export const iosReviewIdentity = (user: {
  id: string;
  providerName: string;
  providerId: string | null;
  createdAt: Date;
}) =>
  createHash('sha256')
    .update(
      JSON.stringify([
        user.id,
        user.createdAt,
        user.providerName,
        user.providerId,
      ])
    )
    .digest('hex');

export const sameReviewScope = (
  a: IosReviewRequest,
  b: Omit<IosReviewRequest, 'id' | 'requestedAt'>
) =>
  a.identity === b.identity &&
  a.userId === b.userId &&
  a.email === b.email &&
  a.workspaceId === b.workspaceId &&
  a.hasSubscription === b.hasSubscription &&
  a.billingScope === b.billingScope &&
  JSON.stringify(a.ownedIds) === JSON.stringify(b.ownedIds);

export const iosTombstone = (request: IosErasureRequest) => {
  const digest = createHash('md5')
    .update(request.email.toLowerCase())
    .digest('hex');
  return `deleted_${digest}_ios_${request.id}`;
};

export const validIosRequestId = (id: string) =>
  /^[a-f0-9]{8}-[a-f0-9]{4}-[45][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(
    id
  );

// Never fall back to ephemeral storage. Only the service account may access
// this directory. /config is the persistent volume shared with erase-account.
export class IosErasureQueue {
  constructor(private readonly root = '/config') {}

  private async directory(create = false, review = false) {
    const dir = join(
      this.root,
      review ? 'erasure-reviews' : 'erasure-requests'
    );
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

  async stage(
    data: Omit<IosErasureRequest, 'id' | 'requestedAt'>,
    review?: IosReviewRequest
  ) {
    const request: IosErasureRequest = {
      ...data,
      id: review?.id || randomUUID(),
      requestedAt: review?.requestedAt || new Date().toISOString(),
    };
    // Creation is also an exclusive claim for a reviewed request. Never
    // overwrite an earlier operator's in-progress or already committed work.
    await this.writeNew(request, false);
    return request;
  }

  async stageReview(data: Omit<IosReviewRequest, 'id' | 'requestedAt'>) {
    const request = {
      ...data,
      id: iosReviewId(data.userId),
      requestedAt: new Date().toISOString(),
    };
    try {
      await this.writeNew(request, true);
      return request;
    } catch (err: any) {
      if (err?.code !== 'EEXIST') throw err;
      const existing = await this.readReview(request.id);
      if (!sameReviewScope(existing, data))
        throw new IosReviewScopeChanged('Pending iOS review scope changed');
      return existing;
    }
  }

  private async writeNew(request: IosErasureRequest, review: boolean) {
    const sealed = SecretCrypto.encrypt(
      JSON.stringify(request),
      (review ? 'ios-review:' : 'ios-erasure:') + request.id
    );
    if (!SecretCrypto.isEncrypted(sealed))
      throw new Error('Erasure encryption unavailable');
    const dir = await this.directory(true, review);
    const tmp = join(dir, '.' + randomUUID());
    const file = await open(tmp, 'wx', 0o600);
    try {
      await file.writeFile(sealed);
      await file.sync();
      await link(tmp, join(dir, request.id));
    } finally {
      await file.close();
      await unlink(tmp);
    }
    const folder = await open(dir, 'r');
    try {
      await folder.sync();
    } finally {
      await folder.close();
    }
  }

  async read(id: string): Promise<IosErasureRequest> {
    return this.load(id, false);
  }

  async readReview(id: string): Promise<IosReviewRequest> {
    const review = (await this.load(id, true)) as IosReviewRequest;
    if (iosReviewId(review.userId) !== id || !review.identity)
      throw new Error('Invalid iOS review');
    return review;
  }

  async pendingReview(userId: string) {
    try {
      return await this.readReview(iosReviewId(userId));
    } catch (err: any) {
      if (err?.code !== 'ENOENT') throw err;
      return undefined;
    }
  }

  private async load(id: string, review: boolean): Promise<IosErasureRequest> {
    if (!validIosRequestId(id)) throw new Error('Invalid iOS request id');
    const file = await open(
      join(await this.directory(false, review), id),
      constants.O_RDONLY | constants.O_NOFOLLOW
    );
    try {
      let stat = await file.stat();
      // A concurrent reader may see the temporary hardlink for one turn.
      for (let retry = 0; stat.nlink === 2 && retry < 5; retry++) {
        await new Promise((resolve) => setTimeout(resolve, 10));
        stat = await file.stat();
      }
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
        SecretCrypto.decrypt(
          value,
          (review ? 'ios-review:' : 'ios-erasure:') + id
        )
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

  async removeReview(id: string) {
    if (!validIosRequestId(id)) throw new Error('Invalid iOS request id');
    await unlink(join(await this.directory(false, true), id));
  }
}
