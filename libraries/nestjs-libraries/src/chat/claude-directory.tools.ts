import { z } from 'zod';

// The Claude directory endpoint hides the upload widget and the Studio render
// tools (see claudeHiddenTools in mcp.scopes). Tools that stay on it must not
// name what it does not offer, so this projects their Claude-facing wording.
// The other endpoints keep the original tools.
const withoutText = (description: string | undefined, text: string) =>
  description?.replace(text, '');

// The tools passed here already enforce OAuth scope and keep their original
// execute path. Only descriptions and input wording change.
export function claudeDirectoryTools<T extends Record<string, any>>(tools: T): T {
  const projected: Record<string, any> = { ...tools };

  if (tools.mediaStatusTool) {
    projected.mediaStatusTool = {
      ...tools.mediaStatusTool,
      description: withoutText(
        tools.mediaStatusTool.description,
        " Files uploaded through the upload widget have no id until they are listed; their status is reported by uploadWidgetStatusTool by sessionId."
      ),
    };
  }

  if (tools.uploadFromUrlTool) {
    projected.uploadFromUrlTool = {
      ...tools.uploadFromUrlTool,
      description: withoutText(
        tools.uploadFromUrlTool.description,
        ' or the upload widget'
      ),
    };
  }

  if (tools.studioSaveCarouselDraftsTool) {
    const tool = tools.studioSaveCarouselDraftsTool;
    const draft = tool.inputSchema.shape.drafts.element;
    projected.studioSaveCarouselDraftsTool = {
      ...tool,
      description: withoutText(
        tool.description,
        ' A saved project ID is the input of studioRenderTool, which renders the project.'
      ),
      inputSchema: tool.inputSchema.extend({
        drafts: z
          .array(
            draft.extend({
              spec: z
                .record(z.string(), z.unknown())
                .describe(
                  'Carousel spec. For text slides, pass a slides array of 2–10 items such as { text: "Your hook", background: { color: "#171717" } }. For media backgrounds use mediaId from this workspace.'
                ),
            })
          )
          .min(1)
          .max(10),
      }),
    };
  }

  return projected as T;
}
