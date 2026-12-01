import {
  PublicationProgressStore,
  withPublicationSchedule,
} from './publication.progress';
import {
  recordTikTokPublicationSubmission,
  recordTikTokPublishStatus,
} from './social/tiktok.publish.progress';
import * as progress from './publication.progress';

const publishDate = new Date('2026-11-30T10:00:00Z');
const startedAt = publishDate.getTime() + 1_000;
const revision = {
  scheduledFor: publishDate.getTime(),
  updatedAt: publishDate.getTime(),
};
const channel = { id: 'channel', organizationId: 'workspace' };
const target = {
  ...channel,
  postId: 'post',
  publishDate,
  updatedAt: publishDate,
};
const snapshot = JSON.stringify({
  attempt: 'internal-digest',
  startedAt,
  scheduledFor: publishDate.getTime(),
  revisionAt: publishDate.getTime(),
  events: [
    { stage: 'submitted', at: startedAt },
    { stage: 'downloading', at: startedAt + 5_000 },
    { stage: 'invalid', at: startedAt + 10_000 },
  ],
});
const tenantPostKey = 'post-publication:{workspace}:channel:post:post';

describe('PublicationProgressStore', () => {
  const get = jest.fn();
  const evaluate = jest.fn();
  const store = new PublicationProgressStore({ get, eval: evaluate });
  let clock: jest.SpyInstance;

  beforeEach(() => {
    get
      .mockReset()
      .mockImplementation(async (key) =>
        key === tenantPostKey ? snapshot : null
      );
    evaluate.mockReset().mockResolvedValue(null);
    clock = jest.spyOn(Date, 'now').mockReturnValue(startedAt + 20_000);
  });

  afterEach(() => clock.mockRestore());

  it('returns verified stages only within the current workspace, channel and scheduled attempt', async () => {
    await expect(store.read(target)).resolves.toEqual([
      { stage: 'submitted', at: '2026-11-30T10:00:01.000Z' },
      { stage: 'downloading', at: '2026-11-30T10:00:06.000Z' },
    ]);
    await expect(
      store.read({ ...target, organizationId: 'other' })
    ).resolves.toEqual([]);
    await expect(store.read({ ...target, id: 'other' })).resolves.toEqual([]);
    await expect(
      store.read({
        ...target,
        publishDate: new Date(publishDate.getTime() - 60_000),
      })
    ).resolves.toEqual([]);
    await expect(
      store.read({ ...target, updatedAt: new Date(startedAt + 500) })
    ).resolves.toEqual([]);
  });

  it('ignores an expired observation even when Redis still returns it', async () => {
    clock.mockReturnValue(startedAt + 31 * 60 * 1000);
    await expect(store.read(target)).resolves.toEqual([]);
  });

  it('atomically registers the current and correlation keys without storing the raw provider ID', async () => {
    await store.submitted(
      channel,
      'post',
      'provider-publish-id',
      startedAt,
      revision
    );
    const [script, keyCount, postKey, correlationKey, saved, postId, ttl] =
      evaluate.mock.calls[0];
    expect(script).toContain('previous.revisionAt > next.revisionAt');
    expect(script).toContain('previous.startedAt >= next.startedAt');
    expect(script).toContain('attempt.events or {}');
    expect(keyCount).toBe(2);
    expect(postKey).toBe(tenantPostKey);
    expect(correlationKey).toMatch(
      /^post-publication:\{workspace\}:channel:attempt:[a-f0-9]{64}$/
    );
    expect(saved).not.toContain('provider-publish-id');
    expect(postId).toBe('post');
    expect(ttl).toBe(1800);
  });

  it('passes the observed attempt digest to the atomic guard and preserves its TTL', async () => {
    evaluate.mockResolvedValueOnce('post');
    await store.observed(channel, 'provider-publish-id', 'uploading');
    const [, , postKey, digest, stage, at, terminal] = evaluate.mock.calls[1];
    expect(evaluate.mock.calls[0][2]).toBe(
      'post-publication:{workspace}:channel:attempt:' + digest
    );
    expect(postKey).toBe(tenantPostKey);
    expect(stage).toBe('uploading');
    expect(at).toBe(startedAt + 20_000);
    expect(terminal).toContain('|refused|');
    expect(evaluate.mock.calls[1][0]).toContain('snapshot.attempt ~= ARGV[1]');
    expect(evaluate.mock.calls[1][0]).toContain('KEEPTTL');
  });

  it('queues an observation for only its provider attempt if registration has not arrived yet', async () => {
    await store.observed(channel, 'id', 'refused');
    expect(evaluate).toHaveBeenCalledTimes(1);
    const [script, keyCount, key, stage] = evaluate.mock.calls[0];
    expect(keyCount).toBe(1);
    expect(key).toMatch(
      /^post-publication:\{workspace\}:channel:attempt:[a-f0-9]{64}$/
    );
    expect(stage).toBe('refused');
    expect(script).toContain("'EX', 30");
  });

  it('fails open when Redis rejects reads, registration, or a later stage write', async () => {
    get.mockRejectedValue(new Error('internal Redis error'));
    evaluate.mockRejectedValue(new Error('internal Redis error'));
    await expect(store.read(target)).resolves.toEqual([]);
    await expect(
      store.submitted(channel, 'post', 'id', startedAt, revision)
    ).resolves.toBeUndefined();
    await expect(
      store.observed(channel, 'id', 'published')
    ).resolves.toBeUndefined();

    evaluate.mockResolvedValueOnce('post');
    await expect(
      store.observed(channel, 'id', 'published')
    ).resolves.toBeUndefined();
    expect(evaluate).toHaveBeenCalledTimes(4);
  });
});

describe('worker/provider publication observations', () => {
  const submitted = jest.fn();
  const observed = jest.fn();
  let getStore: jest.SpyInstance;

  beforeEach(() => {
    submitted.mockReset().mockResolvedValue(undefined);
    observed.mockReset().mockResolvedValue(undefined);
    getStore = jest.spyOn(progress, 'publicationProgress').mockReturnValue({
      submitted,
      observed,
    } as unknown as PublicationProgressStore);
  });

  afterEach(() => getStore.mockRestore());

  it('associates submissions with the worker-local schedule and ignores calls outside it', async () => {
    await recordTikTokPublicationSubmission(channel, 'post', 'id', startedAt);
    expect(submitted).not.toHaveBeenCalled();
    await withPublicationSchedule(
      [{ id: 'post', publishDate, updatedAt: publishDate }],
      () => recordTikTokPublicationSubmission(channel, 'post', 'id', startedAt)
    );
    expect(submitted).toHaveBeenCalledWith(
      channel,
      'post',
      'id',
      startedAt,
      revision
    );
  });

  it('does not wait for either telemetry promise before returning to the provider', async () => {
    const pending = new Promise<void>(() => undefined);
    submitted.mockReturnValue(pending);
    observed.mockReturnValue(pending);
    expect(
      withPublicationSchedule(
        [{ id: 'post', publishDate, updatedAt: publishDate }],
        () =>
          recordTikTokPublicationSubmission(channel, 'post', 'id', startedAt)
      )
    ).toBeUndefined();
    expect(
      recordTikTokPublishStatus(channel, 'id', 'PROCESSING_UPLOAD')
    ).toBeUndefined();
    await Promise.resolve();
    expect(submitted).toHaveBeenCalledTimes(1);
    expect(observed).toHaveBeenCalledTimes(1);
  });

  it('distinguishes delivery, publication and verified public visibility from an unknown status', async () => {
    await recordTikTokPublishStatus(channel, 'id', 'PROCESSING_UPLOAD');
    await recordTikTokPublishStatus(channel, 'id', 'PROCESSING_DOWNLOAD');
    await recordTikTokPublishStatus(channel, 'id', 'UNKNOWN');
    await recordTikTokPublishStatus(channel, 'id', 'SEND_TO_USER_INBOX');
    await recordTikTokPublishStatus(channel, 'id', 'PUBLISH_COMPLETE');
    await recordTikTokPublishStatus(channel, 'id', 'PUBLISH_COMPLETE', '12345');
    await recordTikTokPublishStatus(channel, 'id', 'FAILED');
    expect(observed.mock.calls.map((args) => args[2])).toEqual([
      'uploading',
      'downloading',
      'inbox_delivered',
      'published',
      'publicly_available',
      'refused',
    ]);
  });
});
