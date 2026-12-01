import { z } from 'zod';
import { chatgptDirectoryTools } from './chatgpt-directory.tools';

describe('ChatGPT directory tools', () => {
  it('allows the named publishing, review, analytics and media operations only', () => {
    const names = [
      'integrationList', 'groupList', 'integrationSchema',
      'integrationSchedulePostTool', 'postsListTool', 'postSettingsTool',
      'postUpdateTool', 'createPostForReviewTool', 'sendPostForReviewTool',
      'deletePostTool', 'analyticsMetricsTool', 'analyticsTopPostsTool',
      'bestTimeToPostTool', 'channelAnalyticsTool', 'uploadFromUrlTool',
      'mediaListTool', 'mediaStatusTool',
    ];
    const fixture = {
      inputSchema: z.object({
        settings: z.array(z.object({ value: z.any() })),
        socialPost: z.array(z.object({
          date: z.string(),
          type: z.enum(['draft', 'schedule', 'now']),
          settings: z.array(z.object({ value: z.any() })),
          postsAndComments: z.array(z.object({ content: z.string() })),
        })),
      }),
    };
    const tools = Object.fromEntries([
      ...names, 'triggerTool', 'ask_postdelegate', 'uploadWidgetTool',
      'uploadWidgetStatusTool', 'uploadWidgetTicketTool', 'unreviewedTool',
    ].map((name) => [name, fixture]));

    expect(Object.keys(chatgptDirectoryTools(tools)).sort()).toEqual(names.sort());
  });

  it('strips provider helper discovery from the schema and actual output', async () => {
    const output = {
      rules: 'Bluesky platform rules',
      maxLength: 300,
      settings: { type: 'object' },
      tools: [{ methodName: 'fetchData', dataSchema: [] }],
    };
    const input = { platform: 'bluesky', isPremium: false };
    const context = { requestContext: new Map() };
    const source = {
      integrationSchema: {
        description: 'Use triggerTool with methodName from tools',
        inputSchema: z.object({ platform: z.string(), isPremium: z.boolean() }),
        outputSchema: z.object({ output: z.object({ tools: z.array(z.any()) }) }),
        execute: jest.fn().mockResolvedValue({ output }),
      },
    };
    const tool = chatgptDirectoryTools(source).integrationSchema;

    expect(tool.description).not.toMatch(/triggerTool|methodName/);
    expect(Object.keys(tool.outputSchema.shape.output.shape)).toEqual([
      'rules', 'maxLength', 'settings',
    ]);
    expect(await tool.execute(input, context)).toEqual({
      output: { rules: output.rules, maxLength: output.maxLength, settings: output.settings },
    });
    expect(source.integrationSchema.execute).toHaveBeenCalledWith(input, context);
    expect(await source.integrationSchema.execute(input, context)).toEqual({ output });
  });

  it('imports URL media without transformation and preserves the generic tool', async () => {
    const url = 'https://example.com/post.png';
    const context = { requestContext: new Map() };
    const result = { id: 'media', path: 'https://example.com/uploads/media.png', status: 'ready' };
    const source = {
      uploadFromUrlTool: {
        description: 'Import or adjust media with the upload widget.',
        inputSchema: z.object({ url: z.string().url(), adjust: z.boolean().optional() }),
        execute: jest.fn().mockResolvedValue(result),
      },
    };
    const tool = chatgptDirectoryTools(source).uploadFromUrlTool;

    expect(Object.keys(tool.inputSchema.shape)).toEqual(['url']);
    expect(tool.inputSchema.safeParse({ url: 'file:///tmp/photo.png' }).success).toBe(false);
    expect(tool.mcp.annotations).toMatchObject({
      readOnlyHint: false, destructiveHint: false, openWorldHint: true,
    });
    expect(await tool.execute({ url, adjust: true }, context)).toEqual(result);
    expect(source.uploadFromUrlTool.execute).toHaveBeenLastCalledWith({ url, adjust: false }, context);
    expect(source.uploadFromUrlTool.inputSchema.parse({ url, adjust: true })).toEqual({ url, adjust: true });
  });

  it('describes review notifications and removes hidden helpers from linked inputs', async () => {
    const settings = z.array(z.object({ value: z.any().describe('Use triggerTool') }));
    const socialPost = z.array(z.object({
      date: z.string().describe('For now, use current date'),
      type: z.enum(['draft', 'schedule', 'now']).describe('Now publishes immediately'),
      settings,
      postsAndComments: z.array(z.object({ content: z.string().describe('Use the mention helper') })),
    }));
    const fixture = {
      inputSchema: z.object({ socialPost, settings }),
      mcp: { annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false } },
      execute: jest.fn(),
    };
    const tools = chatgptDirectoryTools({
      integrationSchedulePostTool: fixture,
      createPostForReviewTool: fixture,
      sendPostForReviewTool: fixture,
      postSettingsTool: fixture,
    });

    for (const name of ['createPostForReviewTool', 'sendPostForReviewTool']) {
      expect(tools[name].mcp.annotations).toMatchObject({
        readOnlyHint: false, destructiveHint: true, openWorldHint: true,
      });
      expect(tools[name].description).toMatch(/email/i);
    }
    for (const name of ['integrationSchedulePostTool', 'createPostForReviewTool']) {
      const item = tools[name].inputSchema.shape.socialPost.element.shape;
      expect(item.settings.element.shape.value.description).not.toContain('triggerTool');
      expect(item.postsAndComments.element.shape.content.description).not.toContain('helper');
    }
    const reviewItem = tools.createPostForReviewTool.inputSchema.shape.socialPost.element.shape;
    expect(reviewItem.type.description).toContain('approval');
    expect(reviewItem.type.description).not.toContain('publishes immediately');
    expect(tools.postSettingsTool.inputSchema.shape.settings.element.shape.value.description)
      .not.toContain('triggerTool');
    expect(fixture.mcp.annotations.openWorldHint).toBe(false);

    const post = { date: '2026-12-05T10:00:00Z', settings: [], postsAndComments: [{ content: '<p>Test</p>' }] };
    const context = { requestContext: new Map() };
    const reviewTool = tools.createPostForReviewTool;
    await expect(reviewTool.execute({ socialPost: [{ ...post, type: 'now' }], settings: [] }, context))
      .rejects.toThrow();
    expect(fixture.execute).not.toHaveBeenCalled();
    await reviewTool.execute({ socialPost: [post], settings: [] }, context);
    expect(fixture.execute).toHaveBeenCalledWith({
      socialPost: [{ ...post, type: 'draft' }], settings: [],
    }, context);
  });
});
