import { AgentToolInterface } from '@gitroom/nestjs-libraries/chat/agent.tool.interface';
import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import {
  BadRequestException,
  HttpException,
  Injectable,
} from '@nestjs/common';
import { checkAuth } from '@gitroom/nestjs-libraries/chat/auth.context';
import { getSource } from '@gitroom/nestjs-libraries/chat/async.storage';
import {
  IntegrationSchedulePostTool,
  schedulePostInputSchema,
  schedulePostOutputSchema,
} from '@gitroom/nestjs-libraries/chat/tools/integration.schedule.post';
import { ApprovalsService } from '@gitroom/nestjs-libraries/database/prisma/approvals/approvals.service';

// the in-app agent runs with ui on, MCP clients carry their own name
const agentSource = (context: any) =>
  (context?.requestContext as any)?.get('ui') === 'true'
    ? 'PostDelegate agent'
    : getSource() || 'MCP client';

@Injectable()
export class CreatePostForReviewTool implements AgentToolInterface {
  constructor(private _schedulePostTool: IntegrationSchedulePostTool) {}
  name = 'createPostForReviewTool';
  // older self-hosted instances don't have it, they still connect
  optionalOnSelfHosted = true;

  run() {
    return createTool({
      id: 'createPostForReviewTool',
      mcp: {
        annotations: {
          title: 'Create Post for Review',
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: false,
          openWorldHint: false,
        },
      },
      description: `
Creates new posts that wait for approval: each post is saved as a draft with its date and sent to PostDelegate's Review inbox, and publishes only after a teammate approves it (right away if its date has passed by then). This tool itself publishes nothing to the social network.
Input: the same shape as integrationSchedulePostTool. The type of each item is ignored: the posts are checked like scheduled posts (settings, media rules, maximum length) and kept as drafts until approved.
Returns, per post, postId, integration, previewUrl and approvalStatus "IN_REVIEW". On a validation or agent limit failure (allowed channels, posts per day), returns output.errors with the reason and the ids of any posts the request already created.
`,
      inputSchema: schedulePostInputSchema,
      outputSchema: schedulePostOutputSchema,
      execute: async (inputData, context) =>
        this._schedulePostTool.schedule(inputData, context, {
          forReview: true,
          tool: 'createPostForReviewTool',
        }),
    });
  }
}

@Injectable()
export class SendPostForReviewTool implements AgentToolInterface {
  constructor(private _approvalsService: ApprovalsService) {}
  name = 'sendPostForReviewTool';
  optionalOnSelfHosted = true;

  run() {
    return createTool({
      id: 'sendPostForReviewTool',
      mcp: {
        annotations: {
          title: 'Send Post for Review',
          readOnlyHint: false,
          destructiveHint: true,
          idempotentHint: true,
          openWorldHint: false,
        },
      },
      description: `
Sends an existing post that is not published yet (draft or scheduled) to PostDelegate's Review inbox for a teammate's approval. A scheduled post stops and is kept as a draft until it is approved, then publishes at its date (right away if the date has passed). The workspace's approvers are notified. Agents can send posts for review but cannot approve them.
Input: postId, the id of the main post (not a comment) as returned by postsListTool.
Returns postId, approvalStatus "IN_REVIEW", state and submitted (false when the post was already waiting for review), or output.errors when the post is already published, is being published, is not found, or is on a channel agents may not use.
`,
      inputSchema: z.object({
        postId: z
          .string()
          .describe('The id of the main post, from postsListTool'),
      }),
      outputSchema: z.object({
        output: z
          .object({
            postId: z.string(),
            approvalStatus: z.string(),
            state: z.string(),
            submitted: z
              .boolean()
              .describe('false when the post was already waiting for review'),
          })
          .or(z.object({ errors: z.string() })),
      }),
      execute: async (inputData, context) => {
        checkAuth(inputData, context);
        const organizationId = JSON.parse(
          (context?.requestContext as any)?.get('organization') as string
        ).id;

        try {
          const result = await this._approvalsService.submitAsAgent(
            organizationId,
            inputData.postId,
            { type: 'agent', source: agentSource(context) }
          );
          return {
            output: {
              postId: result.id,
              approvalStatus: result.approvalStatus,
              state: result.state,
              submitted: result.submitted,
            },
          };
        } catch (err) {
          if (err instanceof BadRequestException || err instanceof HttpException) {
            return { output: { errors: err.message } };
          }
          throw err;
        }
      },
    });
  }
}
