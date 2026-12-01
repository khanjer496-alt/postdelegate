import { ForbiddenException } from '@nestjs/common';
import { runWithContext } from '../async.storage';

jest.mock('@gitroom/nestjs-libraries/database/prisma/posts/posts.draft.spread.service', () => ({
  PostsDraftSpreadService: class {},
}));
jest.mock('@gitroom/nestjs-libraries/database/prisma/approvals/approval.policy.service', () => ({
  ApprovalPolicyService: class {},
}));

import { DraftSpreadTool } from './draft.spread.tool';

describe('MCP draft spread confirmation', () => {
  const frontendUrl = process.env.FRONTEND_URL;
  beforeEach(() => {
    process.env.FRONTEND_URL = 'https://postdelegate.example';
  });
  afterEach(() => {
    if (frontendUrl === undefined) delete process.env.FRONTEND_URL;
    else process.env.FRONTEND_URL = frontendUrl;
  });

  const makeTool = () => {
    const preview = jest.fn().mockResolvedValue([
      { id: 'draft-1', integrationId: 'channel-1', channelName: 'Channel' },
    ]);
    const spread = jest.fn();
    const assertAgentGuardrails = jest.fn();
    const tool = new DraftSpreadTool(
      { preview, spread, workspaceKey: () => 'workspace-key' } as any,
      { assertAgentGuardrails } as any
    ).run();
    return { tool, preview, spread, assertAgentGuardrails };
  };

  it('returns a browser confirmation link for eligible selected drafts without scheduling', async () => {
    const { tool, preview, spread, assertAgentGuardrails } = makeTool();
    const store = new Map();
    const output = await runWithContext(
      { requestId: 'request', auth: { id: 'workspace' }, source: 'Claude (MCP)' },
      async () => tool.execute(
        { postIds: ['draft-1', 'old-draft'] },
        { requestContext: store } as any
      )
    );
    expect(preview).toHaveBeenCalledWith('workspace', ['draft-1', 'old-draft']);
    expect(spread).not.toHaveBeenCalled();
    expect(assertAgentGuardrails).toHaveBeenCalledWith(
      'workspace', { type: 'agent', source: 'Claude (MCP)' },
      ['channel-1'], { countsTowardLimit: false }
    );
    expect(output).toMatchObject({
      output: {
        status: 'CONFIRMATION_REQUIRED',
        eligiblePostIds: ['draft-1'],
        unavailablePostIds: ['old-draft'],
      },
    });
    const url = new URL((output as any).output.confirmationUrl);
    expect(url.pathname).toBe('/launches/spread');
    expect(url.searchParams.get('workspace')).toBe('workspace-key');
    expect(url.searchParams.getAll('draft')).toEqual(['draft-1']);
  });

  it('never returns a link when a credential cannot act on one of the selected channels', async () => {
    const { tool, spread } = makeTool();
    await expect(runWithContext(
      {
        requestId: 'request', auth: { id: 'workspace' },
        agentPrincipal: {
          id: 'credential', organizationId: 'workspace', role: 'PUBLISHER',
          channelIds: ['another-channel'],
        },
      },
      async () => tool.execute(
        { postIds: ['draft-1'] },
        { requestContext: new Map() } as any
      )
    )).rejects.toBeInstanceOf(ForbiddenException);
    expect(spread).not.toHaveBeenCalled();
  });
});
