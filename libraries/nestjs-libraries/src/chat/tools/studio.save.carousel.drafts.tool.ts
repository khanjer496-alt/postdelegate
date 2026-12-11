import { createTool } from '@mastra/core/tools';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { AgentToolInterface } from '@gitroom/nestjs-libraries/chat/agent.tool.interface';
import { checkAuth } from '@gitroom/nestjs-libraries/chat/auth.context';
import { StudioService } from '@gitroom/nestjs-libraries/database/prisma/studio/studio.service';
import { studioToolError } from './studio.render.tool';

@Injectable()
export class StudioSaveCarouselDraftsTool implements AgentToolInterface {
  constructor(private _studioService: StudioService) {}
  name = 'studioSaveCarouselDraftsTool';
  optionalOnSelfHosted = true;

  run() {
    return createTool({
      id: 'studioSaveCarouselDraftsTool',
      mcp: {
        annotations: {
          title: 'Save Carousel Drafts in Studio',
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: false,
          openWorldHint: false,
        },
      },
      description:
        'Save one to ten editable carousel projects from slide text and settings the user or assistant already prepared. Saves projects only, without rendering, scheduling or publishing. Returns project IDs and Studio links. A saved project ID is the input of studioRenderTool, which renders the project.',
      inputSchema: z.object({
        drafts: z
          .array(
            z.object({
              name: z.string().trim().min(1).max(100),
              spec: z.record(z.string(), z.unknown()).describe(
                'Carousel spec from studioTemplatesTool. For text slides, pass a slides array of 2–10 items such as { text: "Your hook", background: { color: "#171717" } }. For media backgrounds use mediaId from this workspace.'
              ),
            })
          )
          .min(1)
          .max(10),
      }),
      outputSchema: z.object({
        projects: z.array(z.object({ id: z.string(), url: z.string() })).optional(),
        error: z.string().optional(),
      }),
      execute: async (inputData, context) => {
        checkAuth(inputData, context);
        const org = JSON.parse(
          (context?.requestContext as any)?.get('organization') as string
        );
        try {
          const projects = await this._studioService.saveAssistantDrafts(
            org.id,
            'carousel',
            inputData.drafts
          );
          const baseUrl = process.env.FRONTEND_URL?.replace(/\/$/, '') || '';
          return {
            projects: projects.map(({ id }) => ({
              id,
              url: `${baseUrl}/studio?project=${encodeURIComponent(id)}`,
            })),
          };
        } catch (err) {
          return { error: studioToolError(err) };
        }
      },
    });
  }
}
