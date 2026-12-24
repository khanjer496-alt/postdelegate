import { OAuthService } from '@gitroom/nestjs-libraries/database/prisma/oauth/oauth.service';

const setup = () => {
  const repository = {
    createDynamicApp: jest.fn(async (data: any) => ({
      ...data,
      name: data.name,
      createdAt: new Date(),
    })),
    deleteStaleDynamicApps: jest.fn().mockResolvedValue(undefined),
  };
  return { service: new OAuthService(repository as any), repository };
};

const register = (redirect_uris: string[]) =>
  setup().service.registerDynamicClient({ redirect_uris } as any);

describe('OAuthService.registerDynamicClient redirect_uris', () => {
  const env = { ...process.env };
  beforeEach(() => {
    process.env.JWT_SECRET = 'unit-test-secret';
    process.env.DCR_VERIFIED_DOMAINS = 'claude.ai,chatgpt.com';
    delete process.env.MCP_EXTRA_REDIRECT_URIS;
    process.env.FRONTEND_URL = 'https://app.postdelegate.com';
  });
  afterAll(() => {
    process.env = env;
  });

  it.each([
    'http://localhost:8080/callback',
    'http://127.0.0.1:33418/cb',
    'http://[::1]:5000/cb',
    'https://claude.ai/api/mcp/auth_callback',
    'https://sub.chatgpt.com/cb',
    'https://grok.com/connectors-oauth-exchange-code/',
    'https://www.cursor.com/bot/mcp/oauth/callback',
    'https://www.cursor.com/agents/mcp/oauth/callback',
    'cursor://anysphere.cursor-mcp/oauth/callback',
    'vscode://ms-vscode.mcp/callback',
    'vscode-insiders://ms-vscode.mcp/callback',
    'windsurf://codeium.windsurf/callback',
    'claude://callback',
    'com.example.app:/oauth2redirect',
    'io.github.my-app.client://cb',
  ])('accepts %s', async (uri) => {
    await expect(register([uri])).resolves.toMatchObject({
      redirect_uris: [uri],
    });
  });

  it.each([
    'myapp://callback',
    'evil://steal',
    'zoom://join',
    'ms-word:open',
  ])('rejects the unknown private-use scheme %s', async (uri) => {
    await expect(register([uri])).rejects.toMatchObject({
      response: { error: 'invalid_redirect_uri' },
    });
  });

  it.each([
    'https://muse.ai/api/hatch/oauth/callback',
    'https://agent.meta.ai/api/hatch/oauth/callback',
    'https://platform.muse.ai/oauth/credential-test/callback',
  ])('accepts the hosted Muse callback %s without granting email access', async (uri) => {
    process.env.OPENAI_OAUTH_CLIENT_ID = 'chatgpt-static-client';
    const { service } = setup();
    const app = await service.registerDynamicClient({
      redirect_uris: [uri],
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'],
    });
    expect(app.redirect_uris).toEqual([uri]);
    expect(app.scope).toBe('mcp:read mcp:write');
    expect(
      (service as any).allowsEmailClaims({
        clientId: app.client_id,
        dynamic: true,
        redirectUris: JSON.stringify(app.redirect_uris),
      })
    ).toBe(false);
  });

  // The four addresses VS Code (and GitHub Copilot in it) registers at once:
  // one refused address refuses the whole registration.
  // https://github.com/microsoft/vscode/blob/main/src/vs/base/common/oauth.ts
  it('accepts the VS Code registration without granting email access', async () => {
    process.env.OPENAI_OAUTH_CLIENT_ID = 'chatgpt-static-client';
    const redirect_uris = [
      'https://insiders.vscode.dev/redirect',
      'https://vscode.dev/redirect',
      'http://127.0.0.1/',
      'http://127.0.0.1:33418/',
    ];
    const { service } = setup();
    const app = await service.registerDynamicClient({
      client_name: 'Visual Studio Code',
      redirect_uris,
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'],
    });
    expect(app.redirect_uris).toEqual(redirect_uris);
    expect(app.token_endpoint_auth_method).toBe('none');
    expect(app).not.toHaveProperty('client_secret');
    expect(app.scope).toBe('mcp:read mcp:write');
    expect(
      (service as any).allowsEmailClaims({
        clientId: app.client_id,
        dynamic: true,
        redirectUris: JSON.stringify(app.redirect_uris),
      })
    ).toBe(false);
  });

  it.each([
    'https://grok.com/connectors-oauth-exchange-code/',
    'https://muse.ai/api/hatch/oauth/callback',
    'https://vscode.dev/redirect',
    'https://insiders.vscode.dev/redirect',
  ])('honors the self-hosted callback policy for %s', async (uri) => {
    process.env.FRONTEND_URL = 'https://postdelegate.example';

    await expect(register([uri])).rejects.toMatchObject({
      response: { error: 'invalid_redirect_uri' },
    });

    process.env.MCP_EXTRA_REDIRECT_URIS = uri;
    await expect(register([uri])).resolves.toMatchObject({
      redirect_uris: [uri],
    });
  });

  it('rejects an unknown scheme even when it is not the first uri', async () => {
    await expect(
      register(['http://localhost:1/cb', 'custom-scheme://cb'])
    ).rejects.toMatchObject({ response: { error: 'invalid_redirect_uri' } });
  });

  it.each([
    'javascript:alert(1)',
    'data:text/html,hi',
    'file:///etc/passwd',
    'http://example.com/cb',
    'https://evil.example.org/cb',
    'https://grok.com/connectors-oauth-exchange-code',
    'https://grok.com/connectors-oauth-exchange-code/?next=https://evil.example',
    'https://www.grok.com/connectors-oauth-exchange-code/',
    'https://www.cursor.com/bot/mcp/oauth/callback/other',
    'https://cursor.com/bot/mcp/oauth/callback',
    'https://www.cursor.com.evil.example/bot/mcp/oauth/callback',
    'https://muse.ai/api/hatch/oauth/callback?next=https://evil.example',
    'https://muse.ai.evil.example/api/hatch/oauth/callback',
    'https://other.meta.ai/api/hatch/oauth/callback',
    'https://agent.meta.ai/api/hatch/oauth/callback/',
    'https://platform.muse.ai/oauth/credential-test/callback/other',
    'https://platform.muse.ai/api/hatch/oauth/callback',
    'https://vscode.dev/',
    'https://vscode.dev/redirect/',
    'https://vscode.dev/redirect/other',
    'https://vscode.dev/redirect?next=https://evil.example',
    'https://other.vscode.dev/redirect',
    'https://vscode.dev.evil.example/redirect',
    'http://vscode.dev/redirect',
    'not a url',
  ])('keeps rejecting %s', async (uri) => {
    await expect(register([uri])).rejects.toMatchObject({
      response: { error: 'invalid_redirect_uri' },
    });
  });

  it('matches the known schemes case-insensitively and exactly', async () => {
    await expect(register(['Cursor://x/cb'])).resolves.toBeTruthy();
    // a known name as a prefix of another scheme is not enough
    await expect(register(['cursorx://x/cb'])).rejects.toMatchObject({
      response: { error: 'invalid_redirect_uri' },
    });
    await expect(register(['claude-evil://cb'])).rejects.toMatchObject({
      response: { error: 'invalid_redirect_uri' },
    });
  });
});

describe('OAuthService.registerDynamicClient MCP directory callbacks', () => {
  const env = { ...process.env };
  const vercel = 'https://connect.vercel.com/callback';
  const zapier =
    'https://zapier.com/dashboard/auth/oauth/return/App123456CLIAPI/';
  beforeEach(() => {
    process.env.JWT_SECRET = 'unit-test-secret';
    process.env.DCR_VERIFIED_DOMAINS = 'claude.ai,chatgpt.com';
    process.env.MCP_EXTRA_REDIRECT_URIS = ` ${vercel} ,${zapier},http://insecure.example/cb`;
  });
  afterAll(() => {
    process.env = env;
  });

  it.each([vercel, zapier])(
    'accepts the exact callback %s from MCP_EXTRA_REDIRECT_URIS',
    async (uri) => {
      await expect(register([uri])).resolves.toMatchObject({
        redirect_uris: [uri],
      });
    }
  );

  it.each([
    // no vendor host is allowed by itself, only listed exact URLs
    'https://smithery.ai/oauth/callback',
    'https://smithery.run/oauth/callback',
    'https://glama.ai/mcp/oauth/callback',
    // other paths, queries or hosts next to a listed URL
    'https://connect.vercel.com/callback/other',
    'https://connect.vercel.com/callback?next=https://evil.example',
    'https://connect.vercel.com/other',
    'https://evil.vercel.com/callback',
    'https://zapier.com/dashboard/auth/oauth/return/App999999CLIAPI/',
    'https://zapier.com/dashboard/auth/oauth/return/App123456CLIAPI',
    'https://evil.zapier.com/dashboard/auth/oauth/return/App123456CLIAPI/',
    // http, even when listed
    'http://connect.vercel.com/callback',
    'http://insecure.example/cb',
  ])('rejects %s', async (uri) => {
    await expect(register([uri])).rejects.toMatchObject({
      response: { error: 'invalid_redirect_uri' },
    });
  });

  it('rejects configured-only callbacks when MCP_EXTRA_REDIRECT_URIS is unset', async () => {
    delete process.env.MCP_EXTRA_REDIRECT_URIS;

    await expect(register([vercel])).rejects.toMatchObject({
      response: { error: 'invalid_redirect_uri' },
    });
  });

  it('never gives a directory client the email claims', async () => {
    process.env.OPENAI_OAUTH_CLIENT_ID = 'chatgpt-static-client';

    await expect(register([vercel])).resolves.toMatchObject({
      scope: 'mcp:read mcp:write',
    });
    expect(
      (setup().service as any).allowsEmailClaims({
        clientId: 'pcd_x',
        dynamic: true,
        redirectUris: JSON.stringify([vercel]),
      })
    ).toBe(false);
  });
});
