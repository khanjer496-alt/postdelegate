jest.mock('@gitroom/frontend/components/layout/user.context', () => ({
  useUser: jest.fn(),
}));
jest.mock('@gitroom/helpers/utils/custom.fetch', () => ({
  useFetch: jest.fn(),
}));
jest.mock('@gitroom/react/helpers/variable.context', () => ({
  useVariables: jest.fn(),
}));
jest.mock('@gitroom/react/toaster/toaster', () => ({ useToaster: jest.fn() }));
jest.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: jest.fn(),
}));
jest.mock('@gitroom/frontend/components/layout/new-modal', () => ({
  useDecisionModal: jest.fn(),
}));
jest.mock('@gitroom/frontend/components/public-api/mcp.client.icons', () => ({
  McpClientIcon: () => null,
}));
import {
  aiClientSetups,
  getCursorInstallLink,
  getGooseInstallLink,
  getMcpConfig,
  getMcpOauthUrl,
  isRemoteMcpClient,
  getVsCodeInstallLink,
  mcpClients,
  remoteMcpClients,
} from './public.component';
const clients = [...Object.keys(remoteMcpClients), ...mcpClients] as Parameters<
  typeof getMcpConfig
>[0][];
const key = 'EXAMPLE-API-KEY-DO-NOT-USE';
const endpoint = 'https://app.postdelegate.test/api/mcp';
it('uses the public API-prefix MCP resource for OAuth, with no double slash', () => {
  expect(getMcpOauthUrl('https://app.postdelegate.test/api')).toBe(endpoint);
  expect(getMcpOauthUrl('https://app.postdelegate.test/api/')).toBe(endpoint);
});
it.each(clients)(
  '%s defaults to a credential-free OAuth configuration',
  (client) => {
    const { config } = getMcpConfig(
      client,
      'oauth',
      'https://app.postdelegate.test/api',
      key
    );
    expect(config).toContain(endpoint);
    expect(config).not.toContain(key);
    expect(config).not.toContain('/mcp-oauth-dynamic');
  }
);
it.each(clients)(
  '%s never generates an API key in a URL, including fallback mode',
  (client) => {
    const { config } = getMcpConfig(
      client,
      'apikey',
      'https://app.postdelegate.test/api/',
      key
    );
    const urls = config.match(/https?:\/\/[^\s"'\\]+/g) || [];
    expect(urls.length).toBeGreaterThan(0);
    for (const url of urls) {
      expect(url).not.toContain(key);
      expect(url).toBe(endpoint);
    }
    if (isRemoteMcpClient(client) || ['NanoClaw', 'Goose'].includes(client))
      expect(config).not.toContain(key);
    else expect(config).toContain(`Bearer ${key}`);
  }
);
it('offers every client exactly once in the assistant setup picker', () => {
  expect(aiClientSetups.map((setup) => setup.client).sort()).toEqual(
    [...clients].sort()
  );
});
it('directs chat-based setup to OAuth without asking for credentials', () => {
  const { hint } = getMcpConfig(
    'Meta Muse',
    'oauth',
    'https://app.postdelegate.test/api',
    key
  );
  expect(hint).toContain('custom connector with OAuth');
  expect(hint).not.toContain('Add credentials');
});
it('builds the Cursor install link with the base64 server config', () => {
  const link = new URL(getCursorInstallLink(endpoint));
  expect(link.protocol).toBe('cursor:');
  expect(link.host).toBe('anysphere.cursor-deeplink');
  expect(link.pathname).toBe('/mcp/install');
  expect(link.searchParams.get('name')).toBe('postdelegate');
  expect(
    JSON.parse(Buffer.from(link.searchParams.get('config')!, 'base64').toString())
  ).toEqual({ url: endpoint });
});
it.each([
  [false, 'vscode:mcp/install?'],
  [true, 'vscode-insiders:mcp/install?'],
])('builds the VS Code install link (insiders: %s)', (insiders, prefix) => {
  const link = getVsCodeInstallLink(endpoint, insiders);
  expect(link.startsWith(prefix)).toBe(true);
  expect(JSON.parse(decodeURIComponent(link.slice(prefix.length)))).toEqual({
    name: 'postdelegate',
    type: 'http',
    url: endpoint,
  });
});
it('builds the Goose install link with every parameter encoded', () => {
  const link = getGooseInstallLink(endpoint);
  expect(link.startsWith('goose://extension?')).toBe(true);
  expect(link).not.toContain(' ');
  const params = new URLSearchParams(link.slice('goose://extension?'.length));
  expect(params.get('url')).toBe(endpoint);
  expect(params.get('type')).toBe('streamable_http');
  expect(params.get('id')).toBe('postdelegate');
  expect(params.get('name')).toBe('PostDelegate');
});
it.each(aiClientSetups.filter((setup) => setup.install))(
  '$client install links carry only the credential-free URL',
  (setup) => {
    for (const { href } of setup.install!(endpoint)) {
      expect(href).not.toContain(key);
      expect(href).not.toContain('mcp-oauth-dynamic');
    }
  }
);
