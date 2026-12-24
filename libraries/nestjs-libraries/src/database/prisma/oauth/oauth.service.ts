import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { OAuthRepository } from '@gitroom/nestjs-libraries/database/prisma/oauth/oauth.repository';
import { CreateOAuthAppDto } from '@gitroom/nestjs-libraries/dtos/oauth/create-oauth-app.dto';
import { UpdateOAuthAppDto } from '@gitroom/nestjs-libraries/dtos/oauth/update-oauth-app.dto';
import { RegisterClientDto } from '@gitroom/nestjs-libraries/dtos/oauth/register-client.dto';
import { makeSecureId } from '@gitroom/nestjs-libraries/services/make.secure.id';
import { AuthService } from '@gitroom/helpers/auth/auth.service';
import {
  readLegacySecret,
  SecretCrypto,
  writeSecret,
} from '@gitroom/nestjs-libraries/database/prisma/secrets/secret.crypto';
import {
  CHATGPT_DIRECTORY_MCP_PATH,
  extractBearerToken,
} from '@gitroom/nestjs-libraries/chat/oauth-types';
import { createHash } from 'crypto';
import { OAuthApp } from '@prisma/client';
import type { SelfHostedInstance } from '@gitroom/nestjs-libraries/chat/mcp.relay.service';

const openAiOAuthClientId = () =>
  process.env.OPENAI_OAUTH_CLIENT_ID?.trim();

const enableOidcEmailClaims = () => Boolean(openAiOAuthClientId());

// These prefixes distinguish grants for the hosted directory. The random
// secret and its prefix are both covered by the existing credential hash.
const chatgptDirectoryCodePrefix = 'pcc_chatgpt_';
// Previous releases use pos_ for unrestricted OAuth and look up untagged
// authorization codes. Neither directory credential is recognized there.
const chatgptDirectoryTokenPrefix = 'pdt_';
const chatgptDirectoryCodeStorageSuffix = ':chatgpt-directory';

const isChatgptDirectoryResource = (resource?: string) => {
  const backendUrl = process.env.NEXT_PUBLIC_BACKEND_URL;
  return Boolean(
    resource &&
      backendUrl &&
      resource === new URL(CHATGPT_DIRECTORY_MCP_PATH, backendUrl).toString()
  );
};

// The static app HubSpot agents connect with (created under Settings >
// Developers). HubSpot's MCP connector sends no client secret and requires a
// refresh token, see isPublicClient and refreshFields
const hubspotOAuthClientId = () =>
  process.env.HUBSPOT_OAUTH_CLIENT_ID?.trim();

// Postiz access tokens never expire, but HubSpot wants an expires_in: ten
// years (a hundred would not fit in a 32-bit integer)
const hubspotTokenExpiresIn = 10 * 365 * 24 * 60 * 60;

// The HubSpot app itself (HubSpot project > app > Auth tab), not the Postiz
// app above: its redirect URL finishes the install, see completeHubspotInstall
const hubspotAppClientId = () => process.env.HUBSPOT_APP_CLIENT_ID?.trim();
const hubspotAppClientSecret = () =>
  process.env.HUBSPOT_APP_CLIENT_SECRET?.trim();
const hubspotInstallRedirectUri = () =>
  `${process.env.NEXT_PUBLIC_BACKEND_URL}/oauth/hubspot/callback`;

// The link that installs the HubSpot app in a HubSpot account (listed in
// Settings > Integrations), undefined when the install can't be completed here
export const hubspotInstallUrl = () => {
  const clientId = hubspotAppClientId();
  if (!clientId || !hubspotAppClientSecret()) {
    return undefined;
  }

  const url = new URL('https://app.hubspot.com/oauth/authorize');
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('redirect_uri', hubspotInstallRedirectUri());
  url.searchParams.set('scope', 'oauth');
  return url.toString();
};

// Postiz Cloud only, a self-hosted install has nothing to relay to
export const selfHostedRelayEnabled = () =>
  process.env.MCP_SELF_HOSTED_RELAY === 'true';

// Verified-domain match: exact host or a subdomain of it (spoof-safe, the
// leading dot means evilclaude.ai and claude.ai.evil.com are both rejected)
const isVerifiedHost = (host: string, verifiedDomains: string[]) =>
  verifiedDomains.some(
    (domain) => host === domain || host.endsWith('.' + domain)
  );

// Exact https callbacks of MCP directories and integrations that register
// through DCR (Vercel Connect, Zapier, ...), from the MCP_EXTRA_REDIRECT_URIS
// env (comma separated). They are accepted on top of DCR_VERIFIED_DOMAINS,
// which also decides who gets email claims (these never do). Only the exact
// URL: a host can serve callbacks of other people's apps on other paths
const extraRedirectUris = () =>
  (process.env.MCP_EXTRA_REDIRECT_URIS || '')
    .split(',')
    .map((uri) => uri.trim())
    .filter((uri) => uri.startsWith('https://'));

const hostedAssistantRedirectUris = new Set([
  'https://grok.com/connectors-oauth-exchange-code/',
  // Muse chat uses both addresses. The developer portal tests credentials separately.
  // https://www.datadoe.com/hub/docs/datadoe-mcp/muse
  'https://muse.ai/api/hatch/oauth/callback',
  'https://agent.meta.ai/api/hatch/oauth/callback',
  // https://platform.muse.ai/oauth/client-metadata.json
  'https://platform.muse.ai/oauth/credential-test/callback',
  // https://cursor.com/oauth/mcp-client.json
  'https://www.cursor.com/bot/mcp/oauth/callback',
  'https://www.cursor.com/agents/mcp/oauth/callback',
  // VS Code registers both next to its loopback callbacks, in one request
  // https://github.com/microsoft/vscode/blob/main/src/vs/base/common/oauth.ts
  'https://vscode.dev/redirect',
  'https://insiders.vscode.dev/redirect',
]);

const isExtraRedirectUri = (uri: string, parsed: URL) =>
  parsed.protocol === 'https:' &&
  (extraRedirectUris().includes(uri) ||
    (process.env.FRONTEND_URL?.replace(/\/+$/, '') === 'https://app.postdelegate.com' &&
      hostedAssistantRedirectUris.has(uri)));

type EmailClaimsApp = Pick<OAuthApp, 'clientId' | 'dynamic' | 'redirectUris'>;

// Schemes a browser would execute instead of navigating away from the
// consent screen, so they can never be a redirect_uri
const browserSchemes = [
  'javascript:',
  'data:',
  'blob:',
  'file:',
  'vbscript:',
  'about:',
];

// Private-use schemes (RFC 8252 §7.1) a dynamically registered client may
// redirect to: the native apps that are known to use one, or a reverse-DNS
// scheme of an app the client owns (com.example.app:/callback). Any other
// scheme could hand the authorization code to an arbitrary application.
const knownPrivateSchemes = [
  'cursor',
  'vscode',
  'vscode-insiders',
  'windsurf',
  'claude',
];
const isAllowedPrivateScheme = (protocol: string) => {
  const scheme = protocol.replace(/:$/, '').toLowerCase();
  return (
    knownPrivateSchemes.includes(scheme) ||
    /^[a-z][a-z0-9+-]*(\.[a-z0-9+-]+)+$/.test(scheme)
  );
};

// Field names folded into the HMAC of every OAuth secret, so a hash cannot be
// lifted from one column into another. The refresh token has no label of its
// own: a connection's refresh token *is* its access token (see refreshFields),
// stored in the same column.
// The API key of a self-hosted instance a cloud connection relays to: it is
// replayed to that instance, so it has to be readable.
export const MCP_RELAY_KEY_LABEL = 'mcp-relay-key';

export const OAUTH_SECRET_LABELS = {
  accessToken: 'oauth-access-token',
  code: 'oauth-code',
  clientSecret: 'oauth-client-secret',
} as const;

@Injectable()
export class OAuthService {
  constructor(private _oauthRepository: OAuthRepository) {}

  // How a secret is stored: an HMAC, which is never reversible. Without
  // TOKEN_ENCRYPTION_KEY it keeps writing the legacy form, so a self-hosted
  // instance with no key configured still works.
  private storedSecret(value: string, label: string) {
    return SecretCrypto.isEnabled()
      ? SecretCrypto.hash(value, label)
      : AuthService.fixedEncryption(value);
  }

  // Keyed installations accept only hashes under the current/retired keys.
  // Legacy encryption remains only for no-key self-hosted installations,
  // matching storedSecret; keyed installations must finish their backfill
  // before this release. Empty secrets never reach the database.
  private lookupSecrets(value: string | undefined | null, label: string) {
    if (!value || !value.trim()) {
      return [];
    }
    return SecretCrypto.isEnabled()
      ? SecretCrypto.hashCandidates(value, label)
      : [AuthService.fixedEncryption(value)];
  }

  private secretMatches(
    presented: string | undefined | null,
    stored: string | undefined | null,
    label: string
  ) {
    return this.lookupSecrets(presented, label).some((candidate) =>
      SecretCrypto.hashEquals(candidate, stored)
    );
  }

  async getApp(orgId: string) {
    const app = await this._oauthRepository.getAppByOrgId(orgId);
    if (!app) return false;
    const { clientSecret, ...rest } = app;
    return rest;
  }

  async createApp(orgId: string, dto: CreateOAuthAppDto) {
    const clientId = 'pca_' + makeSecureId(32);
    const clientSecret = 'pcs_' + makeSecureId(48);
    const encryptedSecret = this.storedSecret(
      clientSecret,
      OAUTH_SECRET_LABELS.clientSecret
    );

    const app = await this._oauthRepository.createApp(orgId, {
      name: dto.name,
      description: dto.description,
      pictureId: dto.pictureId,
      redirectUrl: dto.redirectUrl,
      clientId,
      clientSecret: encryptedSecret,
    });
    // the check and the create are one transaction, so two concurrent
    // requests can't both create an app
    if (!app) {
      throw new HttpException(
        'You can only have one OAuth application per organization',
        HttpStatus.BAD_REQUEST
      );
    }

    return { ...app, clientSecret };
  }

  async updateApp(orgId: string, dto: UpdateOAuthAppDto) {
    return this._oauthRepository.updateApp(orgId, {
      ...(dto.name && { name: dto.name }),
      ...(dto.description !== undefined && { description: dto.description }),
      ...(dto.pictureId !== undefined && { pictureId: dto.pictureId }),
      ...(dto.redirectUrl && { redirectUrl: dto.redirectUrl }),
    });
  }

  // revokes every authorization and deletes the app in one transaction
  async deleteApp(orgId: string) {
    const deleted = await this._oauthRepository.deleteApp(orgId);
    if (!deleted) {
      throw new HttpException('No OAuth app found', HttpStatus.NOT_FOUND);
    }
    return { success: true };
  }

  async rotateSecret(orgId: string) {
    const app = await this._oauthRepository.getAppByOrgId(orgId);
    if (!app) {
      throw new HttpException('No OAuth app found', HttpStatus.NOT_FOUND);
    }

    const newSecret = 'pcs_' + makeSecureId(48);
    const encrypted = this.storedSecret(
      newSecret,
      OAUTH_SECRET_LABELS.clientSecret
    );
    await this._oauthRepository.updateClientSecret(orgId, encrypted);
    return { clientSecret: newSecret };
  }

  // Domains allowed to receive DCR redirect_uris, from the
  // DCR_VERIFIED_DOMAINS env (comma separated). An empty list
  // means open registration (self-hosted default)
  private verifiedDomainList() {
    return (process.env.DCR_VERIFIED_DOMAINS || '')
      .split(',')
      .map((domain) => domain.trim().toLowerCase())
      .filter(Boolean);
  }

  async registerDynamicClient(dto: RegisterClientDto) {
    const redirectUris = dto.redirect_uris.map((uri) => uri.trim());
    const verifiedDomains = this.verifiedDomainList();
    for (const uri of redirectUris) {
      let parsed: URL;
      try {
        parsed = new URL(uri);
      } catch {
        throw new HttpException(
          { error: 'invalid_redirect_uri', error_description: `Invalid redirect_uri: ${uri}` },
          HttpStatus.BAD_REQUEST
        );
      }

      // The consent screen navigates to the redirect_uri, so schemes the
      // browser would execute in our origin can never be a callback
      if (browserSchemes.includes(parsed.protocol)) {
        throw new HttpException(
          { error: 'invalid_redirect_uri', error_description: `redirect_uri scheme "${parsed.protocol}" is not allowed` },
          HttpStatus.BAD_REQUEST
        );
      }

      const isLoopback =
        parsed.protocol === 'http:' &&
        ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname);
      // Private-use schemes (RFC 8252 §7.1), e.g.
      // cursor://anysphere.cursor-mcp/oauth/callback
      const isPrivateScheme = !['http:', 'https:'].includes(parsed.protocol);
      if (parsed.protocol === 'http:' && !isLoopback) {
        throw new HttpException(
          { error: 'invalid_redirect_uri', error_description: 'redirect_uris must use https or a private-use scheme (http is allowed for loopback only)' },
          HttpStatus.BAD_REQUEST
        );
      }

      if (isPrivateScheme && !isAllowedPrivateScheme(parsed.protocol)) {
        throw new HttpException(
          { error: 'invalid_redirect_uri', error_description: `redirect_uri scheme "${parsed.protocol}" is not allowed: use https, a loopback http address, a known app scheme or a reverse-DNS scheme such as com.example.app:/callback` },
          HttpStatus.BAD_REQUEST
        );
      }

      // Loopback and private-use callbacks never leave the user's machine
      // (native clients like Cursor, Grok and Claude Code), so only web
      // callbacks are held to the verified domain list
      if (isLoopback || isPrivateScheme || !verifiedDomains.length) {
        continue;
      }

      const host = parsed.hostname.toLowerCase();
      if (
        !isVerifiedHost(host, verifiedDomains) &&
        !isExtraRedirectUri(uri, parsed)
      ) {
        throw new HttpException(
          {
            error: 'invalid_redirect_uri',
            error_description: `redirect_uri host "${host}" is not a verified domain`,
          },
          HttpStatus.BAD_REQUEST
        );
      }
    }

    if (dto.grant_types?.length && !dto.grant_types.includes('authorization_code')) {
      throw new HttpException(
        { error: 'invalid_client_metadata', error_description: 'Only the authorization_code grant type is supported' },
        HttpStatus.BAD_REQUEST
      );
    }

    // Registration happens before consent, so abandoned flows leave orphan
    // clients behind; opportunistically prune the ones nobody ever authorized
    this._oauthRepository
      .deleteStaleDynamicApps(new Date(Date.now() - 30 * 24 * 60 * 60 * 1000))
      .catch(() => {});

    const isPublicClient = dto.token_endpoint_auth_method === 'none';
    // The token endpoint accepts the secret from either place; the stored
    // method only mirrors back what the client asked for
    const tokenEndpointAuthMethod = isPublicClient
      ? 'none'
      : dto.token_endpoint_auth_method === 'client_secret_basic'
      ? 'client_secret_basic'
      : 'client_secret_post';
    const clientId = 'pcd_' + makeSecureId(32);
    const clientSecret = isPublicClient ? undefined : 'pcs_' + makeSecureId(48);

    const app = await this._oauthRepository.createDynamicApp({
      name: dto.client_name?.trim().slice(0, 100) || 'MCP Client',
      redirectUrl: redirectUris[0],
      redirectUris: JSON.stringify(redirectUris),
      clientId,
      clientSecret:
        clientSecret &&
        this.storedSecret(clientSecret, OAUTH_SECRET_LABELS.clientSecret),
      tokenEndpointAuthMethod,
    });

    return {
      client_id: clientId,
      ...(clientSecret ? { client_secret: clientSecret, client_secret_expires_at: 0 } : {}),
      client_id_issued_at: Math.floor(app.createdAt.getTime() / 1000),
      client_name: app.name,
      redirect_uris: redirectUris,
      token_endpoint_auth_method: tokenEndpointAuthMethod,
      // refresh tokens too, see refreshFields
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      scope: 'mcp:read mcp:write',
    };
  }

  // Email claims (openid/email scope + userinfo) go to the static ChatGPT app
  // and to dynamically registered clients whose web callbacks all live on a
  // verified domain (DCR_VERIFIED_DOMAINS). Everything else, including every
  // dynamic client on a self-hosted install with no verified domains, only
  // gets the mcp scopes
  private allowsEmailClaims(app: EmailClaimsApp) {
    if (!enableOidcEmailClaims()) {
      return false;
    }
    if (app.clientId === openAiOAuthClientId()) {
      return true;
    }
    if (!app.dynamic) {
      return false;
    }

    const verifiedDomains = this.verifiedDomainList();
    if (!verifiedDomains.length) {
      return false;
    }

    const webHosts: string[] = [];
    for (const uri of JSON.parse(app.redirectUris || '[]') as string[]) {
      try {
        const parsed = new URL(uri);
        if (parsed.protocol === 'https:') {
          webHosts.push(parsed.hostname.toLowerCase());
        }
      } catch {
        return false;
      }
    }

    return (
      webHosts.length > 0 &&
      webHosts.every((host) => isVerifiedHost(host, verifiedDomains))
    );
  }

  private grantedScope(app: EmailClaimsApp) {
    return [
      ...(this.allowsEmailClaims(app) ? ['openid', 'email'] : []),
      'mcp:read',
      'mcp:write',
    ].join(' ');
  }

  // Only MCP connections can be relayed to an instance: dynamically registered
  // clients (registration is only advertised to MCP clients), the ChatGPT app,
  // or a client asking for one of the /mcp-oauth resources (RFC 8707). Apps
  // that use Postiz OAuth for the public API never get the option, a relayed
  // token doesn't work there
  allowsSelfHosted(
    app: Pick<OAuthApp, 'clientId' | 'dynamic'>,
    resource?: string
  ) {
    if (!selfHostedRelayEnabled() || isChatgptDirectoryResource(resource)) {
      return false;
    }
    if (app.dynamic || app.clientId === openAiOAuthClientId()) {
      return true;
    }
    try {
      return !!resource && new URL(resource).pathname.startsWith('/mcp-oauth');
    } catch {
      return false;
    }
  }

  // The ChatGPT app reads the email from userinfo; a self-hosted connection
  // has no cloud user to take it from, so the consent screen asks for one
  selfHostedRequiresEmail(app: Pick<OAuthApp, 'clientId'>) {
    return enableOidcEmailClaims() && app.clientId === openAiOAuthClientId();
  }

  // On top of validateAuthorizationRequest, for a self-hosted connection
  validateSelfHostedRequest(
    app: Pick<OAuthApp, 'clientId' | 'dynamic'>,
    options: { resource?: string; email?: string }
  ) {
    if (!this.allowsSelfHosted(app, options.resource)) {
      throw new HttpException(
        'This application can not connect to a self-hosted instance',
        HttpStatus.BAD_REQUEST
      );
    }

    if (!options.email && this.selfHostedRequiresEmail(app)) {
      throw new HttpException(
        'Enter your email address',
        HttpStatus.BAD_REQUEST
      );
    }
  }

  async validateAuthorizationRequest(
    clientId: string,
    options?: {
      redirectUri?: string;
      codeChallenge?: string;
      codeChallengeMethod?: string;
    }
  ) {
    const app = await this._oauthRepository.getAppByClientId(clientId);
    if (!app) {
      throw new HttpException('Invalid client_id', HttpStatus.BAD_REQUEST);
    }

    // Dynamically registered clients must use their registered redirect_uris
    // and PKCE; statically registered apps keep the existing lenient flow,
    // except a public one (HubSpot), which has no secret and needs PKCE too
    if (app.dynamic) {
      const registered: string[] = JSON.parse(app.redirectUris || '[]');
      if (!options?.redirectUri || !registered.includes(options.redirectUri)) {
        throw new HttpException('Invalid redirect_uri', HttpStatus.BAD_REQUEST);
      }
    }

    const isPublicClient = this.isPublicClient(app);
    if (app.dynamic || isPublicClient) {
      if (isPublicClient && !options?.codeChallenge) {
        throw new HttpException(
          'code_challenge is required for this client',
          HttpStatus.BAD_REQUEST
        );
      }
      if (
        options?.codeChallenge &&
        options?.codeChallengeMethod &&
        options.codeChallengeMethod !== 'S256'
      ) {
        throw new HttpException(
          'Only the S256 code_challenge_method is supported',
          HttpStatus.BAD_REQUEST
        );
      }
    }

    return app;
  }

  // Clients that authenticate with PKCE instead of a client secret: dynamic
  // registrations with token_endpoint_auth_method=none, and HubSpot, whose
  // MCP connector only takes a client id
  private isPublicClient(
    app: Pick<OAuthApp, 'clientId' | 'dynamic' | 'tokenEndpointAuthMethod'>
  ) {
    return (
      (app.dynamic && app.tokenEndpointAuthMethod === 'none') ||
      app.clientId === hubspotOAuthClientId()
    );
  }

  // What an authorization code is bound to: a dynamic client's PKCE challenge
  // and redirect_uri, a public static app's PKCE challenge only (static apps
  // always redirect to their stored redirectUrl). Other static apps keep the
  // lenient flow and bind nothing
  pkceBinding(
    app: Pick<OAuthApp, 'clientId' | 'dynamic' | 'tokenEndpointAuthMethod'>,
    request: {
      codeChallenge?: string;
      codeChallengeMethod?: string;
      redirectUri?: string;
    }
  ) {
    if (app.dynamic) {
      return request;
    }
    if (this.isPublicClient(app)) {
      return {
        codeChallenge: request.codeChallenge,
        codeChallengeMethod: request.codeChallengeMethod,
      };
    }
    return undefined;
  }

  async createAuthorizationCode(
    oauthAppId: string,
    userId: string,
    organizationId: string,
    pkce?: {
      codeChallenge?: string;
      codeChallengeMethod?: string;
      redirectUri?: string;
    },
    resource?: string
  ) {
    const directoryGrant = isChatgptDirectoryResource(resource);
    const codePrefix = directoryGrant ? chatgptDirectoryCodePrefix : '';
    const code = codePrefix + makeSecureId(32);
    const storedCode = this.storedSecret(code, OAUTH_SECRET_LABELS.code);
    const codeExpiresAt = new Date(Date.now() + 10 * 60 * 1000);

    await this._oauthRepository.createAuthorization({
      oauthAppId,
      userId,
      organizationId,
      authorizationCode: directoryGrant
        ? storedCode + chatgptDirectoryCodeStorageSuffix
        : storedCode,
      codeExpiresAt,
      codeChallenge: pkce?.codeChallenge,
      codeChallengeMethod: pkce?.codeChallengeMethod,
      redirectUri: pkce?.redirectUri,
    });

    return code;
  }

  async createSelfHostedAuthorizationCode(
    oauthAppId: string,
    instance: SelfHostedInstance & { email?: string },
    pkce?: {
      codeChallenge?: string;
      codeChallengeMethod?: string;
      redirectUri?: string;
    }
  ) {
    this._oauthRepository
      .deleteAbandonedSelfHostedAuthorizations(
        new Date(Date.now() - 24 * 60 * 60 * 1000)
      )
      .catch(() => {});

    // The prefix sends the code to the self-hosted table at the token
    // endpoint (regular codes use the same alphabet, without an underscore)
    const code = 'psc_' + makeSecureId(32);

    await this._oauthRepository.createSelfHostedAuthorization({
      oauthAppId,
      mcpUrl: instance.mcpUrl,
      apiKey: writeSecret(instance.apiKey, MCP_RELAY_KEY_LABEL),
      email: instance.email,
      authorizationCode: this.storedSecret(code, OAUTH_SECRET_LABELS.code),
      codeExpiresAt: new Date(Date.now() + 10 * 60 * 1000),
      codeChallenge: pkce?.codeChallenge,
      codeChallengeMethod: pkce?.codeChallengeMethod,
      redirectUri: pkce?.redirectUri,
    });

    return code;
  }

  async exchangeCodeForToken(
    code: string,
    clientId: string,
    clientSecret?: string,
    codeVerifier?: string,
    redirectUri?: string,
    resource?: string
  ) {
    const app = await this._oauthRepository.getAppByClientId(clientId);
    if (!app) {
      throw new HttpException(
        { error: 'invalid_client' },
        HttpStatus.UNAUTHORIZED
      );
    }

    this.assertClientSecret(app, clientSecret);

    if (code.startsWith('psc_')) {
      this.assertSelfHostedResource(resource);
      return this.exchangeSelfHostedCodeForToken(
        app,
        code,
        codeVerifier,
        redirectUri
      );
    }

    const directoryGrant = code.startsWith(chatgptDirectoryCodePrefix);
    const codeLookup = this.lookupSecrets(code, OAUTH_SECRET_LABELS.code);
    const auth = await this._oauthRepository.findByCode(
      directoryGrant
        ? codeLookup.map(
            (storedCode) => storedCode + chatgptDirectoryCodeStorageSuffix
          )
        : codeLookup
    );
    if (!auth || auth.oauthAppId !== app.id) {
      throw new HttpException(
        { error: 'invalid_grant' },
        HttpStatus.BAD_REQUEST
      );
    }

    this.verifyCodeGrant(auth, codeVerifier, redirectUri);

    this.assertGrantResource(directoryGrant, resource);
    const tokenPrefix = directoryGrant ? chatgptDirectoryTokenPrefix : 'pos_';
    const token = tokenPrefix + makeSecureId(40);
    const encryptedToken = this.storedSecret(
      token,
      OAUTH_SECRET_LABELS.accessToken
    );
    // spent only if it is still this code: a concurrent exchange of the same
    // code, or a newer consent, makes this one fail
    const exchanged = await this._oauthRepository.exchangeCodeForToken(
      auth.id,
      auth.authorizationCode!,
      encryptedToken
    );
    if (!exchanged) {
      throw new HttpException(
        { error: 'invalid_grant' },
        HttpStatus.BAD_REQUEST
      );
    }
    const {
      organizationId,
      organization: { paymentId },
    } = exchanged;

    return {
      id: organizationId,
      cus: paymentId,
      access_token: token,
      token_type: 'bearer',
      scope: this.grantedScope(app),
      ...this.refreshFields(app, token),
    };
  }

  // An omitted resource keeps the grant's original audience. A directory
  // grant stays bound to the directory. An unbound grant is not upgraded: it
  // keeps its pos_ token, which getOrgByOAuthToken also accepts there.
  private assertGrantResource(directoryGrant: boolean, resource?: string) {
    if (
      directoryGrant &&
      resource != null &&
      !isChatgptDirectoryResource(resource)
    ) {
      throw new HttpException({ error: 'invalid_target' }, HttpStatus.BAD_REQUEST);
    }
  }

  // a self-hosted psh_ token cannot authenticate at the directory
  private assertSelfHostedResource(resource?: string) {
    if (isChatgptDirectoryResource(resource)) {
      throw new HttpException({ error: 'invalid_target' }, HttpStatus.BAD_REQUEST);
    }
  }

  // A confidential client authenticates with its secret, a public one
  // (PKCE-only DCR clients, HubSpot) has none
  private assertClientSecret(app: OAuthApp, clientSecret?: string) {
    if (this.isPublicClient(app)) {
      return;
    }
    if (
      !clientSecret ||
      !app.clientSecret ||
      !this.secretMatches(
        clientSecret,
        app.clientSecret,
        OAUTH_SECRET_LABELS.clientSecret
      )
    ) {
      throw new HttpException(
        { error: 'invalid_client' },
        HttpStatus.UNAUTHORIZED
      );
    }
  }

  // whether a client_id belongs to an app, for the rate limit of /oauth/token
  // and /oauth/revoke (ThrottlerOAuthClientGuard)
  async isRegisteredClient(clientId: string) {
    return !!(await this._oauthRepository.getAppByClientId(clientId));
  }

  // RFC 7009 token revocation: a client ends its own connection (the access
  // token, which is also its refresh token). Unknown, already revoked or
  // another client's tokens are answered the same way, so the response never
  // tells whether a token exists
  async revokeToken(clientId?: string, token?: string, clientSecret?: string) {
    const app = clientId
      ? await this._oauthRepository.getAppByClientId(clientId)
      : null;
    if (!app) {
      throw new HttpException(
        { error: 'invalid_client' },
        HttpStatus.UNAUTHORIZED
      );
    }
    this.assertClientSecret(app, clientSecret);

    if (!token) {
      throw new HttpException(
        { error: 'invalid_request', error_description: 'token is required' },
        HttpStatus.BAD_REQUEST
      );
    }

    const lookup = this.lookupSecrets(token, OAUTH_SECRET_LABELS.accessToken);
    if (!lookup.length) {
      return {};
    }
    if (token.startsWith('psh_')) {
      await this._oauthRepository.revokeSelfHostedByAccessTokenForApp(
        lookup,
        app.id
      );
    } else {
      await this._oauthRepository.revokeByAccessTokenForApp(lookup, app.id);
    }
    return {};
  }

  // Expiry, PKCE and redirect_uri checks of an authorization code, shared by
  // cloud and self-hosted authorizations
  private verifyCodeGrant(
    auth: {
      codeExpiresAt: Date | null;
      codeChallenge: string | null;
      redirectUri: string | null;
    },
    codeVerifier?: string,
    redirectUri?: string
  ) {
    if (!auth.codeExpiresAt || new Date() > auth.codeExpiresAt) {
      throw new HttpException(
        { error: 'invalid_grant', error_description: 'Code has expired' },
        HttpStatus.BAD_REQUEST
      );
    }

    if (auth.codeChallenge) {
      if (!codeVerifier) {
        throw new HttpException(
          { error: 'invalid_grant', error_description: 'code_verifier is required' },
          HttpStatus.BAD_REQUEST
        );
      }
      const hashed = createHash('sha256').update(codeVerifier).digest('base64url');
      if (hashed !== auth.codeChallenge) {
        throw new HttpException(
          { error: 'invalid_grant', error_description: 'Invalid code_verifier' },
          HttpStatus.BAD_REQUEST
        );
      }
    }

    if (auth.redirectUri && redirectUri !== auth.redirectUri) {
      throw new HttpException(
        { error: 'invalid_grant', error_description: 'redirect_uri does not match the authorization request' },
        HttpStatus.BAD_REQUEST
      );
    }
  }

  // A self-hosted connection has no organization (or payment) to return,
  // only the token
  private async exchangeSelfHostedCodeForToken(
    app: OAuthApp,
    code: string,
    codeVerifier?: string,
    redirectUri?: string
  ) {
    const auth = await this._oauthRepository.findSelfHostedByCode(
      this.lookupSecrets(code, OAUTH_SECRET_LABELS.code)
    );
    if (!auth || auth.oauthAppId !== app.id) {
      throw new HttpException(
        { error: 'invalid_grant' },
        HttpStatus.BAD_REQUEST
      );
    }

    this.verifyCodeGrant(auth, codeVerifier, redirectUri);

    const token = 'psh_' + makeSecureId(40);
    if (
      !(await this._oauthRepository.exchangeSelfHostedCodeForToken(
        auth.id,
        auth.authorizationCode!,
        this.storedSecret(token, OAUTH_SECRET_LABELS.accessToken)
      ))
    ) {
      throw new HttpException(
        { error: 'invalid_grant' },
        HttpStatus.BAD_REQUEST
      );
    }

    return {
      access_token: token,
      token_type: 'bearer',
      scope: this.grantedScope(app),
      ...this.refreshFields(app, token),
    };
  }

  // HubSpot refuses a token response without a refresh token, and MCP
  // clients that registered themselves (DCR: Claude, Cursor, Grok, ...)
  // reconnect silently with one instead of sending the person through
  // consent again. Access tokens never expire, so the refresh token is the
  // access token itself: refreshing hands it back unchanged, and it stops
  // working exactly when the access token does (revoked in Settings, revoked
  // through /oauth/revoke, or replaced by a new consent). Static apps of the
  // public API keep the plain response
  private issuesRefreshTokens(app: Pick<OAuthApp, 'clientId' | 'dynamic'>) {
    return app.dynamic || app.clientId === hubspotOAuthClientId();
  }

  private refreshFields(
    app: Pick<OAuthApp, 'clientId' | 'dynamic'>,
    token: string
  ) {
    if (!this.issuesRefreshTokens(app)) {
      return {};
    }

    return {
      refresh_token: token,
      expires_in: hubspotTokenExpiresIn,
    };
  }

  // The refresh_token grant, HubSpot and dynamically registered clients (see
  // refreshFields): the refresh token is looked up like an access token and
  // handed back while it is valid. A confidential client proves itself with
  // its secret, as on the code exchange
  async refreshAccessToken(
    clientId?: string,
    refreshToken?: string,
    clientSecret?: string,
    resource?: string
  ) {
    const app = clientId
      ? await this._oauthRepository.getAppByClientId(clientId)
      : null;
    if (!clientId || (clientId === hubspotOAuthClientId() && !app)) {
      throw new HttpException(
        clientId
          ? { error: 'invalid_client' }
          : { error: 'unsupported_grant_type' },
        clientId ? HttpStatus.UNAUTHORIZED : HttpStatus.BAD_REQUEST
      );
    }
    if (!app || !this.issuesRefreshTokens(app)) {
      throw new HttpException(
        { error: 'unsupported_grant_type' },
        HttpStatus.BAD_REQUEST
      );
    }

    this.assertClientSecret(app, clientSecret);

    if (!refreshToken) {
      throw new HttpException(
        { error: 'invalid_request', error_description: 'refresh_token is required' },
        HttpStatus.BAD_REQUEST
      );
    }

    // a self-hosted connection only works while the relay is on
    const tokenLookup = this.lookupSecrets(
      refreshToken,
      OAUTH_SECRET_LABELS.accessToken
    );
    const authorization = refreshToken.startsWith('psh_')
      ? selfHostedRelayEnabled()
        ? await this._oauthRepository.findSelfHostedByAccessToken(tokenLookup)
        : null
      : await this._oauthRepository.findByAccessToken(tokenLookup);
    if (!authorization || authorization.oauthAppId !== app.id) {
      throw new HttpException(
        { error: 'invalid_grant' },
        HttpStatus.BAD_REQUEST
      );
    }

    if (refreshToken.startsWith('psh_')) {
      this.assertSelfHostedResource(resource);
    }
    this.assertGrantResource(
      refreshToken.startsWith(chatgptDirectoryTokenPrefix),
      resource
    );
    return {
      access_token: refreshToken,
      token_type: 'bearer',
      scope: this.grantedScope(app),
      ...this.refreshFields(app, refreshToken),
    };
  }

  // HubSpot only counts an install of the HubSpot app once its code is
  // exchanged. Postiz makes no HubSpot API calls, so the tokens are not kept
  async completeHubspotInstall(code: string) {
    const clientId = hubspotAppClientId();
    const clientSecret = hubspotAppClientSecret();
    if (!clientId || !clientSecret) {
      throw new HttpException('Not found', HttpStatus.NOT_FOUND);
    }

    let response: Response;
    try {
      response = await fetch('https://api.hubapi.com/oauth/v3/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: hubspotInstallRedirectUri(),
          code,
        }),
        signal: AbortSignal.timeout(30000),
      });
    } catch (err) {
      // timeout or network failure, fetch rejects instead of answering
      throw new HttpException(
        'Could not reach HubSpot to finish installing PostDelegate, please try again',
        HttpStatus.BAD_GATEWAY,
        { cause: err }
      );
    }

    if (!response.ok) {
      const value = await response.json().catch(() => null);
      throw new HttpException(
        `Could not finish installing PostDelegate in HubSpot${
          value?.message ? `: ${value.message}` : ''
        }`,
        HttpStatus.BAD_REQUEST
      );
    }

    await response.body?.cancel();
  }

  // null when the relay is off or the token is unknown or revoked
  async getSelfHostedByAccessToken(token: string) {
    if (!selfHostedRelayEnabled()) {
      return null;
    }

    const authorization =
      await this._oauthRepository.findSelfHostedByAccessToken(
        this.lookupSecrets(token, OAUTH_SECRET_LABELS.accessToken)
      );
    if (!authorization) {
      return null;
    }

    return {
      id: authorization.id,
      mcpUrl: authorization.mcpUrl,
      // the column is non-nullable and always written, so this cannot be
      // empty in practice; the fallback keeps the declared SelfHostedInstance
      // contract (apiKey: string) honest rather than leaning on
      // strictNullChecks being off
      apiKey: readLegacySecret(authorization.apiKey, MCP_RELAY_KEY_LABEL) ?? '',
    };
  }

  deleteSelfHostedAuthorization(id: string) {
    return this._oauthRepository.deleteSelfHostedAuthorization(id);
  }

  // ChatGPT sends no resource parameter when it authorizes, so its grants
  // for the directory are unbound pos_ grants. The directory accepts them:
  // it serves a subset of the tools such a token reaches everywhere else.
  // Directory tokens (pdt_) are accepted only at the directory.
  async getOrgByOAuthToken(token: string, resource?: string) {
    if (
      token.startsWith(chatgptDirectoryTokenPrefix) &&
      !isChatgptDirectoryResource(resource)
    ) {
      return null;
    }
    const authorization = await this.findAuthorizationByAccessToken(token);
    // Existing grants issue both MCP scopes (see token exchange); derive the
    // same grant here instead of accepting scopes from request headers.
    return authorization ? { ...authorization, scope: this.grantedScope(authorization.oauthApp) } : null;
  }

  private async findAuthorizationByAccessToken(token: string) {
    const lookup = this.lookupSecrets(token, OAUTH_SECRET_LABELS.accessToken);
    return lookup.length ? this._oauthRepository.findByAccessToken(lookup) : null;
  }

  async getUserInfo(authorization?: string) {
    if (!enableOidcEmailClaims()) {
      throw new HttpException(
        {
          error: 'not_found',
          error_description: 'OIDC email claims are not enabled',
        },
        HttpStatus.NOT_FOUND
      );
    }

    const token = extractBearerToken(authorization);
    if (!token) {
      throw new HttpException(
        { error: 'invalid_token', error_description: 'Bearer token required' },
        HttpStatus.UNAUTHORIZED
      );
    }

    if (token.startsWith('psh_')) {
      return this.getSelfHostedUserInfo(token);
    }

    // UserInfo is part of this authorization server and has its own email scope
    // check. Directory grants remain confined at MCP and public API entry points.
    const authorizationRecord = await this.findAuthorizationByAccessToken(token);
    if (!authorizationRecord) {
      throw new HttpException(
        { error: 'invalid_token', error_description: 'Token is invalid or revoked' },
        HttpStatus.UNAUTHORIZED
      );
    }

    if (!this.allowsEmailClaims(authorizationRecord.oauthApp)) {
      throw new HttpException(
        {
          error: 'insufficient_scope',
          error_description:
            'This OAuth client is not authorized to access email claims',
        },
        HttpStatus.FORBIDDEN
      );
    }

    const { user } = authorizationRecord;
    return {
      sub: user.id,
      email: user.email,
      email_verified: user.activated,
    };
  }

  // A self-hosted connection has no cloud user: the subject is the connection
  // and the email is the one typed on the consent screen, which nobody verified
  private async getSelfHostedUserInfo(token: string) {
    const selfHosted = selfHostedRelayEnabled()
      ? await this._oauthRepository.findSelfHostedUserInfo(
          this.lookupSecrets(token, OAUTH_SECRET_LABELS.accessToken)
        )
      : null;
    if (!selfHosted) {
      throw new HttpException(
        { error: 'invalid_token', error_description: 'Token is invalid or revoked' },
        HttpStatus.UNAUTHORIZED
      );
    }

    if (!this.allowsEmailClaims(selfHosted.oauthApp)) {
      throw new HttpException(
        {
          error: 'insufficient_scope',
          error_description:
            'This OAuth client is not authorized to access email claims',
        },
        HttpStatus.FORBIDDEN
      );
    }

    return {
      sub: selfHosted.id,
      ...(selfHosted.email
        ? { email: selfHosted.email, email_verified: false }
        : {}),
    };
  }

  async getApprovedApps(userId: string, organizationId?: string) {
    return this._oauthRepository.getApprovedApps(userId, organizationId);
  }

  async revokeApp(userId: string, authId: string) {
    await this._oauthRepository.revokeAuthorization(userId, authId);
    return { success: true };
  }
}
