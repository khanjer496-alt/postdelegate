import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash } from 'node:crypto';
import { Redis } from 'ioredis';
import {
  PROVIDER_PUBLICATION_STAGES,
  type ProviderPublicationStage,
} from '@gitroom/nestjs-libraries/dtos/posts/post.status.timeline.dto';

const TTL_SECONDS = 30 * 60;
const COMMAND_TIMEOUT_MS = 100;
const stages = new Set<string>(PROVIDER_PUBLICATION_STAGES);
const terminalStages = new Set<ProviderPublicationStage>([
  'inbox_delivered',
  'published',
  'publicly_available',
  'refused',
]);
type ScheduleRevision = { scheduledFor: number; updatedAt: number };
const schedule = new AsyncLocalStorage<Map<string, ScheduleRevision>>();

type Channel = { id: string; organizationId: string };
type ProgressEvent = { stage: ProviderPublicationStage; at: number };
type Snapshot = {
  attempt: string;
  startedAt: number;
  scheduledFor: number;
  revisionAt: number;
  events: ProgressEvent[];
};

type Target = Channel & {
  postId: string;
  publishDate: Date;
  updatedAt: Date;
};

type RedisCommands = Pick<Redis, 'eval' | 'get'>;

function namespace(channel: Channel) {
  // The two keys needed by the submit script share a Redis cluster slot.
  return `post-publication:{${channel.organizationId}}:${channel.id}`;
}

function attemptKey(publishId: string) {
  return createHash('sha256').update(publishId).digest('hex');
}

const registerAttempt = `
  local next = cjson.decode(ARGV[1])
  local current = redis.call('GET', KEYS[1])
  if current then
    local previous = cjson.decode(current)
    if previous.revisionAt > next.revisionAt or
      (previous.revisionAt == next.revisionAt and previous.startedAt >= next.startedAt) then
      return
    end
  end
  local attempt = cjson.decode(redis.call('GET', KEYS[2]) or '{}')
  for _, event in ipairs(attempt.events or {}) do
    table.insert(next.events, event)
  end
  redis.call('SET', KEYS[1], cjson.encode(next), 'EX', ARGV[3])
  redis.call('SET', KEYS[2], cjson.encode({ postId = ARGV[2] }), 'EX', ARGV[3])
`;

// A status activity on another worker can run before the detached submit
// write arrives. Keep only its bounded stages under that same attempt key
// briefly, so registration can add them without associating the wrong post.
const resolveObservation = `
  local value = redis.call('GET', KEYS[1])
  local attempt = value and cjson.decode(value) or { events = {} }
  if attempt.postId then return attempt.postId end
  for _, event in ipairs(attempt.events) do
    if event.stage == ARGV[1] or ARGV[3]:find('|' .. event.stage .. '|', 1, true) then
      return
    end
  end
  table.insert(attempt.events, { stage = ARGV[1], at = tonumber(ARGV[2]) })
  if value then
    redis.call('SET', KEYS[1], cjson.encode(attempt), 'KEEPTTL')
  else
    redis.call('SET', KEYS[1], cjson.encode(attempt), 'EX', 30)
  end
`;

const appendObservation = `
  local current = redis.call('GET', KEYS[1])
  if not current then return end
  local snapshot = cjson.decode(current)
  if snapshot.attempt ~= ARGV[1] then return end
  for _, event in ipairs(snapshot.events) do
    if event.stage == ARGV[2] or ARGV[4]:find('|' .. event.stage .. '|', 1, true) then
      return
    end
  end
  table.insert(snapshot.events, { stage = ARGV[2], at = tonumber(ARGV[3]) })
  redis.call('SET', KEYS[1], cjson.encode(snapshot), 'KEEPTTL')
`;

export class PublicationProgressStore {
  constructor(private readonly client: RedisCommands | undefined) {}

  async submitted(
    channel: Channel,
    postId: string,
    publishId: unknown,
    startedAt: number,
    revision: ScheduleRevision
  ) {
    if (
      !this.client ||
      typeof publishId !== 'string' ||
      !publishId ||
      !Number.isFinite(revision.scheduledFor) ||
      !Number.isFinite(revision.updatedAt)
    ) {
      return;
    }

    try {
      const attempt = attemptKey(publishId);
      const prefix = namespace(channel);
      const snapshot: Snapshot = {
        attempt,
        startedAt,
        scheduledFor: revision.scheduledFor,
        revisionAt: revision.updatedAt,
        events: [{ stage: 'submitted', at: Date.now() }],
      };
      await this.client.eval(
        registerAttempt,
        2,
        `${prefix}:post:${postId}`,
        `${prefix}:attempt:${attempt}`,
        JSON.stringify(snapshot),
        postId,
        TTL_SECONDS
      );
    } catch {
      // Observing an accepted submission must not change the publish outcome.
    }
  }

  async observed(
    channel: Channel,
    publishId: unknown,
    stage: ProviderPublicationStage
  ) {
    if (!this.client || typeof publishId !== 'string' || !publishId) {
      return;
    }

    try {
      const attempt = attemptKey(publishId);
      const prefix = namespace(channel);
      const at = Date.now();
      const terminal = `|${[...terminalStages].join('|')}|`;
      const postId = await this.client.eval(
        resolveObservation,
        1,
        `${prefix}:attempt:${attempt}`,
        stage,
        at,
        terminal
      );
      if (typeof postId !== 'string' || !postId) {
        return;
      }
      await this.client.eval(
        appendObservation,
        1,
        `${prefix}:post:${postId}`,
        attempt,
        stage,
        at,
        terminal
      );
    } catch {
      // A status observation is independent of the actual status check.
    }
  }

  async read(target: Target) {
    if (!this.client) {
      return [];
    }

    try {
      const value = await this.client.get(
        `${namespace(target)}:post:${target.postId}`
      );
      if (!value) {
        return [];
      }

      const snapshot: Snapshot = JSON.parse(value);
      if (
        snapshot.scheduledFor !== target.publishDate.getTime() ||
        snapshot.revisionAt !== target.updatedAt.getTime() ||
        snapshot.startedAt < Date.now() - TTL_SECONDS * 1000 ||
        !Array.isArray(snapshot.events)
      ) {
        return [];
      }

      return snapshot.events
        .slice(0, PROVIDER_PUBLICATION_STAGES.length)
        .filter(({ stage, at }) => stages.has(stage) && Number.isFinite(at))
        .map(({ stage, at }) => ({ stage, at: new Date(at).toISOString() }));
    } catch {
      return [];
    }
  }
}

const disabledStore = new PublicationProgressStore(undefined);
let store: PublicationProgressStore | undefined;

export function publicationProgress() {
  if (!process.env.REDIS_URL) {
    return disabledStore;
  }
  if (!store) {
    // Use a separate connection. The shared Redis client can wait indefinitely
    // and replay queued operations after disconnect. Neither is safe between
    // TikTok accepting an upload and the activity returning its receipt.
    try {
      const client = new Redis(process.env.REDIS_URL, {
        commandTimeout: COMMAND_TIMEOUT_MS,
        connectTimeout: 1000,
        autoResendUnfulfilledCommands: false,
        enableOfflineQueue: false,
        maxRetriesPerRequest: 0,
      });
      client.on('error', () => undefined);
      store = new PublicationProgressStore(client);
    } catch {
      return disabledStore;
    }
  }
  return store;
}

// This worker-local context is not transmitted in workflow inputs, activity
// results, provider payloads, or to other workers.
export function withPublicationSchedule<T>(
  posts: { id: string; publishDate: Date; updatedAt: Date }[],
  run: () => T
) {
  // Warm the bounded telemetry connection before the provider request.
  publicationProgress();
  return schedule.run(
    new Map(
      posts.map((post) => [
        post.id,
        {
          scheduledFor: new Date(post.publishDate).getTime(),
          updatedAt: new Date(post.updatedAt).getTime(),
        },
      ])
    ),
    run
  );
}

export function publicationScheduledFor(postId: string) {
  return schedule.getStore()?.get(postId);
}
