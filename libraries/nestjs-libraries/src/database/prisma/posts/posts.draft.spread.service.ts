import { HttpException, Injectable, Logger } from '@nestjs/common';
import { createHash } from 'node:crypto';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';
import {
  AnalyticsService,
  BEST_TIMES_MIN_BUCKET_POSTS,
  type BestTimesResponse,
} from '@gitroom/nestjs-libraries/database/prisma/analytics/analytics.service';
import { stripHtmlValidation } from '@gitroom/helpers/utils/strip.html.validation';
import { IntegrationService } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.service';
import type { ApprovalActor } from '@gitroom/nestjs-libraries/database/prisma/approvals/approval.policy.service';
import {
  PostsRepository,
  WeeklyDraftSlotTakenException,
} from '@gitroom/nestjs-libraries/database/prisma/posts/posts.repository';
import {
  PostsService,
  PostingTimeUnavailableException,
} from '@gitroom/nestjs-libraries/database/prisma/posts/posts.service';
import { nextFreeSlots } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.bulk.videos.service';
import { isValidTimezone } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.import.service';
import type {
  DraftSpreadDto,
  DraftSpreadPreview,
  DraftSpreadResult,
} from '@gitroom/nestjs-libraries/dtos/posts/draft.spread.dto';

dayjs.extend(utc);
dayjs.extend(timezone);

const WEEK_DAYS = 7;
// Leave at least the same preparation time as the bulk video scheduler.
const MINIMUM_LEAD_MS = 5 * 60_000;

interface WeeklySlot {
  date: Date;
  day: string;
  score: number;
}

const minuteOf = (date: Date) => Math.floor(date.getTime() / 60_000);

export function weeklyDraftSlots(
  now: Date,
  tz: string,
  bestTimes: BestTimesResponse,
  postingMinutes: number[],
  occupied: Set<number>
): WeeklySlot[] {
  const until = dayjs.utc(now).add(WEEK_DAYS, 'day').valueOf();
  const after = now.getTime() + MINIMUM_LEAD_MS;
  const slots = new Map<number, WeeklySlot>();
  const add = (date: Date, score: number) => {
    const time = date.getTime();
    if (time <= after || time >= until || occupied.has(minuteOf(date))) {
      return;
    }
    const day = dayjs(date).tz(tz).format('YYYY-MM-DD');
    slots.set(time, { date, day, score });
  };

  for (const date of nextFreeSlots({
    times: postingMinutes,
    start: now,
    count: Number.POSITIVE_INFINITY,
    taken: occupied,
    days: WEEK_DAYS,
    now: now.getTime(),
  })) {
    add(date, 0);
  }

  if (bestTimes.basis === 'engagement') {
    const firstDay = dayjs.utc(dayjs(now).tz(tz).format('YYYY-MM-DD'));
    for (let offset = 0; offset <= WEEK_DAYS; offset++) {
      const day = firstDay.add(offset, 'day');
      bestTimes.heatmap[day.day()]?.forEach((score, hour) => {
        const posts = bestTimes.counts[day.day()]?.[hour] || 0;
        if (score <= 1 || posts < BEST_TIMES_MIN_BUCKET_POSTS) {
          return;
        }
        const date = dayjs.tz(day.hour(hour).format('YYYY-MM-DDTHH:mm:ss'), tz);
        // A skipped clock hour at the spring transition is not a best slot.
        if (date.hour() === hour) {
          add(date.toDate(), score);
        }
      });
    }
  }

  return [...slots.values()].sort(
    (first, second) =>
      second.score - first.score || first.date.getTime() - second.date.getTime()
  );
}

@Injectable()
export class PostsDraftSpreadService {
  private readonly _logger = new Logger(PostsDraftSpreadService.name);

  constructor(
    private readonly _posts: PostsService,
    private readonly _repository: PostsRepository,
    private readonly _analytics: AnalyticsService,
    private readonly _integrations: IntegrationService
  ) {}

  workspaceKey(orgId: string): string {
    return createHash('sha256')
      .update('postdelegate:weekly-draft-spread:')
      .update(orgId)
      .digest('hex');
  }

  async preview(orgId: string, postIds: string[]): Promise<DraftSpreadPreview[]> {
    const drafts = await this._repository.getDraftSpreadPreview(orgId, postIds);
    const byId = new Map(drafts.map((draft) => [draft.id, draft]));
    return postIds.flatMap((id) => {
      const draft = byId.get(id);
      return draft ? [{
        id,
        integrationId: draft.integrationId,
        channelName: draft.integration.name,
        text: stripHtmlValidation('normal', draft.content || '').trim().slice(0, 160),
        publishDate: draft.publishDate.toISOString(),
      }] : [];
    });
  }

  async spread(
    orgId: string,
    body: DraftSpreadDto,
    actor: Extract<ApprovalActor, { type: 'user' }>,
    remaining: number | null
  ): Promise<DraftSpreadResult[]> {
    const now = new Date();
    const until = dayjs.utc(now).add(WEEK_DAYS, 'day').toDate();
    const tz =
      body.timezone && isValidTimezone(body.timezone) ? body.timezone : 'UTC';
    const drafts = await this._repository.getDraftsForSpread(orgId, body.postIds);
    const channels = [...new Set(drafts.map((draft) => draft.integrationId))];
    const results: DraftSpreadResult[] = [];
    const selected = new Map(
      drafts.map((draft) => [draft.id, draft.integrationId])
    );
    const slotsByChannel = new Map<string, WeeklySlot[]>();
    const datesByDay = new Map<string, number>();

    if (channels.length) {
      const [data, scheduled, postingMinutes] = await Promise.all([
        this._analytics.getBestTimes(orgId, 90, tz, now),
        this._repository.getPublishDatesOfIntegrations(
          orgId,
          channels,
          now,
          until,
          true
        ),
        Promise.all(
          channels.map((channel) =>
            this._integrations.findFreeDateTime(orgId, channel)
          )
        ),
      ]);
      channels.forEach((channel, index) => {
        const taken = new Set(
          scheduled
            .filter((post) => post.integrationId === channel)
            .map((post) => minuteOf(post.publishDate))
        );
        slotsByChannel.set(
          channel,
          weeklyDraftSlots(now, tz, data, postingMinutes[index], taken)
        );
      });
    }

    for (const id of body.postIds) {
      const channel = selected.get(id);
      if (!channel) {
        results.push({
          id,
          status: 'skipped',
          message:
            'This draft is no longer available for scheduling. Check the calendar or Review inbox.',
        });
        continue;
      }
      const slots = slotsByChannel.get(channel)!;
      let unavailableMessage: string | undefined;
      for (;;) {
        // Prefer a less-used day, then the strongest slot on that day.
        const slot = slots.reduce<WeeklySlot | undefined>(
          (best, candidate) =>
            !best ||
            (datesByDay.get(candidate.day) ?? 0) < (datesByDay.get(best.day) ?? 0)
              ? candidate
              : best,
          undefined
        );
        if (!slot) {
          results.push({
            id,
            status: 'skipped',
            message: unavailableMessage ??
              'No free posting time is available on this channel in the next seven days.',
          });
          break;
        }

        try {
          const { status, used } = await this._posts.scheduleWeeklyDraft(
            orgId,
            id,
            slot.date,
            actor,
            remaining
          );
          results.push({ id, status, date: slot.date.toISOString() });
          slots.splice(slots.indexOf(slot), 1);
          datesByDay.set(slot.day, (datesByDay.get(slot.day) ?? 0) + 1);
          if (remaining !== null) {
            remaining -= used;
          }
          break;
        } catch (error) {
          // A slot blocked by an account limit or a concurrent move cannot
          // take any other draft on this channel either.
          if (
            error instanceof WeeklyDraftSlotTakenException ||
            error instanceof PostingTimeUnavailableException
          ) {
            slots.splice(slots.indexOf(slot), 1);
            unavailableMessage = error.message;
            continue;
          }
          const useful = error instanceof HttpException && error.getStatus() < 500;
          if (!useful) {
            this._logger.warn(`Could not spread draft ${id}: ${error}`);
          }
          results.push({
            id,
            status: 'skipped',
            message: useful
              ? error.message
              : 'Could not schedule this draft. Check the calendar before retrying.',
          });
          break;
        }
      }
    }

    return results;
  }
}
