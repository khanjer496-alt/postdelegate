'use client';

import { FC, useState, useCallback } from 'react';
import { useSWRConfig } from 'swr';
import { useUser } from '../layout/user.context';
import copy from 'copy-to-clipboard';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { useVariables } from '@gitroom/react/helpers/variable.context';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useDecisionModal } from '@gitroom/frontend/components/layout/new-modal';
import { McpClientIcon } from '@gitroom/frontend/components/public-api/mcp.client.icons';
import clsx from 'clsx';

// These clients accept a server URL in settings or in chat.
export const remoteMcpClients = {
  Claude:
    'In Claude go to Customize > Connectors > Add custom connector and paste this URL.',
  ChatGPT:
    'In ChatGPT open Plugins, click + > Add custom MCP server and paste this URL.',
  Grok: 'In Grok Connectors, choose New Connector, then Custom.',
  'Grok Bot': 'In Grok Bot, add a custom Remote HTTPS connector.',
  'Meta Muse': 'Ask Muse in chat to add this URL as a custom connector with OAuth.',
  OpenBot: 'In OpenBot Marketplace, open Apps and choose Add custom.',
  'Other MCP client': 'Add this URL as a Streamable HTTP server.',
} as const;

export const mcpClients = [
  'OpenClaw',
  'Hermes',
  'NanoClaw',
  'Claude Code',
  'Grok Build',
  'Cursor',
  'Codex',
  'VS Code / Copilot',
  'Windsurf',
  'Amp',
  'Gemini CLI',
  'Goose',
  'Warp',
] as const;

export type RemoteMcpClient = keyof typeof remoteMcpClients;
export type McpClient = (typeof mcpClients)[number];
export type AnyMcpClient = RemoteMcpClient | McpClient;

// oauth: no API key, the client registers itself (DCR) and the user signs in to PostDelegate
// apikey: the organization API key as a Bearer header, for clients supporting headers
export type McpAuth = 'oauth' | 'apikey';

// /mcp accepts OAuth and Authorization headers. Preserve the configured API
// prefix (production: /api), matching its protected-resource discovery metadata.
export const getMcpOauthUrl = (mcpBase: string) =>
  `${mcpBase.replace(/\/+$/, '')}/mcp`;

// Clients without a documented custom-header setting must use OAuth.
const oauthOnlyMcpClients: McpClient[] = ['NanoClaw', 'Goose'];
export const apiKeyMcpClients = mcpClients.filter(
  (client) => !oauthOnlyMcpClients.includes(client)
);

export const isRemoteMcpClient = (client: string): client is RemoteMcpClient =>
  client in remoteMcpClients;

export const getMcpConfig = (
  client: AnyMcpClient,
  auth: McpAuth,
  mcpBase: string,
  apiKey: string
): { config: string; hint: string } => {
  if (isRemoteMcpClient(client)) {
    const setup = aiClientSetups.find((item) => item.client === client);
    return {
      config: getMcpOauthUrl(mcpBase),
      hint: setup?.prompt
        ? remoteMcpClients[client]
        : remoteMcpClients[client] + ' Add credentials in the connector settings.',
    };
  }

  const oauthUrl = getMcpOauthUrl(mcpBase);
  const urlBase = oauthUrl;
  const bearer = `Bearer ${apiKey}`;

  const json = (obj: object) => JSON.stringify(obj, null, 2);

  if (auth === 'oauth') {
    switch (client) {
      case 'Grok Build':
        return {
          config: `grok mcp add --transport http postdelegate ${oauthUrl}`,
          hint: 'Run this command in your terminal.',
        };
      case 'Claude Code':
        return {
          config: `claude mcp add --transport http postdelegate ${oauthUrl}`,
          hint: 'Run this command in your terminal.',
        };
      case 'Cursor':
        return {
          config: json({ mcpServers: { postdelegate: { url: oauthUrl } } }),
          hint: 'Add to .cursor/mcp.json in your project root.',
        };
      case 'VS Code / Copilot':
        return {
          config: json({
            servers: { postdelegate: { type: 'http', url: oauthUrl } },
          }),
          hint: 'Add to .vscode/mcp.json in your project root.',
        };
      case 'Windsurf':
        return {
          config: json({
            mcpServers: { postdelegate: { serverUrl: oauthUrl } },
          }),
          hint: 'Add to ~/.codeium/windsurf/mcp_config.json',
        };
      case 'Amp':
        return {
          config: `amp mcp add postdelegate ${oauthUrl}`,
          hint: 'Run this command in your terminal.',
        };
      case 'Codex':
        return {
          config: `# ~/.codex/config.toml\n\n[mcp_servers.postdelegate]\nurl = "${oauthUrl}"`,
          hint: 'Add to ~/.codex/config.toml, then run: codex mcp login postdelegate',
        };
      case 'Gemini CLI':
        // httpUrl is streamable HTTP, url would be SSE
        return {
          config: json({ mcpServers: { postdelegate: { httpUrl: oauthUrl } } }),
          hint: 'Add to ~/.gemini/settings.json',
        };
      case 'Goose':
        return {
          config: `# ~/.config/goose/config.yaml\n\nextensions:\n  postdelegate:\n    name: PostDelegate\n    type: streamable_http\n    uri: ${oauthUrl}\n    enabled: true\n    timeout: 300`,
          hint: 'Add to ~/.config/goose/config.yaml, or use goose configure > Add Extension > Remote Extension (Streamable HTTP).',
        };
      case 'Warp':
        return {
          config: json({ postdelegate: { url: oauthUrl } }),
          hint: 'Settings > MCP Servers > + Add, then paste this config.',
        };
      case 'Hermes':
        return {
          config: `hermes mcp add postdelegate --url ${oauthUrl} --auth oauth`,
          hint: 'Run this command in your terminal.',
        };
      case 'OpenClaw':
        return {
          config: `openclaw mcp add postdelegate --url ${oauthUrl} --transport streamable-http --auth oauth && openclaw mcp login postdelegate`,
          hint: 'Run this command in your terminal.',
        };
      case 'NanoClaw':
        return {
          config: `ncl groups config add-mcp-server --id <group-id> --name postdelegate --url ${oauthUrl}`,
          hint: 'Run this in your terminal, replace <group-id> with the agent group that should get PostDelegate.',
        };
    }
  }

  switch (client) {
    case 'Grok Build':
      return {
        config: `grok mcp add --transport http postdelegate ${urlBase} --header "Authorization: ${bearer}"`,
        hint: 'Run this command in your terminal.',
      };
    case 'Claude Code':
      return {
        config: `claude mcp add --transport http postdelegate ${urlBase} --header "Authorization: ${bearer}"`,
        hint: 'Run this command in your terminal.',
      };
    case 'Cursor':
      return {
        config: json({
          mcpServers: {
            postdelegate: { url: urlBase, headers: { Authorization: bearer } },
          },
        }),
        hint: 'Add to .cursor/mcp.json in your project root.',
      };
    case 'VS Code / Copilot':
      return {
        config: json({
          servers: {
            postdelegate: {
              type: 'http',
              url: urlBase,
              headers: { Authorization: bearer },
            },
          },
        }),
        hint: 'Add to .vscode/mcp.json in your project root.',
      };
    case 'Windsurf':
      return {
        config: json({
          mcpServers: {
            postdelegate: {
              serverUrl: urlBase,
              headers: { Authorization: bearer },
            },
          },
        }),
        hint: 'Add to ~/.codeium/windsurf/mcp_config.json',
      };
    case 'Amp':
      return {
        config: json({
          'amp.mcpServers': {
            postdelegate: { url: urlBase, headers: { Authorization: bearer } },
          },
        }),
        hint: 'Add to your Amp settings.json',
      };
    case 'Codex':
      return {
        config: `# ~/.codex/config.toml\n\n[mcp_servers.postdelegate]\nurl = "${urlBase}"\nhttp_headers = { "Authorization" = "${bearer}" }`,
        hint: 'Add to ~/.codex/config.toml',
      };
    case 'Gemini CLI':
      return {
        config: json({
          mcpServers: {
            postdelegate: {
              httpUrl: urlBase,
              headers: { Authorization: bearer },
            },
          },
        }),
        hint: 'Add to ~/.gemini/settings.json',
      };
    case 'Warp':
      return {
        config: json({
          postdelegate: { url: urlBase, headers: { Authorization: bearer } },
        }),
        hint: 'Settings > MCP Servers > + Add, then paste this config.',
      };
    case 'Hermes':
      return {
        config: `# ~/.hermes/config.yaml\n\nmcp_servers:\n  postdelegate:\n    url: "${urlBase}"\n    headers:\n      Authorization: "${bearer}"`,
        hint: 'Add to ~/.hermes/config.yaml, then run /reload-mcp in the chat.',
      };
    case 'OpenClaw':
      return {
        config: json({
          mcp: {
            servers: {
              postdelegate: {
                url: urlBase,
                transport: 'streamable-http',
                headers: { Authorization: bearer },
              },
            },
          },
        }),
        hint: 'Add to ~/.openclaw/openclaw.json',
      };
    case 'Goose':
      // No documented header setting: use the OAuth setup instead.
      return getMcpConfig(client, 'oauth', mcpBase, apiKey);
    case 'NanoClaw':
      // No documented header setting: use the existing OAuth setup instead.
      return {
        config: `ncl groups config add-mcp-server --id <group-id> --name postdelegate --url ${oauthUrl}`,
        hint: 'Use OAuth for this client. Replace <group-id> with the agent group that should get PostDelegate.',
      };
  }
};

export const CopyButton = ({
  text,
  label,
}: {
  text: string;
  label: string;
}) => {
  const toaster = useToaster();
  const t = useT();
  return (
    <button
      type="button"
      onClick={() => {
        if (copy(text)) {
          toaster.show(t('copied_to_clipboard', 'Copied to clipboard'), 'success');
          return;
        }
        toaster.show(t('ai_setup_copy_manually', 'Select and copy the text.'), 'warning');
      }}
      className="cursor-pointer px-[16px] min-h-[44px] bg-btnSimple hover:bg-boxHover transition-colors rounded-[8px] text-[13px] font-[600] flex items-center gap-[6px]"
    >
      <svg
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
        <path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1" />
      </svg>
      {label}
    </button>
  );
};

export const mcpDocsUrl = 'https://postdelegate.com/docs/mcp';

// The name a one-click install gives the server inside the client
const mcpServerName = 'postdelegate';

// One-click install links, each in the format its client documents:
// https://cursor.com/docs/context/mcp/install-links
// https://code.visualstudio.com/api/extension-guides/mcp
// https://goose-docs.ai/docs/getting-started/using-extensions
// They only carry the server URL, the client signs in with OAuth afterwards.
export const getCursorInstallLink = (url: string) =>
  `cursor://anysphere.cursor-deeplink/mcp/install?name=${mcpServerName}&config=${encodeURIComponent(
    btoa(JSON.stringify({ url }))
  )}`;

export const getVsCodeInstallLink = (url: string, insiders = false) =>
  `${insiders ? 'vscode-insiders' : 'vscode'}:mcp/install?${encodeURIComponent(
    JSON.stringify({ name: mcpServerName, type: 'http', url })
  )}`;

export const getGooseInstallLink = (url: string) =>
  `goose://extension?${Object.entries({
    url,
    type: 'streamable_http',
    id: mcpServerName,
    name: 'PostDelegate',
    description: 'Create and schedule social media posts',
  })
    .map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
    .join('&')}`;

// A translated text: the translation key and its English default
type TranslatedText = readonly [key: string, text: string];

export interface AiClientSetup {
  client: AnyMcpClient;
  // the subscriptions that can use it, from the client's own docs
  plan?: TranslatedText;
  // the steps before signing in, the generic config steps when missing
  steps?: TranslatedText[];
  prompt?: TranslatedText;
  install?: (url: string) => { label: string; href: string }[];
  guideUrl?: string;
  label?: TranslatedText;
  quickConnect?: boolean;
  agentKeySetup?: boolean;
}

// Setup instructions for each assistant, in the order shown in the picker.
export const aiClientSetups: AiClientSetup[] = [
  {
    client: 'Claude',
    plan: [
      'ai_client_claude_plan',
      'Claude Free (one custom connector), Pro, Max, Ultra, Team and Enterprise. On Team and Enterprise an owner adds it first under Organization settings > Connectors.',
    ],
    steps: [
      [
        'ai_client_claude_step_1',
        'In Claude Connectors, choose Add, then Custom and Web.',
      ],
      [
        'ai_client_claude_step_2',
        'Name it PostDelegate and paste the URL. Choose Sign in now and, if asked, Register automatically.',
      ],
    ],
  },
  {
    client: 'ChatGPT',
    plan: [
      'ai_client_chatgpt_plan',
      'Full access on ChatGPT Business, Enterprise and Edu, where an admin or owner adds it. Pro can connect with read-only access. OpenAI does not list Plus or Free.',
    ],
    steps: [
      [
        'ai_client_chatgpt_step_1',
        'In ChatGPT Plugins on the web, click + and choose Add custom MCP server.',
      ],
      [
        'ai_client_chatgpt_step_2',
        'Name it PostDelegate, paste the URL, choose OAuth, and create the plugin.',
      ],
    ],
  },
  {
    client: 'Claude Code',
    plan: [
      'ai_client_claude_code_plan',
      'Your Claude Pro, Max, Team or Enterprise subscription.',
    ],
    steps: [
      ['connect_code_step_1', 'Run the command above in your terminal.'],
      [
        'connect_code_step_2',
        'Start Claude Code, type /mcp, choose postdelegate and select "Authenticate".',
      ],
    ],
  },
  {
    client: 'Codex',
    quickConnect: true,
    plan: [
      'ai_client_codex_plan',
      'Sign in to Codex with your ChatGPT account. You can connect without an OpenAI API key.',
    ],
    steps: [
      [
        'ai_client_codex_step_1',
        'On your computer, open Codex in the ChatGPT desktop app. In Settings, open MCP servers and select Add server.',
      ],
      [
        'ai_client_codex_step_2',
        'Name it PostDelegate, choose Streamable HTTP and paste the URL above. Save and select Restart.',
      ],
      [
        'ai_client_codex_step_3',
        'Back in MCP servers, choose Authenticate for PostDelegate to connect your workspace.',
      ],
    ],
    guideUrl: `${mcpDocsUrl}/clients#codex`,
  },
  {
    client: 'Grok',
    steps: [
      ['ai_client_grok_step_1', "In Grok Connectors, choose New Connector, then Custom."],
      ['ai_client_grok_step_2', "Name it PostDelegate and paste the server URL above."],
    ],
    guideUrl: `${mcpDocsUrl}/clients#grok`,
  },
  {
    client: 'Grok Bot',
    steps: [
      ['ai_client_grok_bot_step_1', "In Grok Bot, open Connect apps and choose Add a custom connector."],
      ['ai_client_grok_bot_step_2', "Choose Remote HTTPS, name it PostDelegate, paste the server URL, and choose Add plugin."],
    ],
    guideUrl: `${mcpDocsUrl}/clients#grok-bot`,
    agentKeySetup: true,
  },
  {
    client: 'Meta Muse',
    prompt: [
      'ai_client_muse_prompt',
      'Add PostDelegate as a custom connector using {{url}} over HTTP with OAuth. Send me the sign-in link. After I approve, list my connected channels only. Do not create or publish anything.',
    ],
    steps: [
      [
        'ai_client_muse_step_1',
        'Paste the prompt into a new Muse chat and open the sign-in link. Keep passwords and API keys out of chat.',
      ],
    ],
    guideUrl: `${mcpDocsUrl}/clients#muse`,
  },
  {
    client: 'OpenBot',
    steps: [
      ['ai_client_openbot_step_1', "Open Marketplace, select Apps, then choose Add custom."],
      ['ai_client_openbot_step_2', "Save PostDelegate with the server URL above."],
    ],
    guideUrl: `${mcpDocsUrl}/clients#openbot`,
  },
  {
    client: 'Hermes',
    quickConnect: true,
    steps: [
      ['connect_code_step_1', 'Run the command above in your terminal.'],
      ['ai_client_hermes_step_2', "Run hermes mcp login postdelegate to connect your workspace."],
    ],
    guideUrl: `${mcpDocsUrl}/clients#hermes`,
    agentKeySetup: true,
  },
  {
    client: 'Other MCP client',
    label: ['ai_client_other_label', "Other assistant or bot"],
    steps: [['ai_client_other_step_1', "Add the server URL to your client's MCP settings and choose Streamable HTTP."]],
    guideUrl: `${mcpDocsUrl}/clients#any-other-client`,
    agentKeySetup: true,
  },
  {
    client: 'Grok Build',
    steps: [
      ['connect_code_step_1', 'Run the command above in your terminal.'],
      ['ai_client_grok_build_step_2', "In Grok Build, open /mcps, select postdelegate, and press i to sign in."],
    ],
    guideUrl: `${mcpDocsUrl}/clients#grok-build`,
  },
  {
    client: 'Cursor',
    plan: ['ai_client_cursor_plan', 'Your Cursor plan.'],
    steps: [
      [
        'ai_client_install_step',
        'Click the install button above and confirm in the app, or add the configuration below by hand.',
      ],
    ],
    install: (url) => [{ label: 'Cursor', href: getCursorInstallLink(url) }],
  },
  {
    client: 'VS Code / Copilot',
    plan: [
      'ai_client_vscode_plan',
      'Every GitHub Copilot plan, Free included. On Copilot Business and Enterprise an admin turns on the "MCP servers in Copilot" policy first.',
    ],
    steps: [
      [
        'ai_client_install_step',
        'Click the install button above and confirm in the app, or add the configuration below by hand.',
      ],
    ],
    install: (url) => [
      { label: 'VS Code', href: getVsCodeInstallLink(url) },
      { label: 'VS Code Insiders', href: getVsCodeInstallLink(url, true) },
    ],
  },
  {
    client: 'Gemini CLI',
    plan: [
      'ai_client_gemini_cli_plan',
      'Gemini CLI signed in with your Google account. Google moved unpaid and Google One accounts to Antigravity CLI in June 2026.',
    ],
    steps: [
      [
        'ai_client_gemini_cli_step_1',
        'Add the configuration above to ~/.gemini/settings.json.',
      ],
      [
        'ai_client_gemini_cli_step_2',
        'Start Gemini CLI and run /mcp auth postdelegate.',
      ],
    ],
  },
  {
    client: 'Windsurf',
    plan: [
      'ai_client_windsurf_plan',
      'Your Windsurf plan. On Teams and Enterprise an admin may need to allow MCP.',
    ],
  },
  {
    client: 'Goose',
    plan: [
      'ai_client_goose_plan',
      'Any model provider you set up in Goose, which is free and open source.',
    ],
    steps: [
      [
        'ai_client_install_step',
        'Click the install button above and confirm in the app, or add the configuration below by hand.',
      ],
    ],
    install: (url) => [{ label: 'Goose', href: getGooseInstallLink(url) }],
  },
  { client: 'Amp' },
  { client: 'Warp' },
  { client: 'OpenClaw' },
  { client: 'NanoClaw' },
];

const webConnectorSettings: Partial<Record<RemoteMcpClient, string>> = {
  Claude: 'https://claude.ai/customize/connectors',
  ChatGPT: 'https://chatgpt.com/plugins',
  Grok: 'https://grok.com/connectors',
  'Meta Muse': 'https://muse.ai/',
};

export const ConnectAiSection: FC<{
  compact?: boolean;
  initialClient?: AnyMcpClient;
}> = ({ compact, initialClient = 'Claude' }) => {
  const t = useT();
  const user = useUser();
  const { backendUrl, mcpUrl } = useVariables();
  const [client, setClient] = useState<AnyMcpClient>(initialClient);

  const mcpBase = mcpUrl || backendUrl;
  const oauthUrl = getMcpOauthUrl(mcpBase);
  const clients = compact
    ? aiClientSetups.filter(
        ({ client, quickConnect }) => isRemoteMcpClient(client) || quickConnect
      )
    : aiClientSetups;
  const setup = clients.find((item) => item.client === client) || clients[0];
  const settingsUrl = isRemoteMcpClient(setup.client)
    ? webConnectorSettings[setup.client]
    : undefined;
  const installLinks = setup.install?.(oauthUrl) || [];
  const prompt =
    setup.prompt &&
    t(...setup.prompt, {
      url: oauthUrl,
      interpolation: { escapeValue: false },
    });

  const snippet =
    isRemoteMcpClient(setup.client) || setup.client === 'Codex'
      ? undefined
      : getMcpConfig(setup.client, 'oauth', mcpBase, '');

  const steps = [
    ...(setup.steps || [
      [
        'connect_other_step_1',
        'Add the configuration above to your tool, the line above it says where it goes.',
      ],
      [
        'connect_other_step_2',
        'Restart or reload the tool so it picks up the new MCP server.',
      ],
    ]),
    [
      'connect_sign_in_step',
      'Sign in to PostDelegate when asked, choose your workspace and approve access.',
    ],
  ].map(([key, text]) => t(key, text));

  return (
    <div className={clsx('min-w-0', !compact && 'bg-newBgColorInnerInner rounded-[12px] border border-newBorder overflow-hidden')}>
      {!compact && (
        <div className="bg-newBgColorInner px-[20px] mobile:px-[14px] py-[14px] border-b border-newBorder">
          <div className="text-[15px] font-[600]">
            {t('ai_subscription_title', 'Connect your AI assistant')}
          </div>
          <div className="text-[13px] text-textItemBlur mt-[2px]">
            {t(
              'ai_subscription_description',
              'Choose your assistant, add the server URL, and connect your workspace.'
            )}
          </div>
        </div>
      )}
      <div className={clsx('flex min-w-0 flex-col gap-[16px]', !compact && 'p-[20px] mobile:p-[14px]')}>
        <div className="flex flex-wrap gap-[6px]">
          {clients.map((item) => (
            <button
              key={item.client}
              type="button"
              aria-pressed={client === item.client}
              className={clsx(
                'cursor-pointer px-[12px] min-h-[44px] text-[13px] font-[500] rounded-[8px] transition-colors flex items-center gap-[6px] focus-visible:ring-2 focus-visible:ring-btnPrimary',
                client === item.client
                  ? 'bg-btnPrimary text-white'
                  : 'bg-btnSimple text-textItemBlur hover:bg-boxHover hover:text-textColor'
              )}
              onClick={() => setClient(item.client)}
            >
              <McpClientIcon client={item.client} size={14} />
              {item.label ? t(...item.label) : item.client}
            </button>
          ))}
        </div>
        {!!setup.plan && (
          <div className="text-[13px] text-textItemBlur">
            <span className="font-[600] text-textColor">
              {t('ai_subscription_plans', 'Works with:')}
            </span>{' '}
            {t(setup.plan[0], setup.plan[1])}
          </div>
        )}
        {!!installLinks.length && (
          <div className="flex flex-col gap-[6px]">
            <div className="text-[13px] font-[600] text-textItemBlur">
              {t('one_click_install', 'One-click install')}
            </div>
            <div className="flex flex-wrap gap-[8px]">
              {installLinks.map((link) => (
                <a
                  key={link.label}
                  href={link.href}
                  className="px-[16px] h-[36px] bg-btnPrimary text-white hover:opacity-90 transition-opacity rounded-[8px] text-[13px] font-[600] flex items-center gap-[6px]"
                >
                  <McpClientIcon client={setup.client} size={14} />
                  {link.label}
                </a>
              ))}
            </div>
          </div>
        )}
        <div className="flex flex-col gap-[6px]">
          <div className="text-[13px] font-[600] text-textItemBlur">
            {prompt
              ? t('ai_setup_prompt', 'Setup prompt')
              : t('mcp_server_url', 'MCP server URL')}
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-[8px]">
            {prompt ? (
              <p
                dir="auto"
                className="min-w-0 max-w-full select-all rounded-[8px] border border-newBorder bg-newBgColorInner px-3 py-2 text-sm leading-relaxed [overflow-wrap:anywhere]"
              >
                {prompt}
              </p>
            ) : (
              <code dir="ltr" className="min-w-0 max-w-full select-all bg-newBgColorInner border border-newBorder rounded-[8px] px-[12px] min-h-[36px] py-[8px] flex items-center text-[13px] break-all">
                {oauthUrl}
              </code>
            )}
            <CopyButton
              text={prompt || oauthUrl}
              label={
                prompt
                  ? t('ai_setup_copy_prompt', 'Copy prompt')
                  : t('copy_url', 'Copy URL')
              }
            />
            {settingsUrl && (
              <a
                href={settingsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex min-h-[44px] min-w-0 items-center justify-center rounded-[8px] bg-btnCta px-[14px] py-[8px] text-center text-[13px] font-[600] text-btnCtaText hover:bg-btnCtaHover focus-visible:ring-2 focus-visible:ring-btnPrimary"
              >
                {t('ai_setup_open_client', 'Open {{client}}', { client: setup.client })}
              </a>
            )}
          </div>
        </div>
        {!!snippet && (
          <div className="flex flex-col gap-[6px]">
            <div className="text-[12px] text-textItemBlur font-[500]">
              {!!installLinks.length &&
                `${t('manual_setup', 'Manual setup')}: `}
              {snippet.hint}
            </div>
            <pre className="bg-newBgColorInner border border-newBorder rounded-[8px] p-[16px] text-[13px] whitespace-pre-wrap break-all overflow-x-auto leading-[1.6]">
              {snippet.config}
            </pre>
            <div className="flex flex-wrap gap-[8px]">
              <CopyButton text={snippet.config} label={t('copy', 'Copy')} />
            </div>
          </div>
        )}
        <ol className="flex flex-col gap-[10px]">
          {steps.map((step, index) => (
            <li key={index} className="flex items-start gap-[10px]">
              <span className="shrink-0 w-[22px] h-[22px] rounded-full bg-btnSimple text-[12px] font-[600] flex items-center justify-center">
                {index + 1}
              </span>
              <span className="text-[14px] leading-[22px]">{step}</span>
            </li>
          ))}
        </ol>
        {setup.agentKeySetup && (
          <div className="flex min-w-0 flex-col gap-2 text-sm text-textItemBlur">
            <p>
              {t(
                'ai_client_headless_key',
                "For a bot that runs without a browser, ask your workspace admin for a scoped agent key and store it in the bot's secret settings."
              )}
            </p>
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <code dir="ltr" className="min-w-0 break-all text-[13px]">
                Authorization: Bearer YOUR_AGENT_KEY
              </code>
              <CopyButton
                text="Authorization: Bearer YOUR_AGENT_KEY"
                label={t('copy', 'Copy')}
              />
            </div>
            {(user?.role === 'ADMIN' || user?.role === 'SUPERADMIN') && (
              <a
                href="/settings?tab=global_settings#agent-access"
                target="_blank"
                rel="noopener noreferrer"
                className="w-fit font-semibold text-btnPrimary hover:underline"
              >
                {t('ai_client_open_agent_access', 'Open Agent access')}
              </a>
            )}
          </div>
        )}
        <div>
          <a
            href={setup.guideUrl ?? mcpDocsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[13px] font-[600] text-btnPrimary hover:underline"
          >
            {t('connect_read_guide', 'Read the full setup guide')}
          </a>
        </div>
      </div>
    </div>
  );
};

// MCP clients that can't sign in with OAuth, or that you want to run without
// a browser, connect with the organization API key instead
const McpSection = ({
  user,
  mcpBase,
}: {
  user: { publicApi: string };
  mcpBase: string;
}) => {
  const t = useT();
  const [activeClient, setActiveClient] = useState<AnyMcpClient>('Claude Code');
  const [revealed, setRevealed] = useState(false);

  const { config, hint } = getMcpConfig(
    activeClient,
    'apikey',
    mcpBase,
    user.publicApi
  );

  const baseUrl = getMcpOauthUrl(mcpBase);

  const maskedConfig = revealed
    ? config
    : config.replace(
        new RegExp(user.publicApi.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'),
        '*'.repeat(user.publicApi.length)
      );

  return (
    <div className="bg-newBgColorInnerInner rounded-[12px] border border-newBorder overflow-hidden">
      <div className="bg-newBgColorInner px-[20px] mobile:px-[14px] py-[14px] border-b border-newBorder flex items-start justify-between gap-[12px] mobile:flex-col">
        <div>
          <div className="text-[15px] font-[600]">
            {t('mcp_api_key_configuration', 'MCP with an API key')}
          </div>
          <div className="text-[13px] text-textItemBlur mt-[2px]">
            {t(
              'mcp_api_key_description',
              'For clients supporting custom headers, use Authorization: Bearer with the URL below. Other clients must use OAuth above. Never put the key in a URL.'
            )}
          </div>
        </div>
      </div>
      <div className="p-[20px] mobile:p-[14px] flex flex-col gap-[16px]">
        <div className="flex flex-col gap-[6px]">
          <div className="text-[13px] font-[600] text-textItemBlur">
            {t('mcp_client', 'Client')}
          </div>
          <div className="flex flex-wrap gap-[6px]">
            {apiKeyMcpClients.map((client) => (
              <button
                key={client}
                type="button"
                className={clsx(
                  'cursor-pointer px-[14px] h-[36px] text-[13px] font-[500] rounded-[8px] transition-colors flex items-center gap-[8px]',
                  activeClient === client
                    ? 'bg-btnPrimary text-white'
                    : 'bg-btnSimple text-textItemBlur hover:bg-boxHover hover:text-textColor'
                )}
                onClick={() => setActiveClient(client as AnyMcpClient)}
              >
                <McpClientIcon client={client} />
                {client}
              </button>
            ))}
          </div>
        </div>
        <div className="flex flex-col gap-[8px]">
          <div className="text-[12px] text-textItemBlur font-[500]">{hint}</div>
          <pre className="bg-newBgColorInner border border-newBorder rounded-[8px] p-[16px] text-[13px] whitespace-pre-wrap break-all overflow-x-auto leading-[1.6]">
            {maskedConfig}
          </pre>
          <div className="flex flex-wrap gap-[8px]">
            <button
              type="button"
              onClick={() => setRevealed(!revealed)}
              className="cursor-pointer px-[16px] h-[36px] bg-btnSimple hover:bg-boxHover transition-colors rounded-[8px] text-[13px] font-[600] flex items-center gap-[6px]"
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                {revealed ? (
                  <>
                    <path d="M17.94 17.94A10.07 10.07 0 0112 20c-7 0-11-8-11-8a18.45 18.45 0 015.06-5.94" />
                    <path d="M9.9 4.24A9.12 9.12 0 0112 4c7 0 11 8 11 8a18.5 18.5 0 01-2.16 3.19" />
                    <line x1="1" y1="1" x2="23" y2="23" />
                  </>
                ) : (
                  <>
                    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                    <circle cx="12" cy="12" r="3" />
                  </>
                )}
              </svg>
              {revealed ? t('hide', 'Hide') : t('reveal', 'Reveal')}
            </button>
            <CopyButton text={config} label={t('copy', 'Copy')} />
            {!isRemoteMcpClient(activeClient) && (
              <CopyButton text={baseUrl} label={t('copy_url', 'Copy URL')} />
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

const PublicApiContent = () => {
  const user = useUser();
  const { backendUrl, frontEndUrl, mcpUrl } = useVariables();
  const toaster = useToaster();
  const fetch = useFetch();
  const decision = useDecisionModal();
  const { mutate } = useSWRConfig();
  const [reveal, setReveal] = useState(false);
  const t = useT();

  const rotateKey = useCallback(async () => {
    const approved = await decision.open({
      title: t('rotate_api_key', 'Rotate API Key?'),
      description: t(
        'rotate_api_key_description',
        'This will generate a new API key and invalidate the current one. Any integrations using the old key will stop working.'
      ),
      approveLabel: t('rotate', 'Rotate'),
      cancelLabel: t('cancel', 'Cancel'),
    });
    if (!approved) return;
    await fetch('/user/api-key/rotate', { method: 'POST' });
    await mutate('/user/self');
    setReveal(false);
    toaster.show(
      t('api_key_rotated', 'API Key rotated successfully'),
      'success'
    );
  }, [decision, fetch, mutate, toaster]);

  if (!user || !user.publicApi) {
    return null;
  }

  const mcpBase = mcpUrl || backendUrl;
  const apiBase = `${backendUrl}/public/v1`;

  return (
    <div className="flex flex-col gap-[40px]">
      <ConnectAiSection />
      <div className="text-[14px] text-textColor leading-[1.7]">
        {t(
          'api_auth_note_line1',
          'Use your API Key to automate your own account.'
        )}
        <br />
        {t(
          'api_auth_note_line2',
          'If you are building a product that schedules posts on behalf of other PostDelegate users,'
        )}
        <br />
        {t(
          'api_auth_note_line3',
          'create an OAuth App under the "Apps" tab. Your users will authorize your app via OAuth2,'
        )}
        <br />
        {t(
          'api_auth_note_line4',
          'and you will receive a pos_ prefixed token that works with the API and MCP — just like an API Key.'
        )}
      </div>
      <div className="bg-newBgColorInnerInner rounded-[12px] border border-newBorder overflow-hidden">
        <div className="bg-newBgColorInner px-[20px] mobile:px-[14px] py-[14px] border-b border-newBorder flex items-start justify-between gap-[12px] mobile:flex-col">
          <div>
            <div className="text-[15px] font-[600]">
              {t('api_key', 'API Key')}
            </div>
            <div className="text-[13px] text-customColor18 mt-[2px]">
              {t(
                'use_postiz_api_to_integrate_with_your_tools',
                'Use PostDelegate API to integrate with your tools.'
              )}
            </div>
          </div>
        </div>
        <div className="p-[20px] mobile:p-[14px] flex flex-col gap-[16px]">
          <div className="flex flex-col gap-[6px]">
            <div className="text-[13px] font-[600] text-customColor18">
              {t('api_base_url', 'API base URL')}
            </div>
            <div className="flex flex-wrap items-center gap-[8px]">
              <code className="bg-newBgColorInner border border-newBorder rounded-[8px] px-[16px] h-[36px] flex items-center text-[13px] break-all">
                {apiBase}
              </code>
              <CopyButton text={apiBase} label={t('copy_url', 'Copy URL')} />
            </div>
          </div>
          <div className="bg-newBgColorInner border border-newBorder rounded-[8px] px-[16px] h-[44px] flex items-center overflow-hidden">
            <code className="text-[14px] flex-1 truncate">
              {reveal ? (
                user.publicApi
              ) : (
                <span className="flex items-center">
                  <span className="blur-sm select-none">
                    {user.publicApi.slice(0, -5)}
                  </span>
                  <span>{user.publicApi.slice(-5)}</span>
                </span>
              )}
            </code>
          </div>
          <div className="flex flex-wrap gap-[8px]">
            <button
              type="button"
              onClick={() => setReveal(!reveal)}
              className="cursor-pointer px-[16px] h-[36px] bg-btnSimple hover:bg-boxHover transition-colors rounded-[8px] text-[13px] font-[600] flex items-center gap-[6px]"
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                {reveal ? (
                  <>
                    <path d="M17.94 17.94A10.07 10.07 0 0112 20c-7 0-11-8-11-8a18.45 18.45 0 015.06-5.94" />
                    <path d="M9.9 4.24A9.12 9.12 0 0112 4c7 0 11 8 11 8a18.5 18.5 0 01-2.16 3.19" />
                    <line x1="1" y1="1" x2="23" y2="23" />
                  </>
                ) : (
                  <>
                    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                    <circle cx="12" cy="12" r="3" />
                  </>
                )}
              </svg>
              {reveal ? t('hide', 'Hide') : t('reveal', 'Reveal')}
            </button>
            <CopyButton text={user.publicApi} label={t('copy', 'Copy')} />
            <button
              type="button"
              onClick={rotateKey}
              className="cursor-pointer px-[16px] h-[36px] bg-btnSimple hover:bg-boxHover transition-colors rounded-[8px] text-[13px] font-[600] flex items-center gap-[6px]"
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M21.5 2v6h-6" />
                <path d="M21.34 15.57a10 10 0 11-.57-8.38L21.5 8" />
              </svg>
              {t('rotate_key', 'Rotate Key')}
            </button>
            <button
              type="button"
              data-tooltip-id="tooltip"
              data-tooltip-content={t(
                'payload_wizard_description',
                'Building a POST request to /posts can be complex. Use the wizard to schedule a post with the UI, then copy the generated payload.'
              )}
              onClick={() =>
                window.open(`${frontEndUrl}/modal/dark/all`, '_blank')
              }
              className="cursor-pointer px-[16px] h-[36px] bg-btnSimple hover:bg-boxHover transition-colors rounded-[8px] text-[13px] font-[600] flex items-center gap-[6px]"
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M18 13v6a2 2 0 01-2 2H5a2 2 0 01-2-2V8a2 2 0 012-2h6" />
                <polyline points="15 3 21 3 21 9" />
                <line x1="10" y1="14" x2="21" y2="3" />
              </svg>
              {t('open_wizard', 'Open Wizard')}
            </button>
          </div>
        </div>
      </div>

      <McpSection user={user} mcpBase={mcpBase} />
    </div>
  );
};

export const PublicComponent = () => {
  const t = useT();

  return (
    <div className="flex flex-col gap-[20px]">
      <h3 className="text-[20px]">{t('agents', 'Agents')}</h3>
      <PublicApiContent />
    </div>
  );
};
