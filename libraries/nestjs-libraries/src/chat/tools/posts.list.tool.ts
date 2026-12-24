import { AgentToolInterface } from '@gitroom/nestjs-libraries/chat/agent.tool.interface';
import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import { Injectable } from '@nestjs/common';
import { PostsService } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.service';
import { checkAuth } from '@gitroom/nestjs-libraries/chat/auth.context';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';

dayjs.extend(utc);

const parseSettings = (settings: string | null) => {
  try {
    return JSON.parse(settings || '{}');
  } catch (err) {
    return {};
  }
};

@Injectable()
export class PostsListTool implements AgentToolInterface {
  constructor(private _postsService: PostsService) {}
  name = 'postsListTool';

  run() {
    return createTool({
      id: 'postsListTool',
      mcp: {
        annotations: {
          title: 'List Posts',
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        },
      },
      description: `
Lists the workspace's posts whose publish date is between two dates (the same data as the "List Posts" API endpoint), whatever their state (scheduled, draft, published or errored).
startDate and endDate are required, in UTC; a window from now to a year ahead covers all upcoming posts. The result is not paginated, so a shorter window returns less text. Optional customer limits the list to one group's channels.
Each item has the post id, its publish date, state, error (for errored posts), content, channel and current platform settings, plus a follow-up warning and the publishing dispatch status when they exist. Only the main post of each thread is listed; its comments and media are not included. An unpublished post that waits in the Review inbox is listed with state DRAFT.
completionLabel, when present, summarizes the outcome. For example, "Sent to TikTok inbox" means the creator can finish the post in TikTok.
`,
      inputSchema: z.object({
        startDate: z
          .string()
          .describe('Start of the window (UTC), for example 2026-07-20T00:00:00'),
        endDate: z
          .string()
          .describe('End of the window (UTC), for example 2026-08-20T00:00:00'),
        customer: z
          .string()
          .optional()
          .describe('Optional customer (group) id to filter the channels by'),
      }),
      outputSchema: z.object({
        output: z.object({
          posts: z.array(
            z.object({
              id: z
                .string()
                .describe('The post id'),
              publishDate: z.string().describe('UTC time'),
              state: z.string().describe('QUEUE, DRAFT, PUBLISHED or ERROR'),
              completionLabel: z.string().optional().describe('Provider-specific completion such as Sent to TikTok inbox'),
              error: z
                .string()
                .nullable()
                .describe(
                  'Curated failure message for errored posts, null otherwise'
                ),
              warning: z.string().optional().describe('Ancillary follow-up warning; a PUBLISHED post remains published'),
              dispatch: z.object({ generation: z.number(), status: z.string(), code: z.string().nullable() }).optional().describe('Tracked workflow dispatch only; CONFIRMED is not proof of provider publication'),
              content: z.string(),
              settings: z
                .any()
                .describe('The post current provider settings'),
              group: z.string(),
              integrationId: z.string(),
              platform: z.string(),
              integrationName: z.string(),
            })
          ),
        }),
      }),
      execute: async (inputData, context) => {
        checkAuth(inputData, context);
        const organizationId = JSON.parse(
          (context?.requestContext as any)?.get('organization') as string
        ).id;

        const posts = await this._postsService.getPosts(organizationId, {
          startDate: inputData.startDate,
          endDate: inputData.endDate,
          customer: inputData.customer,
        } as any);

        const dispatches = await this._postsService.getMcpDispatchStatuses(organizationId, (posts || []).map(p => p.id));
        const dispatchByPost = new Map(dispatches.map(row => [row.postId, { generation: row.generation, status: row.dispatchState, code: row.dispatchErrorCode }]));
        const warnings = await this._postsService.getMcpWarnings(organizationId, (posts || []).map(p => p.id));
        const warningByPost = new Map(warnings.map(warning => [warning.segmentPostId, warning.followUpWarning]));
        return {
          output: {
            posts: (posts || []).map((p: any) => {
              const completionLabel = p.state === 'PUBLISHED'
                ? this._postsService.publishedLabel(p, p.settings)
                : undefined;
              return {
                id: p.id,
                publishDate: dayjs(p.publishDate)
                  .utc()
                  .format('YYYY-MM-DDTHH:mm:ss'),
                state: p.state,
                ...(completionLabel ? { completionLabel } : {}),
                error: p.error ?? null,
                ...(warningByPost.has(p.id) ? { warning: warningByPost.get(p.id) } : {}),
                ...(dispatchByPost.has(p.id) ? { dispatch: dispatchByPost.get(p.id) } : {}),
                content: p.content || '',
                settings: parseSettings(p.settings),
                group: p.group,
                integrationId: p.integration?.id,
                platform: p.integration?.providerIdentifier,
                integrationName: p.integration?.name,
              };
            }),
          },
        };
      },
    });
  }
}
