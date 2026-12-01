import { AgentToolInterface } from '@gitroom/nestjs-libraries/chat/agent.tool.interface';
import { createTool } from '@mastra/core/tools';
import { HttpException, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { StudioService } from '@gitroom/nestjs-libraries/database/prisma/studio/studio.service';
import { checkAuth } from '@gitroom/nestjs-libraries/chat/auth.context';

// Only what was written for the customer goes to the model: a database or
// provider error carries paths, queries and urls. A spec that fails its
// template's validation carries every message as a list
export const studioToolError = (err: unknown) => {
  if (!(err instanceof HttpException)) {
    console.error('Studio tool failed:', err);
    return 'Something went wrong';
  }

  const response = err.getResponse() as string | { message?: unknown };
  const message =
    typeof response === 'string' ? response : response?.message;
  return Array.isArray(message)
    ? message.join('; ')
    : typeof message === 'string'
    ? message
    : err.message;
};

@Injectable()
export class StudioRenderTool implements AgentToolInterface {
  constructor(private _studioService: StudioService) {}
  name = 'studioRenderTool';
  optionalOnSelfHosted = true;

  run() {
    return createTool({
      id: 'studioRenderTool',
      mcp: {
        annotations: {
          title: 'Render a Studio Video',
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: false,
          openWorldHint: false,
        },
      },
      description: `Render a vertical 1080x1920 video (or the pictures of a carousel) with a Studio template, from media already in the media library.
                    To render a saved Studio project, pass its projectId by itself. For a new project, call 'studioTemplatesTool' first and pass template and spec, with an optional name.
                    Media are only the "mediaId" of media in this workspace's media library (from 'mediaListTool', or 'uploadFromUrlTool' for a public file). Urls are never accepted.
                    Rendering only saves a new video to the media library (or, for a template whose output is "images" like the carousel, one picture per slide): it never creates, schedules or publishes a post.
                    Before calling this tool, tell the user which video, template, trim and text you will use, and get their OK.
                    Studio has fair use limits: one video renders at a time per workspace and up to 3 more can wait, 30 videos a day, 90 seconds per video, and 10 videos in total during the trial. It needs an active plan.
                    This only starts the render and returns a renderId: tell the user it is rendering, then call 'studioRenderStatusTool' with the renderId to wait for the video.
                    When it fails to start, the result contains the reason (for example Studio is busy, the daily limit is reached or a plan is needed): tell the user, nothing was counted.
      `,
      inputSchema: z.object({
        projectId: z
          .string()
          .min(1)
          .max(100)
          .optional()
          .describe('Existing Studio project ID. Omit template, spec and name when using this.'),
        template: z
          .string()
          .optional()
          .describe('The identifier of a template from studioTemplatesTool'),
        spec: z
          .record(z.string(), z.any())
          .optional()
          .describe(
            'The inputs of the template, following its schema from studioTemplatesTool. Media are media ids of the media library, never urls'
          ),
        name: z
          .string()
          .min(1)
          .max(100)
          .optional()
          .describe(
            'Name of the project in Studio, the title of the template by default'
          ),
      }).refine(
        ({ projectId, name, template, spec }) =>
          projectId
            ? template === undefined && spec === undefined && name === undefined
            : Boolean(template && spec),
        'Pass projectId by itself, or template and spec with an optional name.'
      ),
      outputSchema: z.object({
        renderId: z.string().optional(),
        projectId: z.string().optional(),
        error: z.string().optional(),
      }),
      execute: async (inputData, context) => {
        checkAuth(inputData, context);
        const org = JSON.parse(
          (context?.requestContext as any)?.get('organization') as string
        );
        try {
          if (inputData.projectId) {
            const render = await this._studioService.startRender(
              org,
              inputData.projectId
            );
            return { renderId: render.id, projectId: inputData.projectId };
          }
          if (!inputData.template || !inputData.spec) {
            return { error: 'Pass template and spec to render a new Studio project.' };
          }
          const render = await this._studioService.renderFromSpec(org, {
            template: inputData.template,
            spec: inputData.spec,
            name: inputData.name,
          });

          return {
            renderId: render.id,
            projectId: render.projectId,
          };
        } catch (err) {
          return {
            error: `Studio could not start the render: ${studioToolError(
              err
            )}. Nothing was counted.`,
          };
        }
      },
    });
  }
}
