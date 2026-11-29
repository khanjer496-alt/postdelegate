import { AgentToolInterface } from '@gitroom/nestjs-libraries/chat/agent.tool.interface';
import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import { Injectable } from '@nestjs/common';
import { MediaService } from '@gitroom/nestjs-libraries/database/prisma/media/media.service';
import { checkAuth } from '@gitroom/nestjs-libraries/chat/auth.context';

@Injectable()
export class MediaStatusTool implements AgentToolInterface {
  constructor(private _mediaService: MediaService) {}
  name = 'mediaStatusTool';

  run() {
    return createTool({
      id: 'mediaStatusTool',
      description: `
Returns the status of a media uploaded with adjust set to true, by the media id that uploadFromUrlTool or the public API (POST /public/v1/upload or /public/v1/upload-from-url) returned. Files uploaded through the upload widget have no id until they are listed; their status is reported by uploadWidgetStatusTool by sessionId.
"processing" means the adjustment is still running, usually for a few seconds; a post published meanwhile uses the original, unadjusted file. "ready" means the adjusted file is in place at the same path. "ready" with a warning means the adjustment failed and the original file was kept and is used for publishing.
`,
      mcp: {
        annotations: {
          title: 'Media Status',
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        },
      },
      inputSchema: z.object({
        id: z.string().describe('The media id returned by the upload'),
      }),
      outputSchema: z.object({
        id: z.string().optional(),
        path: z.string().optional(),
        status: z.string().optional(),
        warning: z.string().optional(),
        error: z.string().optional(),
      }),
      execute: async (inputData, context) => {
        checkAuth(inputData, context);
        try {
          const org = JSON.parse(
            (context?.requestContext as any)?.get('organization') as string
          );
          return await this._mediaService.getMediaUploadStatus(
            org.id,
            inputData.id
          );
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          return { error: `Media status lookup failed: ${message}` };
        }
      },
    });
  }
}
