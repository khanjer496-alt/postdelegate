import { Injectable, UnauthorizedException } from '@nestjs/common';
import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import { AgentToolInterface } from '../agent.tool.interface';
import { assertAgentPostWrite } from '../agent-credential.policy';
import { checkAuth } from '../auth.context';
import { getSource } from '../async.storage';
import { ApprovalPolicyService } from '@gitroom/nestjs-libraries/database/prisma/approvals/approval.policy.service';
import { PostsDraftSpreadService } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.draft.spread.service';
import { DRAFT_SPREAD_LIMIT } from '@gitroom/nestjs-libraries/dtos/posts/draft.spread.dto';

@Injectable()
export class DraftSpreadTool implements AgentToolInterface {
  constructor(
    private readonly drafts: PostsDraftSpreadService,
    private readonly approvals: ApprovalPolicyService
  ) {}
  name = 'draftSpreadTool';
  optionalOnSelfHosted = true;

  run() {
    return createTool({
      id: this.name,
      description:
        'Prepares a PostDelegate confirmation link for spreading selected saved drafts over the next seven days. Input is the main post IDs from postsListTool. Returns eligible and unavailable IDs. Requires a Publisher agent credential when using an agent key. No posts change until a workspace member reviews the selected drafts and clicks Spread across the week in PostDelegate. Workspace approvals apply, and recurring drafts and drafts with tracked MCP publication stay in their existing workflows.',
      mcp: {
        annotations: {
          title: 'Prepare Weekly Draft Scheduling',
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        },
      },
      inputSchema: z.object({
        postIds: z
          .array(z.string().min(1).max(100))
          .min(1)
          .max(DRAFT_SPREAD_LIMIT)
          .refine((ids) => new Set(ids).size === ids.length, 'Use each draft ID once.')
          .describe('Ids of the main posts of saved drafts, from postsListTool'),
      }),
      outputSchema: z.object({
        output: z.object({
          status: z.enum(['CONFIRMATION_REQUIRED', 'NO_ELIGIBLE_DRAFTS']),
          confirmationUrl: z.string().url().optional(),
          eligiblePostIds: z.array(z.string()),
          unavailablePostIds: z.array(z.string()),
        }),
      }),
      execute: async (input, context) => {
        checkAuth(input, context);
        const organization = (context?.requestContext as any)?.get('organization');
        const orgId = organization && JSON.parse(organization).id;
        if (!orgId) {
          throw new UnauthorizedException('Connect a PostDelegate workspace first.');
        }

        const selected = await this.drafts.preview(orgId, input.postIds);
        const channels = [...new Set(selected.map((draft) => draft.integrationId))];
        for (const channel of channels) {
          assertAgentPostWrite(orgId, channel, 'schedule');
        }
        if (channels.length) {
          await this.approvals.assertAgentGuardrails(
            orgId,
            {
              type: 'agent',
              source: (context?.requestContext as any)?.get('ui') === 'true'
                ? 'PostDelegate agent'
                : getSource() || 'MCP client',
            },
            channels,
            { countsTowardLimit: false }
          );
        }

        const eligible = new Set(selected.map((draft) => draft.id));
        const eligiblePostIds = input.postIds.filter((id) => eligible.has(id));
        const unavailablePostIds = input.postIds.filter((id) => !eligible.has(id));
        if (!eligiblePostIds.length) {
          return { output: { status: 'NO_ELIGIBLE_DRAFTS' as const, eligiblePostIds, unavailablePostIds } };
        }
        const url = new URL('/launches/spread', process.env.FRONTEND_URL);
        url.searchParams.set('workspace', this.drafts.workspaceKey(orgId));
        for (const id of eligiblePostIds) {
          url.searchParams.append('draft', id);
        }
        return {
          output: {
            status: 'CONFIRMATION_REQUIRED' as const,
            confirmationUrl: url.toString(),
            eligiblePostIds,
            unavailablePostIds,
          },
        };
      },
    });
  }
}
