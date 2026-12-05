import { BadRequestException, Injectable } from '@nestjs/common';
import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import { AgentToolInterface } from '../agent.tool.interface';
import { checkAuth } from '../auth.context';
import { PostsService } from '../../database/prisma/posts/posts.service';
import { schedulePostInputSchema, toMedia } from './integration.schedule.post';

@Injectable()
export class PostPreflightTool implements AgentToolInterface {
  constructor(private readonly posts: PostsService) {}
  name = 'postPreflightTool';
  optionalOnSelfHosted = true;
  run() {
    return createTool({
      id: this.name,
      description: `
Checks proposed posts without saving anything: no post is created, no short link is generated, no credentials are refreshed, no media is imported and nothing is published.
Input: the same shape as integrationSchedulePostTool, with 1 to 100 socialPost items.
Returns one result per channel post with index (its socialPost item), channel, checkedAt, status, the individual checks (each with field, status VALID, INVALID or UNKNOWN, message and an optional fix) and, once the media is confirmed in the library, inputHash and configHash. A result's status is INVALID when any check is INVALID and UNKNOWN otherwise, because some checks cannot be settled before saving: live provider authorization (never checked here), media readiness, and the final length of text whose links would be shortened. Results describe the input at checkedAt only; saving and publishing run the checks again on the final text.
`,
      mcp: {
        annotations: {
          title: 'Check Proposed Posts',
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        },
      },
      inputSchema: schedulePostInputSchema.extend({
        socialPost: schedulePostInputSchema.shape.socialPost.min(1).max(100),
      }),
      outputSchema: z.object({ output: z.array(z.any()) }),
      execute: async (input, context) => {
        checkAuth(input, context);
        const orgId = JSON.parse(
          (context?.requestContext as any)?.get('organization')
        ).id;
        const output = [];
        for (const [index, channel] of input.socialPost.entries()) {
          // the settings the save would use: integrationSchedulePostTool and
          // createPost refuse or replace composer-only settings (TikTok
          // Direct Post) before validating, so the check does the same
          // (a passed __type is dropped: the rules look up the channel's
          // network, like the schedule tool that sets it from the channel)
          const { __type: _passed, ...passed }: any = Object.fromEntries(
            channel.settings.map((s) => [s.key, s.value])
          );
          let settings: any = passed;
          try {
            [{ settings }] = await this.posts.applyOutsideComposerRules(
              orgId,
              [{ integration: { id: channel.integrationId }, settings }]
            );
          } catch (err) {
            if (!(err instanceof BadRequestException)) {
              throw err;
            }
            output.push({
              index,
              channel: channel.integrationId,
              checkedAt: new Date().toISOString(),
              status: 'INVALID',
              checks: [
                {
                  field: 'settings',
                  status: 'INVALID',
                  message: err.message,
                  fix: 'Read integrationSchema and correct the channel settings.',
                },
              ],
            });
            continue;
          }
          const checks = await this.posts.preflightPosts(
            orgId,
            [
              {
                integration: { id: channel.integrationId },
                date: channel.date,
                settings,
                value: channel.postsAndComments.map((p) => ({
                  content: p.content,
                  image: p.attachments.map(toMedia),
                })),
              },
            ],
            channel.type,
            channel.date,
            channel.shortLink
          );
          output.push(...checks.map((result) => ({ ...result, index })));
        }
        return { output };
      },
    });
  }
}
