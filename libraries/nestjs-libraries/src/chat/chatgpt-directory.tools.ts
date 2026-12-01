import { z } from 'zod';
import type { schedulePostInputSchema } from './tools/integration.schedule.post';

const chatgptToolNames = [
  'integrationList',
  'groupList',
  'integrationSchema',
  'integrationSchedulePostTool',
  'postsListTool',
  'postSettingsTool',
  'postUpdateTool',
  'createPostForReviewTool',
  'sendPostForReviewTool',
  'deletePostTool',
  'analyticsMetricsTool',
  'analyticsTopPostsTool',
  'bestTimeToPostTool',
  'channelAnalyticsTool',
  'uploadFromUrlTool',
  'mediaListTool',
  'mediaStatusTool',
] as const;

const postingRequirements = z.object({
  output: z.object({
    rules: z.string(),
    maxLength: z.number(),
    settings: z.any(),
  }),
});

const urlImportInput = z.object({
  url: z.string().url().regex(/^https?:\/\//i, 'Use a public HTTP or HTTPS URL').describe(
    'A public HTTP or HTTPS URL pointing directly to a supported image or video',
  ),
});

type ScheduleInput = typeof schedulePostInputSchema;
type PlatformPost = ScheduleInput['shape']['socialPost']['element'];
type Settings = PlatformPost['shape']['settings'];

const withKnownSettingsIds = (settings: Settings) =>
  z.array(settings.element.extend({
    value: settings.element.shape.value.describe(
      'Value of the setting. For an ID field, use a valid ID supplied by the user, never a display label or guessed ID.',
    ),
  })).describe(settings.description ?? 'Platform settings as key/value pairs');

function chatgptPublishingInput(input: ScheduleInput, forReview: boolean) {
  const post = input.shape.socialPost.element;
  const entries = post.shape.postsAndComments;
  const platformPost = post.extend({
    settings: withKnownSettingsIds(post.shape.settings),
    postsAndComments: z.array(entries.element.extend({
      content: entries.element.shape.content.describe(
        'HTML content with each line wrapped in <p>. Supported tags include h1, h2, h3, u, strong, li, ul, and p. Use img with a hosted attachment only when the platform rules allow an image in the content.',
      ),
    })).describe(entries.description ?? 'Main post followed by comments or thread replies'),
    ...(forReview ? {
      date: post.shape.date.describe('Proposed publication date in UTC, used after approval'),
      type: z.literal('draft').default('draft').describe('The post stays a draft until approval.'),
    } : {}),
  });
  return input.extend({
    socialPost: z.array(platformPost).describe(input.shape.socialPost.description ?? 'One item per channel and date'),
  });
}

// The tools passed here already enforce OAuth scope and follow their original
// authorization and validation paths. Project only the ChatGPT-facing contract.
export function chatgptDirectoryTools(tools: Record<string, any>) {
  return Object.fromEntries(chatgptToolNames.flatMap((name) => {
    if (!Object.prototype.hasOwnProperty.call(tools, name)) return [];
    const tool = tools[name];
    let projected = tool;

    switch (name) {
      case 'integrationSchema':
        projected = {
          ...tool,
          description: 'Read posting rules, character limits, and settings for a connected social platform. Some destinations require IDs this plugin cannot look up. Use valid IDs already known to the user. Ask for a required ID if it is missing, and wait before creating, scheduling, or updating the post.',
          outputSchema: postingRequirements,
          execute: async (...args: Parameters<typeof tool.execute>) =>
            postingRequirements.parse(await tool.execute(...args)),
        };
        break;
      case 'integrationSchedulePostTool':
        projected = { ...tool, inputSchema: chatgptPublishingInput(tool.inputSchema, false) };
        break;
      case 'postSettingsTool':
        projected = {
          ...tool,
          inputSchema: tool.inputSchema.extend({
            settings: withKnownSettingsIds(tool.inputSchema.shape.settings),
          }),
          mcp: { ...tool.mcp, annotations: { ...tool.mcp?.annotations, openWorldHint: true } },
        };
        break;
      case 'postUpdateTool':
        projected = {
          ...tool,
          mcp: { ...tool.mcp, annotations: { ...tool.mcp?.annotations, openWorldHint: true } },
        };
        break;
      case 'createPostForReviewTool':
      case 'sendPostForReviewTool': {
        const reviewInput = name === 'createPostForReviewTool'
          ? chatgptPublishingInput(tool.inputSchema, true)
          : undefined;
        projected = {
          ...tool,
          description: name === 'createPostForReviewTool'
            ? 'Create new posts in the PostDelegate Review inbox. This notifies the workspace and can email a short excerpt of the post to its approvers. Use this when the user asks for teammate approval. Posts stay drafts until a teammate approves them, then may publish to the connected social channels at the requested time or immediately if it has passed. Show the channel, content, and proposed time and confirm before submitting for review. Success returns the post IDs and IN_REVIEW status.'
            : 'Send an existing draft or scheduled post to the PostDelegate Review inbox. This notifies the workspace and can email a short excerpt of the post to its approvers. An existing schedule stops while the post waits for approval. After approval, it may publish to the connected social channel at its scheduled time or immediately if it has passed. Confirm before submitting for review. A post already waiting for review is not sent again.',
          ...(reviewInput ? {
            inputSchema: reviewInput,
            execute: async (input: unknown, context: unknown) =>
              tool.execute(reviewInput.parse(input), context),
          } : {}),
          mcp: {
            ...tool.mcp,
            annotations: {
              ...tool.mcp?.annotations,
              readOnlyHint: false,
              destructiveHint: true,
              openWorldHint: true,
            },
          },
        };
        break;
      }
      case 'uploadFromUrlTool':
        projected = {
          ...tool,
          description: 'Copy a supported image or video from a public HTTP or HTTPS URL into the PostDelegate workspace media library. Use this when the user requests an import or attachment from a public link. Each successful call adds a new media item and returns its ID and hosted path. The image or video is stored as received, with its content unchanged.',
          inputSchema: urlImportInput,
          mcp: {
            ...tool.mcp,
            annotations: {
              ...tool.mcp?.annotations,
              readOnlyHint: false,
              destructiveHint: false,
              openWorldHint: true,
            },
          },
          execute: async (input: z.infer<typeof urlImportInput>, context: unknown) => {
            const { url } = urlImportInput.parse(input);
            return tool.execute({ url, adjust: false }, context);
          },
        };
        break;
      case 'mediaStatusTool':
        projected = {
          ...tool,
          description: 'Check whether a media item in the workspace is ready, using its ID from the upload or the media library. Returns its status, hosted path, and any processing warning.',
        };
        break;
    }

    return [[name, projected]];
  }));
}
