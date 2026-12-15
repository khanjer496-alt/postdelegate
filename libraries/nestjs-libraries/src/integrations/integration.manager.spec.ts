// ships ESM only, which jest does not transform; not under test
jest.mock('@gitroom/nestjs-libraries/integrations/social/nostr.provider', () => ({
  NostrProvider: class {
    identifier = 'nostr';
    name = 'Nostr';
  },
}));

import { IntegrationManager } from '@gitroom/nestjs-libraries/integrations/integration.manager';

describe('IntegrationManager hidden providers', () => {
  const env = { ...process.env };
  const manager = new IntegrationManager();
  const listed = async (orgId?: string) =>
    (await manager.getAllIntegrations(orgId)).social.map((p) => p.identifier);

  beforeEach(() => {
    process.env.HIDDEN_PROVIDERS = 'x, pinterest';
    process.env.PREVIEW_PROVIDER_ORGS = 'org-qa, org-demo';
  });

  afterEach(() => {
    process.env = { ...env };
  });

  it('hides a hidden provider from every workspace that is not allowlisted', () => {
    expect(manager.isHiddenFor('x', 'org-1')).toBe(true);
    expect(manager.isHiddenFor('pinterest', undefined)).toBe(true);
    expect(manager.isHiddenFor('bluesky', 'org-1')).toBe(false);
  });

  it('hides TikTok Business everywhere while its client id is not configured', async () => {
    process.env.HIDDEN_PROVIDERS = 'tiktok-business';
    process.env.PREVIEW_PROVIDER_ORGS = 'org-qa';
    delete process.env.TIKTOK_BUSINESS_CLIENT_ID;
    expect(manager.isHiddenFor('tiktok-business', 'org-qa')).toBe(true);
    expect(manager.isHiddenFor('tiktok', 'org-qa')).toBe(false);
    const tiktokTiles = (await manager.getAllIntegrations('org-qa')).social.filter(
      (p) => p.name === 'TikTok'
    );
    expect(tiktokTiles.map((p) => p.identifier)).toEqual(['tiktok']);

    process.env.TIKTOK_BUSINESS_CLIENT_ID = '   ';
    expect(manager.isHiddenFor('tiktok-business', 'org-qa')).toBe(true);

    process.env.TIKTOK_BUSINESS_CLIENT_ID = 'configured';
    expect(manager.isHiddenFor('tiktok-business', 'org-qa')).toBe(false);
    expect(manager.isHiddenFor('tiktok-business', 'org-1')).toBe(true);
  });

  it('hides WhatsApp until its flag is on and its Embedded Signup configuration is set', async () => {
    process.env.PREVIEW_PROVIDER_ORGS = 'org-qa';
    process.env.HIDDEN_PROVIDERS = '';
    delete process.env.PD_FF_WHATSAPP;
    process.env.PD_FF_MESSAGES = 'on';
    process.env.WHATSAPP_APP_ID = 'test-app';
    process.env.WHATSAPP_APP_SECRET = 'test-secret';
    process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN = 'test-verify-token';
    process.env.WHATSAPP_CONFIG_ID = 'config-1';
    expect(manager.isHiddenFor('whatsapp', 'org-qa')).toBe(true);
    expect(await listed('org-qa')).not.toContain('whatsapp');

    process.env.PD_FF_WHATSAPP = 'on';
    delete process.env.WHATSAPP_CONFIG_ID;
    expect(manager.isHiddenFor('whatsapp', 'org-qa')).toBe(true);

    process.env.WHATSAPP_CONFIG_ID = 'config-1';
    expect(manager.isHiddenFor('whatsapp', 'org-qa')).toBe(false);
    const catalog = await manager.getAllIntegrations('org-qa');
    expect(catalog.social.find((p) => p.identifier === 'whatsapp')?.messagingOnly).toBe(true);
    process.env.PD_FF_MESSAGES = 'off';
    expect(await listed('org-qa')).not.toContain('whatsapp');
    process.env.PD_FF_MESSAGES = 'on';
    process.env.HIDDEN_PROVIDERS = 'whatsapp';
    expect(manager.isHiddenFor('whatsapp', 'org-1')).toBe(true);
    expect(manager.isHiddenFor('whatsapp', 'org-qa')).toBe(false);
  });

  it('shows hidden providers to the allowlisted workspaces', () => {
    expect(manager.isHiddenFor('x', 'org-qa')).toBe(false);
    expect(manager.isHiddenFor('pinterest', 'org-demo')).toBe(false);
  });

  it('reads HIDDEN_PROVIDERS case-insensitively and org ids exactly', () => {
    process.env.HIDDEN_PROVIDERS = ' X , Pinterest ';
    process.env.PREVIEW_PROVIDER_ORGS = ' org-qa ,org-demo';
    expect(manager.isHiddenFor('x', 'org-1')).toBe(true);
    expect(manager.isHiddenFor('pinterest', 'org-1')).toBe(true);
    expect(manager.isHiddenFor('x', 'org-qa')).toBe(false);
    expect(manager.isHiddenFor('x', 'ORG-QA')).toBe(true);
  });

  it('allowlists nobody when PREVIEW_PROVIDER_ORGS is unset or empty', () => {
    delete process.env.PREVIEW_PROVIDER_ORGS;
    expect(manager.isHiddenFor('x', 'org-qa')).toBe(true);

    process.env.PREVIEW_PROVIDER_ORGS = '';
    expect(manager.isHiddenFor('x', '')).toBe(true);
  });

  it('lists hidden providers only for an allowlisted workspace', async () => {
    for (const orgId of [undefined, 'org-1']) {
      const list = await listed(orgId);
      expect(list).not.toContain('x');
      expect(list).not.toContain('pinterest');
      expect(list).toContain('bluesky');
    }

    const preview = await listed('org-qa');
    expect(preview).toContain('x');
    expect(preview).toContain('pinterest');
    expect(preview).toContain('bluesky');
  });
});


describe('saved automation compatibility', () => {
  it('keeps definitions for saved Threads automations while hiding new ones by default', () => {
    const original = process.env.THREADS_OPTIONAL_SCOPES;
    delete process.env.THREADS_OPTIONAL_SCOPES;
    try {
      const manager = new IntegrationManager();
      expect(manager.getAllPlugs().some(p => p.identifier === 'threads')).toBe(false);
      expect(manager.getAllPlugs(true).some(p => p.identifier === 'threads')).toBe(true);
    } finally {
      if (original === undefined) delete process.env.THREADS_OPTIONAL_SCOPES;
      else process.env.THREADS_OPTIONAL_SCOPES = original;
    }
  });
});
