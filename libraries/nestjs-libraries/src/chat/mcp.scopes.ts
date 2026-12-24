import { getContext } from './async.storage';

// Default deny for unknown tools. This list is server-owned, not client annotations.
const readTools = new Set([
  'postPreflightTool', 'resultsToReviewedDraftsTool', 'productBriefFromLinkTool',
  'integrationList', 'integrationSchema', 'groupList', 'postsListTool',
  'mediaListTool', 'mediaStatusTool', 'videoStatusTool', 'generateVideoOptions',
  'videoFunctionTool', 'clippingStatusTool', 'studioTemplatesTool',
  'studioRenderStatusTool', 'uploadWidgetStatusTool',
  // analytics only read what the networks report
  'analyticsMetricsTool', 'analyticsTopPostsTool', 'bestTimeToPostTool',
  'channelAnalyticsTool',
]);
// The Claude connector directory does not accept AI media generation tools,
// nor tools that hand the model instructions, so its endpoint hides them
// (see start.mcp). Direct connections and the ChatGPT app keep them.
export const claudeHiddenTools = [
  'generateImageTool',
  'generateVideoTool',
  'videoStatusTool',
  'generateVideoOptions',
  'videoFunctionTool',
  // clipping renders new videos (AI picked cuts, burned-in captions)
  'clippingTool',
  'clippingStatusTool',
  'clippingWidgetTicketTool',
  // Studio renders can add an AI voice and AI stills (AI UGC template)
  'studioTemplatesTool',
  'studioRenderTool',
  'studioRenderStatusTool',
  'studioCancelTool',
  // returns step-by-step instructions for the agent rather than data, which
  // the directory rules do not allow a tool to hand the model
  'resultsToReviewedDraftsTool',
  // the Upload Media widget (a ui:// MCP App): without it the Claude listing is
  // a plain connector and needs no MCP App screenshots. Media still arrives by
  // link through uploadFromUrlTool
  'uploadWidgetTool',
  'uploadWidgetStatusTool',
  'uploadWidgetTicketTool',
];

export const requiredMcpScope = (name: string) =>
  readTools.has(name) ? 'mcp:read' : 'mcp:write';

// The start of the message is what clients match on, the rest is for the person
const insufficientScope = (scope: string) =>
  new Error(
    `insufficient_scope: ${scope} required. This connection was approved without that access; connecting PostDelegate again with ${
      scope === 'mcp:read' ? 'read' : 'write'
    } access adds it.`
  );

export function scopeMcpTools<T extends Record<string, any>>(tools: T): T {
  return Object.fromEntries(Object.entries(tools).map(([name, tool]) => [name, {
    ...tool,
    execute: async (...args: any[]) => {
      const required = requiredMcpScope(name);
      const scopes = getContext()?.scopes || [];
      if (name === 'ask_postdelegate' && !scopes.includes('mcp:read')) {
        throw insufficientScope('mcp:read');
      }
      if (!scopes.includes(required)) {
        throw insufficientScope(required);
      }
      return tool.execute(...args);
    },
  }])) as T;
}
