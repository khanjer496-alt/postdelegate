import { AgentToolInterface } from '@gitroom/nestjs-libraries/chat/agent.tool.interface';
import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import { Injectable } from '@nestjs/common';
import { PostsService } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.service';
import { checkAuth } from '@gitroom/nestjs-libraries/chat/auth.context';
import { getSource } from '@gitroom/nestjs-libraries/chat/async.storage';

@Injectable()
export class PostSettingsTool implements AgentToolInterface {
  constructor(private _postsService: PostsService) {}
  name = 'postSettingsTool';

  run() {
    return createTool({
      id: 'postSettingsTool',
      mcp: {
        annotations: {
          title: 'Update Post Settings',
          readOnlyHint: false,
          destructiveHint: true,
          idempotentHint: true,
          openWorldHint: false,
        },
      },
      description: `
Updates the platform settings of an existing post that is not published yet (scheduled or draft); its content and publish date stay unchanged. The given keys are merged into the current settings, and keys not given keep their values. postUpdateTool changes the text, media and date as well as settings.
Input: id (a post id as returned by postsListTool) and settings (key/value pairs following the settings schema that integrationSchema returns for the post's platform).
When the workspace requires approval for agent posts, an edited scheduled post goes to review and publishes only after approval; a post already waiting for review stays there.
Returns the postId and publishDate, or output.errors with the reason when validation fails or the post cannot be changed.
`,
      inputSchema: z.object({
        id: z
          .string()
          .describe('The id of the post, as returned by postsListTool'),
        settings: z
          .array(
            z.object({
              key: z.string().describe('Name of the settings key to change'),
              value: z
                .any()
                .describe(
                  'New value of the key. A field the settings schema marks as an id takes the id returned by the platform helper (triggerTool), not the display label'
                ),
            })
          )
          .describe(
            'Settings keys to change, merged into the existing settings; the keys follow the settings schema that integrationSchema returns for the platform'
          ),
      }),
      outputSchema: z.object({
        output: z
          .object({
            postId: z.string(),
            publishDate: z.string(),
          })
          .or(z.object({ errors: z.string() })),
      }),
      execute: async (inputData, context) => {
        checkAuth(inputData, context);
        const organizationId = JSON.parse(
          (context?.requestContext as any)?.get('organization') as string
        ).id;

        const settings = (inputData.settings || []).reduce(
          (acc: Record<string, any>, s: { key: string; value: any }) => ({
            ...acc,
            [s.key]: s.value,
          }),
          {} as Record<string, any>
        );

        try {
          const output = await this._postsService.updatePostSettings(
            organizationId,
            inputData.id,
            settings,
            'MCP',
            // a change to an approved or waiting post goes back to review
            {
              type: 'agent',
              source:
                (context?.requestContext as any)?.get('ui') === 'true'
                  ? 'PostDelegate agent'
                  : getSource() || 'MCP client',
            }
          );

          return { output };
        } catch (err: any) {
          return {
            output: {
              errors: err?.message || 'Failed to update the post settings',
            },
          };
        }
      },
    });
  }
}
