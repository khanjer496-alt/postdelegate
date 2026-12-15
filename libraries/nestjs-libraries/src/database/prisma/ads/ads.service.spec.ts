jest.mock('@gitroom/nestjs-libraries/integrations/integration.manager', () => ({ IntegrationManager: class {} }));
jest.mock('@gitroom/nestjs-libraries/database/prisma/integrations/integration.service', () => ({ IntegrationService: class {} }));

import {
  adLinkVersion,
  adsEnabled,
  adsInUse,
  AdsService,
  boostView,
} from '@gitroom/nestjs-libraries/database/prisma/ads/ads.service';
import {
  AdsAccessError,
  BoostPartialError,
} from '@gitroom/nestjs-libraries/integrations/social/social.integrations.interface';
import { AdsRepository } from './ads.repository';
import { formatMinor, toMinorUnits } from '@gitroom/helpers/utils/ad.budget';

const now = new Date('2026-12-14T10:00:00.000Z').getTime();
beforeEach(() => {
  jest.spyOn(Date, 'now').mockReturnValue(now);
});
afterEach(() => {
  jest.restoreAllMocks();
});

const linked = (integrationId = 'int-1') => ({
  id: 'link-1',
  updatedAt: new Date(now),
  integrationId,
  adsIntegrationId: 'int-1',
  adAccountId: 'act_42',
  name: 'Shop',
  currency: 'USD',
  owner: 'Shop LLC',
  beneficiary: 'Shop LLC',
  payor: 'Shop LLC',
});

const resume = (over = {}) => ({
  active: true,
  confirmed: true,
  adAccountId: 'act_42',
  adsIntegrationId: 'int-1',
  currency: 'USD',
  maxTotal: 7000,
  version: new Date(now).toISOString(),
  ...over,
});

const body = (over: any = {}) => ({
  confirmed: true,
  adAccountId: 'act_42',
  adsIntegrationId: 'int-1',
  releaseId: '1001_555',
  postVersion: new Date(now).toISOString(),
  linkVersion: adLinkVersion(linked(), channel() as any, channel() as any),
  idempotencyKey: '0b6f5a0e-3c1d-4a8e-9a77-1f1d2c3b4a5e',
  postId: 'post-1',
  objective: 'engagement',
  dailyBudget: 1000,
  days: 7,
  totalBudget: 7000,
  currency: 'USD',
  countries: ['US'],
  specialAdCategories: [],
  ...over,
});

const row = (over: any = {}) => ({
  id: 'boost-1',
  updatedAt: new Date(now),
  adSetId: 's1',
  integrationId: 'int-1',
  adsIntegrationId: 'int-1',
  postId: 'post-1',
  releaseId: '1001_555',
  adAccountId: 'act_42',
  currency: 'USD',
  objective: 'engagement',
  specialAdCategories: [],
  countries: ['US'],
  dailyBudget: 1000,
  days: 7,
  maxTotal: 7000,
  startTime: new Date(now),
  endTime: new Date(now + 7 * 86400000),
  campaignId: null,
  adId: null,
  status: 'creating',
  error: null,
  stopRequestedAt: null,
  pausedAt: null,
  createdAt: new Date(now),
  ...over,
});

const channel = (over: any = {}) => ({
  id: 'int-1',
  name: 'My Page',
  picture: null,
  organizationId: 'org-1',
  internalId: '1001',
  token: 'page',
  refreshToken: 'user',
  type: 'social',
  providerIdentifier: 'facebook',
  deletedAt: null,
  disabled: false,
  inBetweenSteps: false,
  refreshNeeded: false,
  ...over,
});

// a Facebook Page channel (int-1, an ads connection) and an Instagram
// channel (ig-1) of the same organization
const setup = ({ adsAvailable = true, account = {} as any, instagram = true } = {}) => {
  const facebook = {
    adsAvailable,
    adsNetwork: 'facebook',
    boostsNetworks: {
      facebook: ['engagement', 'traffic', 'awareness'],
      ...(instagram ? { instagram: ['engagement', 'awareness'] } : {}),
    },
    adAccounts: jest.fn().mockResolvedValue([
      { id: 'act_42', name: 'Shop', currency: 'USD', minDailyBudget: 100, active: true, owner: 'Shop LLC', ...account },
    ]),
    stopBoost: jest.fn().mockResolvedValue('deleted'),
    checkBoostOwner: jest.fn().mockResolvedValue(undefined),
    checkBoostBudget: jest.fn().mockResolvedValue(undefined),
    boostPost: jest.fn().mockResolvedValue({
      campaignId: 'c1',
      adSetId: 's1',
      creativeId: 'cr1',
      adId: 'a1',
    }),
    adsInsights: jest.fn().mockResolvedValue({}),
    setAdStatus: jest.fn().mockResolvedValue(undefined),
  };
  const instagramProvider = {
    adsNetwork: 'instagram',
    boostObjectives: jest.fn().mockReturnValue(['engagement', 'awareness']),
  };
  const page = channel();
  const ig = channel({
    id: 'ig-1',
    name: 'My Instagram',
    internalId: '3003',
    providerIdentifier: 'instagram-standalone',
    token: 'ig',
    refreshToken: null,
  });
  const channels: Record<string, any> = { 'int-1': page, 'ig-1': ig };
  const repository = {
    links: jest.fn().mockResolvedValue([]),
    link: jest.fn().mockImplementation(async (org: string, integrationId: string) => linked(integrationId)),
    saveLink: jest.fn().mockImplementation(async (org: string, id: string, data: any) => ({ integrationId: id, ...data })),
    publishedPosts: jest.fn().mockResolvedValue([]),
    publishedPost: jest.fn().mockResolvedValue({ id: 'post-1', updatedAt: new Date(now), releaseId: '1001_555', content: 'Hi', settings: '{}' }),
    boosts: jest.fn().mockResolvedValue([]),
    getBoost: jest.fn().mockResolvedValue(null),
    boostByKey: jest.fn().mockResolvedValue(null),
    releaseSlot: jest.fn().mockResolvedValue({ count: 0 }),
    liveBoosts: jest.fn().mockResolvedValue([]),
    boostsToPause: jest.fn().mockResolvedValue([]),
    unpausedStops: jest.fn().mockResolvedValue([]),
    releaseStop: jest.fn().mockResolvedValue({ count: 0 }),
    requestStop: jest.fn().mockResolvedValue({ count: 0 }),
    stopRequested: jest.fn().mockResolvedValue(false),
    setPaused: jest.fn().mockResolvedValue({ id: 'boost-1' }),
    recordResume: jest.fn().mockResolvedValue({ count: 1 }),
    saveCampaign: jest.fn().mockResolvedValue({ id: 'boost-1' }),
    claimBoost: jest.fn().mockImplementation(async (org: string, data: any) => row({ ...data, id: 'boost-1' })),
    finishBoost: jest.fn().mockImplementation(async (id: string, data: any) =>
      row({ id, campaignId: 'c1', adId: 'a1', ...data })
    ),
  };
  const integrationService = {
    getIntegrationById: jest.fn().mockImplementation(async (org: string, id: string) => channels[id] || null),
    getIntegrationsList: jest.fn().mockImplementation(async () => Object.values(channels)),
  };
  const manager = {
    getSocialIntegration: jest.fn().mockImplementation((identifier: string) =>
      identifier === 'facebook' ? facebook : instagramProvider
    ),
  };
  const ownerAlerts = { boostNotPaused: jest.fn().mockResolvedValue(undefined) };
  const service = new AdsService(repository as any, integrationService as any, manager as any, ownerAlerts as any);
  return { service, provider: facebook, igProvider: instagramProvider, repository, page, ig, ownerAlerts, channels };
};

describe('AdsService (PD_FF_ADS)', () => {
  it('is off unless PD_FF_ADS is on, and optin opens it only to listed organizations', () => {
    const original = { ...process.env };
    delete process.env.PD_FF_ADS;
    expect(adsEnabled('org-1')).toBe(false);
    expect(adsInUse()).toBe(false);
    process.env.PD_FF_ADS = ' ON ';
    expect(adsEnabled('org-1')).toBe(true);
    process.env.PD_FF_ADS = 'optin';
    // the opt-in cookie alone never opens the money endpoints
    expect(adsEnabled('org-1')).toBe(false);
    expect(adsInUse()).toBe(true);
    process.env.PD_FF_ADS_ORGS = 'org-2, org-1';
    expect(adsEnabled('org-1')).toBe(true);
    expect(adsEnabled('org-3')).toBe(false);
    process.env.PD_FF_ADS = 'off';
    expect(adsEnabled('org-1')).toBe(false);
    process.env = original;
  });

  it('lists the channels an ads connection can boost, with their objectives', async () => {
    expect(await setup().service.channels('org-1')).toEqual([
      expect.objectContaining({ id: 'int-1', objectives: ['engagement', 'traffic', 'awareness'], readOnly: false, adAccount: null }),
      expect.objectContaining({ id: 'ig-1', objectives: ['engagement', 'awareness'], readOnly: false, adAccount: null }),
    ]);
    expect((await setup({ instagram: false }).service.channels('org-1')).map((c: any) => c.id)).toEqual([
      'int-1',
    ]);
    // without the ad permissions requested nothing can be boosted
    expect(await setup({ adsAvailable: false }).service.channels('org-1')).toEqual([]);
  });

  it('keeps a channel with a running boost listed, read-only, while it needs a reconnect', async () => {
    const { service, repository, page } = setup();
    page.refreshNeeded = true;
    expect(await service.channels('org-1')).toEqual([]);
    repository.liveBoosts.mockResolvedValue([row({ status: 'created', campaignId: 'c1' })]);
    expect(await service.channels('org-1')).toEqual([
      expect.objectContaining({ id: 'int-1', readOnly: true, objectives: [] }),
    ]);
  });

  it('lists only posts that can be boosted, with the objectives each allows', async () => {
    const { service, repository, igProvider } = setup();
    igProvider.boostObjectives.mockImplementation((post: any) =>
      post.settings.post_type === 'story' ? [] : ['engagement', 'traffic', 'awareness']
    );
    repository.publishedPosts.mockResolvedValue([
      { id: 'p1', releaseId: '18000', content: '', settings: '{}' },
      { id: 'p2', releaseId: '18001', content: '', settings: '{"post_type":"story"}' },
    ]);
    // the post allows traffic, the ads connection doesn't for Instagram
    expect(await service.posts('org-1', 'ig-1')).toEqual([
      { id: 'p1', releaseId: '18000', content: '', objectives: ['engagement', 'awareness'] },
    ]);
  });

  it('saves only an active ad account of the chosen ads connection, with who links it', async () => {
    const { service, repository } = setup();
    const [{ accountVersion }] = await service.accounts('org-1', 'ig-1');
    const pick = (over: any = {}) =>
      ({ accountVersion, adsIntegrationId: 'int-1', adAccountId: 'act_42', ownerConsent: true, ...over }) as any;
    await expect(service.selectAccount('org-1', 'u1', 'ig-1', pick({ adAccountId: 'act_99' }))).rejects.toThrow('not found');
    await expect(service.selectAccount('org-1', 'u1', 'ig-1', pick({ adsIntegrationId: 'other' }))).rejects.toThrow('not found');
    await service.selectAccount('org-1', 'u1', 'ig-1', pick());
    // the EU beneficiary defaults to the ads connection's name, the payor to
    // whoever the ad account bills
    expect(repository.saveLink).toHaveBeenCalledWith('org-1', 'ig-1', {
      adsIntegrationId: 'int-1',
      adAccountId: 'act_42',
      name: 'Shop',
      currency: 'USD',
      owner: 'Shop LLC',
      beneficiary: 'My Page',
      payor: 'Shop LLC',
      linkedById: 'u1',
    });
    await service.selectAccount('org-1', 'u1', 'ig-1', pick({ beneficiary: ' Shop LLC ', payor: 'Agency' }));
    expect(repository.saveLink.mock.calls[1][2]).toMatchObject({ beneficiary: 'Shop LLC', payor: 'Agency' });
    const inactive = setup({ account: { active: false } });
    await expect(inactive.service.selectAccount('org-1', 'u1', 'int-1', pick())).rejects.toThrow(
      "can't run ads"
    );
  });

  it('turns missing ad access into a reconnect message (409)', async () => {
    const { service, provider } = setup();
    provider.adAccounts.mockRejectedValue(new AdsAccessError('Reconnect the Facebook channel'));
    await expect(service.accounts('org-1', 'int-1')).rejects.toMatchObject({ status: 409 });
  });

  it('creates a confirmed boost once, with a lifetime budget of the confirmed total', async () => {
    const { service, provider, repository } = setup();
    const created = await service.boost('org-1', 'user-1', 'int-1', body() as any);
    expect(repository.releaseSlot).toHaveBeenCalledWith('int-1', 'post-1', new Date(now));
    expect(repository.claimBoost).toHaveBeenCalledWith(
      'org-1',
      expect.objectContaining({
        adsIntegrationId: 'int-1',
        idempotencyKey: body().idempotencyKey,
        postId: 'post-1',
        releaseId: '1001_555',
        dailyBudget: 1000,
        days: 7,
        maxTotal: 7000,
        createdById: 'user-1',
      })
    );
    expect(provider.boostPost).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'int-1' }),
      expect.objectContaining({
        reference: 'boost-1',
        adAccountId: 'act_42',
        network: 'facebook',
        ownerId: '1001',
        postId: '1001_555',
        totalBudget: 7000,
        startTime: new Date(now),
        endTime: new Date(now + 7 * 86400000),
        beneficiary: 'Shop LLC',
        payor: 'Shop LLC',
        deadline: now + 90000,
      })
    );
    // the campaign id is saved as soon as the campaign exists
    await provider.boostPost.mock.calls[0][1].onCampaign('c1');
    expect(repository.saveCampaign).toHaveBeenCalledWith('boost-1', 'c1');
    // all ids saved before it is turned on, then marked created
    expect(repository.finishBoost.mock.calls).toEqual([
      ['boost-1', { status: 'ready', campaignId: 'c1', adSetId: 's1', creativeId: 'cr1', adId: 'a1' }],
      ['boost-1', { status: 'created' }],
    ]);
    // turned on at the latest 15 s before a pause is allowed (120 s)
    expect(provider.setAdStatus).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'int-1' }),
      { adAccountId: 'act_42', campaignId: 'c1', adId: 'a1' },
      true,
      now + 105000
    );
    expect(repository.finishBoost.mock.invocationCallOrder[0]).toBeLessThan(
      provider.setAdStatus.mock.invocationCallOrder[0]
    );
    expect(created).toMatchObject({ id: 'boost-1', canPause: true });
  });

  it('never turns a boost on when its ids could not be saved, and deletes it', async () => {
    const { service, provider, repository } = setup();
    repository.finishBoost.mockRejectedValueOnce(new Error('database down'));
    await expect(service.boost('org-1', 'user-1', 'int-1', body() as any)).rejects.toThrow(
      'nothing was started'
    );
    expect(provider.setAdStatus).not.toHaveBeenCalled();
    expect(provider.stopBoost).toHaveBeenCalledWith(expect.anything(), {
      adAccountId: 'act_42',
      campaignId: 'c1',
      adId: 'a1',
    });
  });

  it('frees the post when the ids could not be saved, and never shows the database error', async () => {
    const { service, provider, repository } = setup();
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    repository.finishBoost
      .mockRejectedValueOnce(new Error('database down'))
      .mockImplementation(async (id: string, data: any) => row({ id, ...data }));
    await expect(service.boost('org-1', 'user-1', 'int-1', body() as any)).rejects.toThrow('nothing was started');
    // failed clears the open slot: a retry is not refused for days
    expect(repository.finishBoost).toHaveBeenLastCalledWith('boost-1', {
      status: 'failed',
      error: expect.stringContaining('nothing was started'),
    });

    const early = setup();
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    early.repository.saveCampaign.mockRejectedValue(new Error('PrismaClientKnownRequestError: secret details'));
    let thrown: any;
    early.provider.boostPost.mockImplementation(async (_: any, boost: any) => {
      try {
        await boost.onCampaign('c1');
      } catch (err) {
        thrown = err;
        throw err;
      }
      return {};
    });
    const error = await early.service.boost('org-1', 'user-1', 'int-1', body() as any).catch((err) => err);
    expect(String(thrown.message)).not.toContain('Prisma');
    expect(error.message).toContain('nothing was started');
  });

  it('never turns on a boost whose channel was removed or turned off while it was created', async () => {
    const { service, provider, repository } = setup();
    const lookups = (service as any)._integrationService.getIntegrationById;
    const original = lookups.getMockImplementation();
    let calls = 0;
    lookups.mockImplementation(async (org: string, id: string) =>
      // the checks before the turn-on see the channel deleted
      ++calls > 2 && id === 'int-1' ? null : original(org, id)
    );
    await expect(service.boost('org-1', 'user-1', 'int-1', body() as any)).rejects.toThrow('removed or turned off');
    expect(provider.setAdStatus).not.toHaveBeenCalled();
    expect(provider.stopBoost).toHaveBeenCalled();
    expect(repository.finishBoost).toHaveBeenLastCalledWith('boost-1', expect.objectContaining({ status: 'failed' }));
  });

  it('stops a boost whose channel was removed while it was being turned on (the removal race)', async () => {
    const { service, provider, repository } = setup();
    // the removal marks the boost between the check before the turn-on
    // call and the check after it
    repository.stopRequested.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    await expect(service.boost('org-1', 'user-1', 'int-1', body() as any)).rejects.toThrow('removed or turned off');
    expect(provider.setAdStatus).toHaveBeenCalledWith(expect.anything(), expect.anything(), true, now + 105000);
    expect(provider.stopBoost).toHaveBeenCalledWith(expect.anything(), {
      adAccountId: 'act_42',
      campaignId: 'c1',
      adId: 'a1',
    });
    expect(provider.stopBoost.mock.invocationCallOrder[0]).toBeGreaterThan(
      provider.setAdStatus.mock.invocationCallOrder[0]
    );
    expect(repository.finishBoost).toHaveBeenLastCalledWith('boost-1', expect.objectContaining({ status: 'failed' }));

    // a stop that fails keeps the campaign, pausable
    const stuck = setup();
    stuck.repository.stopRequested.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    stuck.provider.stopBoost.mockRejectedValue(new Error('down'));
    await expect(stuck.service.boost('org-1', 'user-1', 'int-1', body() as any)).rejects.toThrow();
    expect(stuck.repository.finishBoost).toHaveBeenLastCalledWith(
      'boost-1',
      expect.objectContaining({ status: 'uncertain', campaignId: 'c1' })
    );
  });

  it('never turns a boost on once a pause may come, and never with a stop requested', async () => {
    const { service, provider, repository } = setup();
    // creating took until 106 s after the confirmation
    provider.boostPost.mockImplementation(async () => {
      (Date.now as jest.Mock).mockReturnValue(now + 106000);
      return { campaignId: 'c1', adSetId: 's1', creativeId: 'cr1', adId: 'a1' };
    });
    await expect(service.boost('org-1', 'user-1', 'int-1', body() as any)).rejects.toThrow('took too long');
    expect(provider.setAdStatus).not.toHaveBeenCalled();
    expect(provider.stopBoost).toHaveBeenCalled();
    expect(repository.finishBoost).toHaveBeenLastCalledWith('boost-1', expect.objectContaining({ status: 'failed' }));

    const marked = setup();
    marked.repository.stopRequested.mockResolvedValue(true);
    await expect(marked.service.boost('org-1', 'user-1', 'int-1', body() as any)).rejects.toThrow('removed');
    expect(marked.provider.setAdStatus).not.toHaveBeenCalled();
  });

  it('refuses a boost when the ad account has no minimum to set the ceiling from', async () => {
    const { service, provider } = setup({ account: { minDailyBudget: 0 } });
    await expect(service.boost('org-1', 'user-1', 'int-1', body() as any)).rejects.toThrow('minimum daily budget');
    expect(provider.boostPost).not.toHaveBeenCalled();
  });

  it('discards an unfinished boost: stops it on the platform, then frees its post', async () => {
    const { service, provider, repository } = setup();
    const stale = { createdAt: new Date(now - 3 * 60000) };
    repository.getBoost.mockResolvedValue(row({ status: 'ready', campaignId: 'c1', adId: 'a1', ...stale }));
    await service.discard('org-1', 'boost-1');
    expect(provider.stopBoost).toHaveBeenCalledWith(expect.anything(), {
      adAccountId: 'act_42',
      campaignId: 'c1',
      adId: 'a1',
    });
    expect(repository.finishBoost).toHaveBeenLastCalledWith('boost-1', { status: 'failed', error: 'Discarded' });

    // the platform did not stop it: the row stays, nothing is freed
    provider.stopBoost.mockRejectedValueOnce(new Error('down'));
    repository.finishBoost.mockClear();
    await expect(service.discard('org-1', 'boost-1')).rejects.toThrow('down');
    expect(repository.finishBoost).not.toHaveBeenCalled();

    // a stale "creating" row with no campaign only frees the post
    provider.stopBoost.mockClear();
    repository.getBoost.mockResolvedValue(row({ status: 'creating', ...stale }));
    await service.discard('org-1', 'boost-1');
    expect(provider.stopBoost).not.toHaveBeenCalled();

    // never a boost still being created, nor one that runs as it should
    repository.getBoost.mockResolvedValue(row({ status: 'ready', campaignId: 'c1', adId: 'a1' }));
    await expect(service.discard('org-1', 'boost-1')).rejects.toThrow('not found');
    repository.getBoost.mockResolvedValue(row({ status: 'created', campaignId: 'c1', adId: 'a1', ...stale }));
    await expect(service.discard('org-1', 'boost-1')).rejects.toThrow('not found');
  });

  it('discards a boost with no campaign without the ad access, and says how to stop one that has a campaign', async () => {
    const { service, provider, repository, channels } = setup();
    const stale = { createdAt: new Date(now - 3 * 60000) };
    delete channels['int-1']; // the ads connection was removed
    repository.getBoost.mockResolvedValue(row({ status: 'creating', ...stale }));
    await service.discard('org-1', 'boost-1');
    expect(repository.finishBoost).toHaveBeenLastCalledWith('boost-1', { status: 'failed', error: 'Discarded' });

    repository.finishBoost.mockClear();
    repository.getBoost.mockResolvedValue(row({ status: 'uncertain', campaignId: 'c7', ...stale }));
    await expect(service.discard('org-1', 'boost-1')).rejects.toThrow(
      /ads manager, pause or delete campaign "PostDelegate boost boost-1" \(id c7\)/
    );
    expect(provider.stopBoost).not.toHaveBeenCalled();
    expect(repository.finishBoost).not.toHaveBeenCalled();
  });

  it('records a pause and a resume, and never resumes a boost a removal stopped', async () => {
    const { service, repository } = setup();
    repository.getBoost.mockResolvedValue(row({ status: 'created', campaignId: 'c1', adId: 'a1' }));
    await service.setStatus('org-1', 'boost-1', { active: false });
    expect(repository.setPaused).toHaveBeenLastCalledWith('boost-1', new Date(now));
    await service.setStatus('org-1', 'boost-1', resume());
    expect(repository.recordResume).toHaveBeenCalledWith('org-1', 'boost-1', new Date(now));
    repository.getBoost.mockResolvedValue(
      row({ status: 'created', campaignId: 'c1', adId: 'a1', stopRequestedAt: new Date(now) })
    );
    await expect(service.setStatus('org-1', 'boost-1', resume())).rejects.toThrow('can not be resumed');
  });

  it('refuses a pause while the boost request may still turn it on', async () => {
    const { service, provider, repository } = setup();
    repository.getBoost.mockResolvedValue(row({ status: 'ready', campaignId: 'c1', adId: 'a1' }));
    await expect(service.setStatus('org-1', 'boost-1', { active: false })).rejects.toMatchObject({ status: 409 });
    expect(provider.setAdStatus).not.toHaveBeenCalled();
    repository.getBoost.mockResolvedValue(
      row({ status: 'ready', campaignId: 'c1', adId: 'a1', createdAt: new Date(now - 3 * 60000) })
    );
    await service.setStatus('org-1', 'boost-1', { active: false });
    expect(provider.setAdStatus).toHaveBeenCalledWith(expect.anything(), expect.anything(), false);
  });

  it('stops a boost whose turn-on call timed out, and keeps the campaign when it can not', async () => {
    const { service, provider, repository } = setup();
    provider.setAdStatus.mockRejectedValue(new Error('The operation was aborted due to timeout'));
    await expect(service.boost('org-1', 'user-1', 'int-1', body() as any)).rejects.toThrow('timeout');
    expect(provider.stopBoost).toHaveBeenCalled();
    expect(repository.finishBoost).toHaveBeenLastCalledWith('boost-1', {
      status: 'failed',
      error: 'The operation was aborted due to timeout',
    });

    const stuck = setup();
    stuck.provider.setAdStatus.mockRejectedValue(new Error('timeout'));
    stuck.provider.stopBoost.mockRejectedValue(new Error('down'));
    await expect(stuck.service.boost('org-1', 'user-1', 'int-1', body() as any)).rejects.toThrow('timeout');
    expect(stuck.repository.finishBoost).toHaveBeenLastCalledWith('boost-1', {
      status: 'uncertain',
      campaignId: 'c1',
      error: expect.stringContaining('ad platform'),
    });
  });

  it('refuses a daily budget above the ceiling for the ad account', async () => {
    const { service, provider } = setup();
    // 100 minimum x 1000 by default
    await expect(
      service.boost('org-1', 'user-1', 'int-1', body({ dailyBudget: 100001, totalBudget: 700007 }) as any)
    ).rejects.toThrow('highest');
    process.env.ADS_MAX_DAILY_MULTIPLE = '5';
    await expect(
      service.boost('org-1', 'user-1', 'int-1', body({ dailyBudget: 600, totalBudget: 4200 }) as any)
    ).rejects.toThrow('highest');
    delete process.env.ADS_MAX_DAILY_MULTIPLE;
    expect(provider.boostPost).not.toHaveBeenCalled();
  });

  it('boosts an Instagram post through the Facebook connection the account was picked from', async () => {
    const { service, provider, repository, ig, page } = setup();
    const review = {
      releaseId: '18000',
      linkVersion: adLinkVersion(linked('ig-1'), ig as any, page as any),
    };
    repository.publishedPost.mockResolvedValue({ id: 'post-1', updatedAt: new Date(now), releaseId: '18000', content: '', settings: '{}' });
    await service.boost('org-1', 'user-1', 'ig-1', body(review) as any);
    expect(provider.boostPost).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'int-1' }),
      expect.objectContaining({ network: 'instagram', ownerId: '3003', postId: '18000' })
    );
    await expect(
      service.boost('org-1', 'user-1', 'ig-1', body({ ...review, objective: 'traffic', idempotencyKey: 'a'.repeat(20) }) as any)
    ).rejects.toThrow('not available');
  });

  it('returns the first boost for a double click instead of creating a second one', async () => {
    const { service, provider, repository } = setup();
    repository.boostByKey.mockResolvedValue(row({ status: 'created', campaignId: 'c1' }));
    const again = await service.boost('org-1', 'user-1', 'int-1', body() as any);
    expect(again).toMatchObject({ id: 'boost-1' });
    expect(provider.boostPost).not.toHaveBeenCalled();
    expect(repository.claimBoost).not.toHaveBeenCalled();

    // two requests racing past the lookup: the unique key lets one through
    const race = setup();
    race.repository.claimBoost.mockResolvedValue('duplicate');
    race.repository.boostByKey.mockResolvedValueOnce(null).mockResolvedValueOnce(row());
    await race.service.boost('org-1', 'user-1', 'int-1', body() as any);
    expect(race.provider.boostPost).not.toHaveBeenCalled();
  });

  it('keeps a post to one boost at a time, across tabs and team members', async () => {
    const { service, provider, repository } = setup();
    repository.claimBoost.mockResolvedValue('busy');
    await expect(service.boost('org-1', 'user-1', 'int-1', body() as any)).rejects.toMatchObject({
      status: 409,
    });
    expect(provider.boostPost).not.toHaveBeenCalled();
  });

  it('never repeats a failed attempt with the same confirmation', async () => {
    const { service, provider, repository } = setup();
    repository.boostByKey.mockResolvedValue(row({ status: 'failed', error: 'Rejected by Meta' }));
    await expect(service.boost('org-1', 'user-1', 'int-1', body() as any)).rejects.toThrow(
      'Rejected by Meta'
    );
    expect(provider.boostPost).not.toHaveBeenCalled();
  });

  it.each([
    ['a total that does not match the confirmation', body({ totalBudget: 8000 }), 'total changed'],
    ['another currency than the confirmation', body({ currency: 'EUR' }), 'currency changed'],
    ['a budget under the account minimum', body({ dailyBudget: 50, totalBudget: 350 }), 'minimum'],
  ])('refuses %s before anything is created', async (_, payload, message) => {
    const { service, provider, repository } = setup();
    await expect(service.boost('org-1', 'user-1', 'int-1', payload as any)).rejects.toThrow(message);
    expect(repository.claimBoost).not.toHaveBeenCalled();
    expect(provider.boostPost).not.toHaveBeenCalled();
  });

  it('refuses an ad account that was disabled since it was picked', async () => {
    const { service, provider } = setup({ account: { active: false } });
    await expect(service.boost('org-1', 'user-1', 'int-1', body() as any)).rejects.toThrow(
      "can't run ads"
    );
    expect(provider.boostPost).not.toHaveBeenCalled();
  });

  it('refuses a post that is not published', async () => {
    const { service, repository, provider } = setup();
    repository.publishedPost.mockResolvedValue(null);
    await expect(service.boost('org-1', 'user-1', 'int-1', body() as any)).rejects.toThrow('published');
    expect(provider.boostPost).not.toHaveBeenCalled();
  });

  it('records a failed boost with the platform message', async () => {
    const { service, provider, repository } = setup();
    provider.boostPost.mockRejectedValue(new Error('This post can not be promoted'));
    await expect(service.boost('org-1', 'user-1', 'int-1', body() as any)).rejects.toThrow(
      'This post can not be promoted'
    );
    expect(repository.finishBoost).toHaveBeenCalledWith('boost-1', {
      status: 'failed',
      error: 'This post can not be promoted',
    });
  });

  it('keeps the campaign id when a failed boost could not be stopped', async () => {
    const { service, provider, repository } = setup();
    provider.boostPost.mockRejectedValue(new BoostPartialError('Check it in Meta Ads Manager', 'camp-9'));
    await expect(service.boost('org-1', 'user-1', 'int-1', body() as any)).rejects.toThrow('Ads Manager');
    expect(repository.finishBoost).toHaveBeenCalledWith('boost-1', {
      status: 'uncertain',
      campaignId: 'camp-9',
      error: 'Check it in Meta Ads Manager',
    });
  });

  it('never marks a created boost as failed when saving it fails', async () => {
    const { service, repository } = setup();
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const { provider } = { provider: (service as any)._integrationManager.getSocialIntegration('facebook') };
    repository.finishBoost
      .mockImplementationOnce(async (id: string, data: any) => row({ id, ...data }))
      .mockRejectedValueOnce(new Error('database down'));
    // it runs and its ids are saved ("ready"): shown, never stopped, and
    // pausable once its request is surely over
    const view = await service.boost('org-1', 'user-1', 'int-1', body() as any);
    expect(view).toMatchObject({ status: expect.any(String) });
    const ready = row({ status: 'ready', campaignId: 'c1', adId: 'a1' });
    expect(boostView(ready as any, undefined, now).canPause).toBe(false);
    expect(boostView(ready as any, undefined, now + 3 * 60000).canPause).toBe(true);
    expect(provider.setAdStatus).toHaveBeenCalledWith(expect.anything(), expect.anything(), true, expect.any(Number));
    expect(provider.stopBoost).not.toHaveBeenCalled();
    expect(repository.finishBoost.mock.calls.map((call: any) => call[1].status)).toEqual(['ready', 'created']);
  });

  it('lists boosts with their live results, and still lists them when the platform fails', async () => {
    const { service, provider, repository } = setup();
    repository.boosts.mockResolvedValue([
      row({ id: 'b1', status: 'created', campaignId: 'c1', adId: 'a1' }),
      row({ id: 'b2', status: 'failed', error: 'nope' }),
    ]);
    provider.adsInsights.mockResolvedValue({
      c1: { status: 'in_review', spend: 0, impressions: 0, reach: 0, clicks: 0 },
    });
    const list = await service.boosts('org-1', 'int-1');
    expect(provider.adsInsights).toHaveBeenCalledWith(expect.anything(), [
      { adAccountId: 'act_42', campaignId: 'c1', adId: 'a1' },
    ]);
    expect(list.boosts.map((boost) => boost.status)).toEqual(['in_review', 'failed']);

    provider.adsInsights.mockRejectedValue(new Error('Meta is down'));
    const degraded = await service.boosts('org-1', 'int-1');
    expect(degraded.insightsError).toBe('Meta is down');
    // still pausable: pausing never depends on reading the status
    expect(degraded.boosts[0]).toMatchObject({ status: 'unknown', spend: null, canPause: true });
  });

  it('keeps running boosts visible and pausable while the channel waits for a reconnect', async () => {
    const { service, provider, repository, page, ownerAlerts } = setup();
    page.refreshNeeded = true;
    repository.boosts.mockResolvedValue([row({ status: 'created', campaignId: 'c1', adId: 'a1' })]);
    await service.boosts('org-1', 'int-1');
    expect(provider.adsInsights).toHaveBeenCalled();
    repository.getBoost.mockResolvedValue(row({ status: 'created', campaignId: 'c1', adId: 'a1' }));
    await service.setStatus('org-1', 'boost-1', { active: false });
    expect(provider.setAdStatus).toHaveBeenCalled();
  });

  it('shows an ended boost as completed and a stuck creation as uncertain', () => {
    const ended = row({ status: 'created', campaignId: 'c1', endTime: new Date(now - 1000) });
    const view = boostView(ended as any, { status: 'active', spend: 70, impressions: 1, reach: 1, clicks: 0 }, now);
    expect(view).toMatchObject({ status: 'completed', canPause: false });
    expect(boostView(row({ createdAt: new Date(now - 11 * 60000) }) as any, undefined, now).status).toBe(
      'uncertain'
    );
  });

  it('pauses and resumes only a created boost that has not ended', async () => {
    const { service, provider, repository } = setup();
    repository.getBoost.mockResolvedValue(row({ status: 'created', campaignId: 'c1', adId: 'a1' }));
    expect(await service.setStatus('org-1', 'boost-1', { active: false })).toEqual({ active: false });
    expect(provider.setAdStatus).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'int-1' }),
      { adAccountId: 'act_42', campaignId: 'c1', adId: 'a1' },
      false
    );
    repository.getBoost.mockResolvedValue(
      row({ status: 'created', campaignId: 'c1', adId: 'a1', endTime: new Date(now - 1) })
    );
    await expect(service.setStatus('org-1', 'boost-1', resume())).rejects.toThrow('ended');
    repository.getBoost.mockResolvedValue(row({ status: 'failed' }));
    await expect(service.setStatus('org-1', 'boost-1', { active: false })).rejects.toThrow('not found');
  });
});

describe('AdsService before a channel, organization or account is removed', () => {
  const original = process.env.PD_FF_ADS;
  afterEach(() => {
    process.env.PD_FF_ADS = original;
  });

  it('pauses every boost that may still spend, through the ads connection, and logs what it could not', async () => {
    process.env.PD_FF_ADS = 'on';
    const { service, provider, repository, page, ownerAlerts } = setup();
    page.refreshNeeded = true; // a channel waiting for a reconnect still has its user token
    repository.boostsToPause.mockResolvedValue([
      // paused here before, resumed in Ads Manager since: paused again
      row({ id: 'b1', status: 'created', campaignId: 'c1', adId: 'a1', pausedAt: new Date(now - 60000) }),
      row({ id: 'b2', status: 'uncertain', campaignId: 'c2', adId: null }),
      row({ id: 'b3', status: 'created', campaignId: 'c3', adId: 'a3' }),
    ]);
    provider.setAdStatus
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('down'));
    const log = jest.spyOn(console, 'error').mockImplementation(() => undefined);

    const result = await service.pauseLiveBoosts('org-1', ['int-1']);
    // marked first, so a boost request still running never turns them on
    expect(repository.requestStop).toHaveBeenCalledWith('org-1', new Date(now), ['int-1']);
    expect(repository.requestStop.mock.invocationCallOrder[0]).toBeLessThan(
      repository.boostsToPause.mock.invocationCallOrder[0]
    );
    // exactly the boosts this removal marked, by its own time
    expect(repository.boostsToPause).toHaveBeenCalledWith('org-1', new Date(now), new Date(now), ['int-1']);
    // every call keeps to one 30 s deadline
    expect(provider.setAdStatus.mock.calls.map((call: any) => [call[1].campaignId, call[2], call[3]])).toEqual([
      ['c1', false, now + 30000],
      ['c2', false, now + 30000],
      ['c3', false, now + 30000],
    ]);
    expect(result).toEqual({ paused: 2, failed: ['c3'], marker: new Date(now) });
    // shown as paused; the one that failed stays unpaused, so the next
    // removal retries it
    expect(repository.setPaused.mock.calls).toEqual([
      ['b1', new Date(now)],
      ['b2', new Date(now)],
      ['b3', null],
    ]);
    // the campaign that may still spend is never lost: logged and alerted
    expect(log.mock.calls[0][1]).toContain('"campaignId":"c3"');
    expect(ownerAlerts.boostNotPaused).toHaveBeenCalledTimes(1);
    expect(ownerAlerts.boostNotPaused).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: 'org-1', boostId: 'b3', adAccountId: 'act_42', campaignId: 'c3' })
    );
  });

  it('retries the boosts an earlier removal could not pause, and alerts them only once', async () => {
    process.env.PD_FF_ADS = 'on';
    const { service, provider, repository, ownerAlerts } = setup();
    repository.unpausedStops.mockResolvedValue([
      row({ id: 'old-1', status: 'created', campaignId: 'c8', adId: 'a8', stopRequestedAt: new Date(now - 3600000) }),
      row({ id: 'old-2', status: 'created', campaignId: 'c9', adId: 'a9', stopRequestedAt: new Date(now - 3600000) }),
    ]);
    provider.setAdStatus.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('down'));
    jest.spyOn(console, 'error').mockImplementation(() => undefined);

    const result = await service.pauseLiveBoosts('org-1', ['int-2']);
    // the whole organization's, whatever channel this removal is about
    expect(repository.unpausedStops).toHaveBeenCalledWith('org-1', new Date(now));
    // read before this removal marks anything
    expect(repository.unpausedStops.mock.invocationCallOrder[0]).toBeLessThan(
      repository.requestStop.mock.invocationCallOrder[0]
    );
    expect(result).toEqual({ paused: 1, failed: ['c9'], marker: new Date(now) });
    expect(repository.setPaused.mock.calls).toEqual([
      ['old-1', new Date(now)],
      ['old-2', null],
    ]);
    expect(ownerAlerts.boostNotPaused).not.toHaveBeenCalled();
  });

  it('alerts a boost once though every removal of its channel marks it again', async () => {
    process.env.PD_FF_ADS = 'on';
    const { service, provider, repository, ownerAlerts } = setup();
    const failing = row({ id: 'b9', status: 'created', campaignId: 'c9', adId: 'a9' });
    repository.boostsToPause.mockResolvedValue([failing]);
    provider.setAdStatus.mockRejectedValue(new Error('down'));
    const log = jest.spyOn(console, 'error').mockImplementation(() => undefined);

    await service.pauseLiveBoosts('org-1', ['int-1']);
    expect(ownerAlerts.boostNotPaused).toHaveBeenCalledTimes(1);

    // the next removal of the same channel: its own again, and a retry
    repository.unpausedStops.mockResolvedValue([{ ...failing, stopRequestedAt: new Date(now - 60000) }]);
    expect(await service.pauseLiveBoosts('org-1', ['int-1'])).toMatchObject({ failed: ['c9'] });
    // paused once, not twice
    expect(provider.setAdStatus).toHaveBeenCalledTimes(2);
    expect(ownerAlerts.boostNotPaused).toHaveBeenCalledTimes(1);
    // still logged
    expect(log.mock.calls.filter((call) => call[0] === 'ads: live boost not paused before removal')).toHaveLength(2);
  });

  it('releases a stop marker of a removal that did not happen, never throwing', async () => {
    const { service, repository } = setup();
    await service.releaseStop('org-1', new Date(now));
    expect(repository.releaseStop).toHaveBeenCalledWith('org-1', new Date(now));
    repository.releaseStop.mockClear();
    await service.releaseStop('org-1', null);
    expect(repository.releaseStop).not.toHaveBeenCalled();
    repository.releaseStop.mockRejectedValue(new Error('down'));
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    await expect(service.releaseStop('org-1', new Date(now))).resolves.toBeUndefined();
  });

  it('never throws, and reads nothing while ads are off', async () => {
    delete process.env.PD_FF_ADS;
    const off = setup();
    expect(await off.service.pauseLiveBoosts('org-1')).toEqual({ paused: 0, failed: [], marker: null });
    expect(off.repository.boostsToPause).not.toHaveBeenCalled();
    expect(off.repository.requestStop).not.toHaveBeenCalled();

    process.env.PD_FF_ADS = 'on';
    const broken = setup();
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    broken.repository.boostsToPause.mockRejectedValue(new Error('table missing'));
    await expect(broken.service.pauseLiveBoosts('org-1')).resolves.toEqual({
      paused: 0,
      failed: [],
      marker: new Date(now),
    });
  });

  it('lists the live boosts of a channel for the disconnect warning', async () => {
    const { service, repository } = setup();
    repository.liveBoosts.mockResolvedValue([row({ status: 'created', campaignId: 'c1', adId: 'a1' })]);
    expect(await service.liveBoosts('org-1', 'int-1')).toEqual([
      expect.objectContaining({ id: 'boost-1', canPause: true, maxTotal: 7000 }),
    ]);
    expect(repository.liveBoosts).toHaveBeenCalledWith('org-1', new Date(now), ['int-1']);
  });

  it('pauses an uncertain boost by its campaign, but never resumes it', async () => {
    const { service, provider, repository } = setup();
    repository.getBoost.mockResolvedValue(row({ status: 'uncertain', campaignId: 'c9', adId: null }));
    await service.setStatus('org-1', 'boost-1', { active: false });
    expect(provider.setAdStatus).toHaveBeenCalledWith(
      expect.anything(),
      { adAccountId: 'act_42', campaignId: 'c9', adId: '' },
      false
    );
    await expect(service.setStatus('org-1', 'boost-1', resume())).rejects.toThrow('can not be resumed');
  });
});

describe('ad budget units', () => {
  it('converts and formats in the minor unit Meta uses', () => {
    expect(toMinorUnits('12.50', 'USD')).toBe(1250);
    expect(toMinorUnits('12,5', 'EUR')).toBe(1250);
    expect(toMinorUnits('1500', 'JPY')).toBe(1500);
    expect(toMinorUnits('abc', 'USD')).toBeNaN();
    expect(toMinorUnits('-1', 'USD')).toBeNaN();
    // a thousands separator is refused, never read as a decimal
    expect(toMinorUnits('1,000.00', 'USD')).toBeNaN();
    expect(formatMinor(7000, 'USD')).toBe('$70.00');
    expect(formatMinor(1500, 'JPY')).toBe('¥1,500');
  });
});

describe('REVIEW – boost confirmation and lifecycle', () => {
  it('does not spend on a different same-currency account after review', async () => {
    const { service, provider, repository } = setup();
    const original = await repository.link('org-1', 'int-1');
    expect(original.adAccountId).toBe('act_42');
    const confirmed = body();
    repository.link.mockResolvedValue({ ...original, adAccountId: 'act_77' });
    const [account] = await provider.adAccounts();
    provider.adAccounts.mockResolvedValue([{ ...account, id: 'act_77' }]);
    await service.boost('org-1', 'user-1', 'int-1', confirmed as any).catch(() => undefined);
    expect(provider.boostPost.mock.calls.map((args) => args[1].adAccountId)).not.toContain('act_77');
    expect(repository.claimBoost).not.toHaveBeenCalled();
  });

  it('keeps a removed connection paused when a slow resume completes afterward', async () => {
    const original = process.env.PD_FF_ADS;
    process.env.PD_FF_ADS = 'on';
    try {
      const { service, provider, repository } = setup();
      const activeRow = row({ status: 'created', campaignId: 'c1', adId: 'a1', pausedAt: new Date(now - 1000) });
      repository.getBoost.mockResolvedValue(activeRow);
      repository.boostsToPause.mockResolvedValue([activeRow]);
      let acknowledge!: () => void;
      const waiting = new Promise<void>((resolve) => { acknowledge = resolve; });
      let entered!: () => void;
      const started = new Promise<void>((resolve) => { entered = resolve; });
      const states: boolean[] = [];
      provider.setAdStatus.mockImplementation(async (_integration, _ref, active) => {
        if (active) { entered(); await waiting; }
        states.push(active);
      });
      const resuming = service.setStatus('org-1', 'boost-1', resume()).catch(() => undefined);
      await started;
      repository.stopRequested.mockResolvedValue(true);
      const removal = await service.pauseLiveBoosts('org-1', ['int-1']);
      expect(removal.paused).toBe(1);
      acknowledge();
      await resuming;
      expect(states).toEqual([false, true, false]);
      expect(repository.recordResume).not.toHaveBeenCalled();
    } finally {
      if (original === undefined) delete process.env.PD_FF_ADS;
      else process.env.PD_FF_ADS = original;
    }
  });

  it('refuses an ambiguous thousands separator', () => {
    expect(toMinorUnits('1,000', 'USD')).toBeNaN();
  });
});


describe('reviewed account and original spending authority', () => {
  const live = (over = {}) =>
    row({ status: 'created', adId: 'a1', campaignId: 'c1', ...over });

  it('requires fresh account details and explicit owner consent to save a link', async () => {
    const { service, provider, repository } = setup();
    const [account] = await service.accounts('org-1', 'int-1');
    const pick = {
      adsIntegrationId: account.adsIntegrationId,
      adAccountId: account.id,
      accountVersion: account.accountVersion,
      ownerConsent: true,
    };
    await expect(service.selectAccount('org-1', 'user-1', 'int-1', { ...pick, ownerConsent: false }))
      .rejects.toThrow('permission');
    provider.adAccounts.mockResolvedValue([{ ...account, owner: 'Another owner' }]);
    await expect(service.selectAccount('org-1', 'user-1', 'int-1', pick))
      .rejects.toThrow('account changed');
    expect(repository.saveLink).not.toHaveBeenCalled();
  });

  it.each([
    { payor: 'Another payer' }, { beneficiary: 'Another beneficiary' },
    { owner: 'Other owner' }, { updatedAt: new Date(now + 1) },
  ])('rejects a stale link before claiming the post: %j', async (change) => {
    const { service, repository, provider } = setup();
    repository.links.mockResolvedValue([linked()]);
    const [view] = await service.channels('org-1');
    expect(view.adAccount!.linkVersion).toBe(body().linkVersion);
    repository.link.mockResolvedValue({ ...linked(), ...change });
    await expect(service.boost('org-1', 'u1', 'int-1', body())).rejects.toThrow('changed');
    expect(repository.claimBoost).not.toHaveBeenCalled();
    expect(provider.boostPost).not.toHaveBeenCalled();
  });

  it.each([
    { confirmed: false }, { postVersion: new Date(now + 1000).toISOString() },
    { adAccountId: 'act_77' }, { adsIntegrationId: 'other' }, { releaseId: '1001_999' },
  ])('refuses mismatched confirmations: %j', async (fields) => {
    const { service, repository } = setup();
    await expect(service.boost('org-1', 'u1', 'int-1', body(fields))).rejects.toThrow();
    expect(repository.claimBoost).not.toHaveBeenCalled();
  });

  it('stops a campaign if the reviewed post changed during creation', async () => {
    const { service, provider, repository } = setup();
    repository.publishedPost.mockResolvedValueOnce({
      id: 'post-1', releaseId: '1001_555', updatedAt: new Date(now),
    }).mockResolvedValue({ id: 'post-1', releaseId: '1001_666', updatedAt: new Date(now) });
    await expect(service.boost('org-1', 'u1', 'int-1', body())).rejects.toThrow('changed');
    expect(provider.setAdStatus).not.toHaveBeenCalled();
    expect(provider.stopBoost).toHaveBeenCalledTimes(1);
  });

  it('stops a campaign when the connection changes during activation', async () => {
    const { service, provider, page } = setup();
    provider.setAdStatus.mockImplementation(async () => { page.internalId = '2002'; });
    await expect(service.boost('org-1', 'u1', 'int-1', body())).rejects.toThrow('changed');
    expect(provider.stopBoost).toHaveBeenCalledTimes(1);
  });

  it('conflicts on a retry that reuses the key for a different budget', async () => {
    const { service, provider, repository } = setup();
    repository.boostByKey.mockResolvedValue(live());
    await expect(service.boost('org-1', 'u1', 'int-1', body({ days: 8, totalBudget: 8000 })))
      .rejects.toThrow('changed');
    expect(provider.boostPost).not.toHaveBeenCalled();
  });

  it.each([
    { confirmed: false }, { version: new Date(now - 100).toISOString() },
    { adAccountId: 'act_77' }, { adsIntegrationId: 'other' }, { maxTotal: 100 }, { currency: 'EUR' },
  ])('rejects resume without the original account and budget: %j', async (fields) => {
    const { service, repository, provider } = setup();
    repository.getBoost.mockResolvedValue(live());
    await expect(service.setStatus('org-1', 'boost-1', resume(fields))).rejects.toThrow('original');
    expect(provider.setAdStatus).not.toHaveBeenCalled();
  });

  it('never resumes on a disabled channel and still allows pause', async () => {
    const { service, repository, provider, ig } = setup();
    repository.getBoost.mockResolvedValue(live({ integrationId: ig.id }));
    ig.disabled = true;
    await expect(service.setStatus('org-1', 'boost-1', resume())).rejects.toThrow('turned off');
    await service.setStatus('org-1', 'boost-1', { active: false });
    expect(provider.setAdStatus.mock.calls.map((args) => args[2])).toEqual([false]);
  });

  it('validates the actual budget on the original account even after relinking', async () => {
    const { service, repository, provider } = setup();
    repository.link.mockResolvedValue({ ...linked(), adAccountId: 'act_other' });
    repository.getBoost.mockResolvedValue(live());
    provider.checkBoostBudget.mockRejectedValue(new Error('Budget changed'));
    await expect(service.setStatus('org-1', 'boost-1', resume())).rejects.toThrow('Budget changed');
    expect(provider.checkBoostBudget).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      adAccountId: 'act_42', maxTotal: 7000, adSetId: 's1', campaignId: 'c1',
    }));
    expect(provider.setAdStatus).not.toHaveBeenCalled();
  });

  it('never sends ACTIVE when a pause completed during budget verification', async () => {
    const { service, repository, provider } = setup();
    const reviewed = live({ pausedAt: new Date(now - 1000) });
    repository.getBoost.mockResolvedValue(reviewed);
    provider.checkBoostBudget.mockImplementation(async () => {
      repository.getBoost.mockResolvedValue({
        ...reviewed, pausedAt: new Date(now), updatedAt: new Date(now + 1),
      });
    });
    await expect(service.setStatus('org-1', 'boost-1', resume())).rejects.toThrow('changed');
    expect(provider.checkBoostBudget).toHaveBeenCalledTimes(1);
    expect(provider.setAdStatus).not.toHaveBeenCalled();
    expect(repository.recordResume).not.toHaveBeenCalled();
  });

  it('alerts the owner when a racing resume cannot be paused again', async () => {
    const { service, repository, provider, ownerAlerts } = setup();
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    repository.getBoost.mockResolvedValue(live());
    repository.recordResume.mockResolvedValue({ count: 0 });
    provider.setAdStatus.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('down'));
    await expect(service.setStatus('org-1', 'boost-1', resume())).rejects.toThrow('Check the campaign');
    expect(provider.setAdStatus.mock.calls.map((args) => args[2])).toEqual([true, false]);
    expect(ownerAlerts.boostNotPaused).toHaveBeenCalledWith(expect.objectContaining({
      campaignId: 'c1', adAccountId: 'act_42', maxTotal: 7000,
    }));
  });

  it('keeps actionable boosts visible outside the latest 50 including the original account', async () => {
    const recent = Array.from({ length: 50 }, (_, i) => row({ id: 'failed-' + i, status: 'failed' }));
    const earlier = [live(), row({ id: 'uncertain', status: 'uncertain', campaignId: 'c2' })];
    const findMany = jest.fn().mockResolvedValueOnce(recent).mockResolvedValueOnce(earlier);
    const repo = new AdsRepository({} as any, { model: { adBoost: { findMany } } } as any, {} as any, {} as any);
    const rows = await repo.boosts('org-1', 'int-1', 50);
    expect(rows).toHaveLength(52);
    expect(findMany.mock.calls[1][0].take).toBeUndefined();
    expect(findMany.mock.calls[1][0].where).toMatchObject({ organizationId: 'org-1', integrationId: 'int-1' });
    expect(boostView(rows[50])).toMatchObject({
      adAccountId: 'act_42', adsIntegrationId: 'int-1', maxTotal: 7000, canPause: true,
    });
  });

  it('batches insights for large active lists without dropping controls', async () => {
    const { service, repository, provider } = setup();
    repository.boosts.mockResolvedValue(Array.from({ length: 51 }, (_, i) =>
      live({ id: 'boost-' + i, campaignId: 'campaign-' + i, adId: 'ad-' + i })
    ));
    const view = await service.boosts('org-1', 'int-1');
    expect(view.boosts.filter((item) => item.canPause)).toHaveLength(51);
    expect(provider.adsInsights.mock.calls.map((args) => args[1].length)).toEqual([50, 1]);
  });

  it.each([
    ['0.009', 'USD'], ['1.000', 'EUR'], ['1,1', 'JPY'], ['2.00', 'KRW'],
    ['1e3', 'USD'], ['999999999999999999999', 'USD'],
  ])('refuses ambiguous or unsupported precision %s %s', (amount, currency) => {
    expect(toMinorUnits(amount, currency)).toBeNaN();
  });
});
