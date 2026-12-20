import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  IosErasureQueue,
  iosTombstone,
} from '@gitroom/nestjs-libraries/database/prisma/erasure/ios-request';
import { sendErasureCompletion } from './erase-account.notify';

describe('iPhone erasure queue and operator notification', () => {
  const env = { ...process.env };
  const scope = {
    userId: 'account',
    email: 'private@example.com',
    workspaceId: 'workspace',
    ownedIds: ['owned'],
    pictureId: 'avatar',
  };
  let root: string;
  let queue: IosErasureQueue;
  beforeEach(() => {
    process.env.TOKEN_ENCRYPTION_KEY = Buffer.alloc(32, 8).toString('base64');
    delete process.env.TOKEN_ENCRYPTION_KEY_PREVIOUS;
    process.env.EMAIL_FROM_ADDRESS = 'sender@example.com';
    process.env.EMAIL_FROM_NAME = 'Test';
    root = mkdtempSync(join(tmpdir(), 'ios-erasure-'));
    queue = new IosErasureQueue(root);
  });
  afterEach(() => {
    process.env = { ...env };
    rmSync(root, { recursive: true, force: true });
  });

  it('persists a private, tamper-evident request that survives a restart', async () => {
    const request = await queue.stage(scope);
    const dir = join(root, 'erasure-requests');
    const path = join(dir, request.id);
    expect(statSync(dir).mode & 0o777).toEqual(0o700);
    expect(statSync(path).mode & 0o777).toEqual(0o600);
    const sealed = readFileSync(path, 'utf8');
    expect(sealed).not.toContain(scope.email);
    expect(sealed).not.toContain(scope.workspaceId);
    expect(await new IosErasureQueue(root).read(request.id)).toEqual(request);
    expect(iosTombstone(request)).toContain('_ios_' + request.id);
    const other = await queue.stage(scope);
    writeFileSync(path, readFileSync(join(dir, other.id)));
    await expect(queue.read(request.id)).rejects.toThrow();
    writeFileSync(path, JSON.stringify(request));
    await expect(queue.read(request.id)).rejects.toThrow('Unsealed');
    await expect(queue.read('../file')).rejects.toThrow('Invalid');
  });

  it('atomically deduplicates concurrent manual requests and retains the original deadline on promotion', async () => {
    const data = {
      ...scope,
      hasSubscription: true,
      identity: 'principal',
      billingScope: 'plan',
    };
    const [a, b] = await Promise.all([
      queue.stageReview(data),
      queue.stageReview(data),
    ]);
    expect(a).toEqual(b);
    expect(await new IosErasureQueue(root).pendingReview(scope.userId)).toEqual(
      a
    );
    expect(await queue.pendingReview('other')).toBeUndefined();
    const dir = join(root, 'erasure-reviews');
    expect(statSync(dir).mode & 0o777).toBe(0o700);
    const path = join(dir, a.id);
    expect(statSync(path).mode & 0o777).toBe(0o600);
    expect(readFileSync(path, 'utf8')).not.toContain(scope.email);
    await expect(queue.read(a.id)).rejects.toThrow();
    await expect(
      queue.stageReview({ ...data, workspaceId: 'different' })
    ).rejects.toThrow('scope changed');
    const promoted = await queue.stage(scope, a);
    expect(promoted).toMatchObject({
      id: a.id,
      requestedAt: a.requestedAt,
      userId: scope.userId,
    });
    await expect(queue.stage(scope, a)).rejects.toMatchObject({
      code: 'EEXIST',
    });
    await queue.removeReview(a.id);
    expect(await queue.pendingReview(scope.userId)).toBeUndefined();
    expect(await queue.read(a.id)).toEqual(promoted);
  });

  it('never stages a plaintext request or follows a symlink', async () => {
    const configured = process.env.TOKEN_ENCRYPTION_KEY;
    delete process.env.TOKEN_ENCRYPTION_KEY;
    await expect(queue.stage(scope)).rejects.toThrow('encryption');
    process.env.TOKEN_ENCRYPTION_KEY = configured;
    symlinkSync(root, join(root, 'erasure-requests'));
    await expect(queue.stage(scope)).rejects.toThrow('Unsafe');
  });

  it('requires the matching completed receipt and removes the contact only after successful delivery', async () => {
    const sendEmail = jest.fn();
    const mail = {
      hasProvider: () => true,
      emailService: { sendEmail },
    } as any;
    const request = await queue.stage(scope);
    const file = 'erasure-abc.json';
    const notify = () => sendErasureCompletion(request.id, file, mail, root);
    const receipt = {
      iosRequestId: request.id,
      mode: 'erase',
      scope: 'ios-account',
      status: 'completed',
      users: [{ id: scope.userId, status: 'erased' }],
      organizations: [],
      finishedAt: new Date(),
    };
    mkdirSync(join(root, 'erasure-receipts'), { mode: 0o700 });
    const write = (data: object) =>
      writeFileSync(
        join(root, 'erasure-receipts', file),
        JSON.stringify(data),
        { mode: 0o600 }
      );
    write({ ...receipt, status: 'failed' });
    await expect(notify()).rejects.toThrow('Receipt');
    write({ ...receipt, iosRequestId: 'other' });
    await expect(notify()).rejects.toThrow('Receipt');
    expect(sendEmail).not.toHaveBeenCalled();
    write(receipt);
    sendEmail.mockRejectedValueOnce(
      new Error('provider error with private details')
    );
    await expect(notify()).rejects.toThrow('Request retained');
    expect(await queue.read(request.id)).toEqual(request);
    await notify();
    expect(sendEmail).toHaveBeenLastCalledWith(
      scope.email,
      expect.any(String),
      expect.any(String),
      'Test',
      'sender@example.com'
    );
    await expect(queue.read(request.id)).rejects.toThrow();
  });
});
