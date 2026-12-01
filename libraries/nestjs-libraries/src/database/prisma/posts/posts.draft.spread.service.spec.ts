import { BadRequestException } from '@nestjs/common';
import type { BestTimesResponse } from '@gitroom/nestjs-libraries/database/prisma/analytics/analytics.service';

jest.mock('@gitroom/nestjs-libraries/database/prisma/analytics/analytics.service', () => ({
  AnalyticsService: class {},
  BEST_TIMES_MIN_BUCKET_POSTS: 2,
}));
jest.mock('@gitroom/nestjs-libraries/database/prisma/integrations/integration.service', () => ({
  IntegrationService: class {},
}));
jest.mock('@gitroom/nestjs-libraries/database/prisma/posts/posts.repository', () => ({
  PostsRepository: class {},
  WeeklyDraftSlotTakenException: class extends jest.requireActual('@nestjs/common').ConflictException {
    constructor() {
      super('This time slot was taken.');
    }
  },
}));
jest.mock('@gitroom/nestjs-libraries/database/prisma/posts/posts.service', () => ({
  PostsService: class {},
  PostingTimeUnavailableException: class extends jest.requireActual('@nestjs/common').BadRequestException {},
}));
jest.mock('@gitroom/nestjs-libraries/database/prisma/media/media.service', () => ({
  MediaService: class {},
}));
jest.mock('@gitroom/nestjs-libraries/integrations/integration.manager', () => ({
  IntegrationManager: class {},
}));

import { PostsDraftSpreadService, weeklyDraftSlots } from './posts.draft.spread.service';
import { WeeklyDraftSlotTakenException } from './posts.repository';
import { PostingTimeUnavailableException } from './posts.service';

const now = new Date('2026-11-30T08:00:00.000Z');
const minuteOf = (iso: string) => Math.floor(new Date(iso).getTime() / 60_000);

function bestTimes(...buckets: Array<[number, number, number]>): BestTimesResponse {
  const heatmap = Array.from({ length: 7 }, () => Array(24).fill(0));
  const counts = Array.from({ length: 7 }, () => Array(24).fill(0));
  for (const [weekday, hour, score] of buckets) {
    heatmap[weekday][hour] = score;
    counts[weekday][hour] = 2;
  }
  return {
    timezone: 'Asia/Kathmandu',
    basis: 'engagement',
    posts: 20,
    required: 10,
    bestDays: [],
    bestHours: [],
    heatmap,
    counts,
  };
}

describe('weekly calendar slots', () => {
  it('uses local engagement hours and avoids occupied slots in a fractional-offset timezone', () => {
    const slots = weeklyDraftSlots(
      now,
      'Asia/Kathmandu',
      bestTimes([1, 16, 5], [2, 16, 4], [3, 16, 3]),
      [480, 570],
      new Set([minuteOf('2026-11-30T10:15:01.000Z')])
    );
    expect(slots.slice(0, 2).map(({ date }) => date.toISOString())).toEqual([
      '2026-12-01T10:15:00.000Z',
      '2026-12-02T10:15:00.000Z',
    ]);
    expect(slots.every(({ date }) => (
      date.getTime() > now.getTime() + 5 * 60_000 &&
      date.getTime() < now.getTime() + 7 * 24 * 60 * 60_000
    ))).toBe(true);
  });

  it('keeps configured posting slots and skips local clock hours that did not exist', () => {
    const slots = weeklyDraftSlots(
      new Date('2026-03-08T05:10:00.000Z'),
      'America/New_York',
      bestTimes([0, 2, 7], [0, 3, 4]),
      [720],
      new Set()
    );
    expect(slots.filter(({ score }) => score > 0).map(({ date, score }) => ({
      iso: date.toISOString(), score,
    }))).toEqual([{ iso: '2026-03-08T07:00:00.000Z', score: 4 }]);
    expect(slots.some(({ date, score }) => (
      date.toISOString() === '2026-03-08T12:00:00.000Z' && score === 0
    ))).toBe(true);
  });
});

describe('PostsDraftSpreadService', () => {
  beforeEach(() => jest.useFakeTimers().setSystemTime(now));
  afterEach(() => jest.useRealTimers());

  it('uses different days, preserves approvals, and reports unavailable selections', async () => {
    const posts = {
      scheduleWeeklyDraft: jest.fn()
        .mockResolvedValueOnce({ status: 'in_review', used: 0 })
        .mockRejectedValueOnce(new BadRequestException('Finish editing this draft.'))
        .mockRejectedValueOnce(new WeeklyDraftSlotTakenException())
        .mockRejectedValueOnce(new PostingTimeUnavailableException('This slot is too close to another post.'))
        .mockResolvedValueOnce({ status: 'scheduled', used: 1 })
        .mockResolvedValueOnce({ status: 'scheduled', used: 1 }),
    };
    const repository = {
      getPublishDatesOfIntegrations: jest.fn().mockResolvedValue([]),
      getDraftsForSpread: jest.fn().mockResolvedValue(
        ['held', 'incomplete', 'collision', 'valid'].map((id) => ({ id, integrationId: 'channel-1' }))
      ),
    };
    const analytics = { getBestTimes: jest.fn().mockResolvedValue(bestTimes(
      [1, 14, 4], [1, 15, 2], [2, 14, 3], [3, 14, 2]
    )) };
    const channels = { findFreeDateTime: jest.fn().mockResolvedValue([660]) };
    const service = new PostsDraftSpreadService(
      posts as any,
      repository as any,
      analytics as any,
      channels as any
    );
    const actor = { type: 'user' as const, userId: 'member-1' };

    expect(await service.spread('workspace', {
      postIds: ['held', 'incomplete', 'missing', 'collision', 'valid'], timezone: 'UTC',
    }, actor, 4)).toEqual([
      { id: 'held', status: 'in_review', date: '2026-11-30T14:00:00.000Z' },
      { id: 'incomplete', status: 'skipped', message: 'Finish editing this draft.' },
      { id: 'missing', status: 'skipped', message: expect.stringContaining('no longer available') },
      { id: 'collision', status: 'scheduled', date: '2026-12-01T11:00:00.000Z' },
      { id: 'valid', status: 'scheduled', date: '2026-12-02T11:00:00.000Z' },
    ]);
    expect(posts.scheduleWeeklyDraft).toHaveBeenCalledTimes(6);
    expect(posts.scheduleWeeklyDraft).toHaveBeenNthCalledWith(
      4, 'workspace', 'collision', new Date('2026-12-02T14:00:00.000Z'), actor, 4
    );
    expect(posts.scheduleWeeklyDraft).toHaveBeenLastCalledWith(
      'workspace', 'valid', new Date('2026-12-02T11:00:00.000Z'), actor, 3
    );
    expect(analytics.getBestTimes).toHaveBeenCalledWith('workspace', 90, 'UTC', now);
  });
});
