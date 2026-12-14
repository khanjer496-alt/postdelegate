jest.mock('@gitroom/nestjs-libraries/integrations/integration.manager', () => ({ IntegrationManager: class {} }));
jest.mock('@gitroom/nestjs-libraries/database/prisma/integrations/integration.service', () => ({ IntegrationService: class {} }));

import {
  adsEnabled,
  AdsService,
  boostView,
} from '@gitroom/nestjs-libraries/database/prisma/ads/ads.service';
import {
  AdsAccessError,
  BoostPartialError,
} from '@gitroom/nestjs-libraries/integrations/social/social.integrations.interface';
import { formatMinor, toMinorUnits } from '@gitroom/helpers/utils/ad.budget';

const now = new Date('2026-12-14T10:00:00.000Z').getTime();
beforeEach(() => {
  jest.spyOn(Date, 'now').mockReturnValue(now);
});
afterEach(() => {
  jest.restoreAllMocks();
});

const body = (over: any = {}) => ({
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
      { id: 'act_42', name: 'Shop', currency: 'USD', minDailyBudget: 100, active: true, ...account },
    ]),
    checkBoostOwner: jest.fn().mockResolvedValue(undefined),
    boostPost: jest.fn().mockResolvedValue({
      campaignId: 'c1',
      adSetId: 's1',
      creativeId: 'cr1',
      adId: 'a1',
    }),
    adsInsights: jest.fn().mockResolvedValue({}),
    setAdStatus: jest.fn().mockResolvedValue(undefined),
  };
  const instagramProvider = { adsNetwork: 'instagram' };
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
    link: jest.fn().mockImplementation(async (org: string, integrationId: string) => ({
      integrationId,
      adsIntegrationId: 'int-1',
      adAccountId: 'act_42',
      name: 'Shop',
      currency: 'USD',
    })),
    saveLink: jest.fn().mockImplementation(async (org: string, id: string, data: any) => ({ integrationId: id, ...data })),
    publishedPosts: jest.fn().mockResolvedValue([]),
    publishedPost: jest.fn().mockResolvedValue({ id: 'post-1', releaseId: '1001_555' }),
    boosts: jest.fn().mockResolvedValue([]),
    getBoost: jest.fn().mockResolvedValue(null),
    boostByKey: jest.fn().mockResolvedValue(null),
    releaseSlot: jest.fn().mockResolvedValue({ count: 0 }),
    claimBoost: jest.fn().mockImplementation(async (org: string, data: any) => row({ ...data, id: 'boost-1' })),
    finishBoost: jest.fn().mockImplementation(async (id: string, data: any) => row({ id, ...data })),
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
  const service = new AdsService(repository as any, integrationService as any, manager as any);
  return { service, provider: facebook, repository, page, ig };
};

describe('AdsService (PD_FF_ADS)', () => {
  it('is off unless PD_FF_ADS is on or optin', () => {
    const original = process.env.PD_FF_ADS;
    delete process.env.PD_FF_ADS;
    expect(adsEnabled()).toBe(false);
    process.env.PD_FF_ADS = ' ON ';
    expect(adsEnabled()).toBe(true);
    process.env.PD_FF_ADS = 'off';
    expect(adsEnabled()).toBe(false);
    process.env.PD_FF_ADS = original;
  });

  it('lists the channels an ads connection can boost, with their objectives', async () => {
    expect(await setup().service.channels('org-1')).toEqual([
      expect.objectContaining({ id: 'int-1', objectives: ['engagement', 'traffic', 'awareness'], adAccount: null }),
      expect.objectContaining({ id: 'ig-1', objectives: ['engagement', 'awareness'], adAccount: null }),
    ]);
    expect((await setup({ instagram: false }).service.channels('org-1')).map((c: any) => c.id)).toEqual([
      'int-1',
    ]);
    // without the ad permissions requested nothing can be boosted
    expect(await setup({ adsAvailable: false }).service.channels('org-1')).toEqual([]);
  });

  it('lists Instagram ad accounts through the Facebook connection after checking the link', async () => {
    const { service, provider } = setup();
    const accounts = await service.accounts('org-1', 'ig-1');
    expect(provider.checkBoostOwner).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'int-1' }),
      { network: 'instagram', ownerId: '3003' }
    );
    expect(accounts).toEqual([
      expect.objectContaining({ id: 'act_42', adsIntegrationId: 'int-1', connection: 'My Page' }),
    ]);

    provider.checkBoostOwner.mockRejectedValue(new Error('Link the Instagram account to a Facebook Page'));
    await expect(service.accounts('org-1', 'ig-1')).rejects.toThrow('Link the Instagram account');
  });

  it('saves only an active ad account of the chosen ads connection', async () => {
    const { service, repository } = setup();
    await expect(service.selectAccount('org-1', 'ig-1', 'int-1', 'act_99')).rejects.toThrow('not found');
    await expect(service.selectAccount('org-1', 'ig-1', 'other', 'act_42')).rejects.toThrow('not found');
    await service.selectAccount('org-1', 'ig-1', 'int-1', 'act_42');
    expect(repository.saveLink).toHaveBeenCalledWith('org-1', 'ig-1', {
      adsIntegrationId: 'int-1',
      adAccountId: 'act_42',
      name: 'Shop',
      currency: 'USD',
    });
    const inactive = setup({ account: { active: false } });
    await expect(inactive.service.selectAccount('org-1', 'int-1', 'int-1', 'act_42')).rejects.toThrow(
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
      })
    );
    expect(repository.finishBoost).toHaveBeenCalledWith('boost-1', {
      status: 'created',
      campaignId: 'c1',
      adSetId: 's1',
      creativeId: 'cr1',
      adId: 'a1',
    });
    expect(created).toMatchObject({ id: 'boost-1', canPause: true });
  });

  it('boosts an Instagram post through the Facebook connection the account was picked from', async () => {
    const { service, provider, repository } = setup();
    repository.publishedPost.mockResolvedValue({ id: 'post-1', releaseId: '18000' });
    await service.boost('org-1', 'user-1', 'ig-1', body() as any);
    expect(provider.boostPost).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'int-1' }),
      expect.objectContaining({ network: 'instagram', ownerId: '3003', postId: '18000' })
    );
    await expect(
      service.boost('org-1', 'user-1', 'ig-1', body({ objective: 'traffic', idempotencyKey: 'a'.repeat(20) }) as any)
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
    repository.finishBoost.mockRejectedValue(new Error('database down'));
    await expect(service.boost('org-1', 'user-1', 'int-1', body() as any)).rejects.toThrow(
      'created, but PostDelegate could not save it'
    );
    expect(repository.finishBoost).toHaveBeenCalledTimes(1);
    expect(repository.finishBoost.mock.calls[0][1]).toMatchObject({ status: 'created' });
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
    const { service, provider, repository, page } = setup();
    page.refreshNeeded = true;
    repository.boosts.mockResolvedValue([row({ status: 'created', campaignId: 'c1', adId: 'a1' })]);
    await service.boosts('org-1', 'int-1');
    expect(provider.adsInsights).toHaveBeenCalled();
    repository.getBoost.mockResolvedValue(row({ status: 'created', campaignId: 'c1', adId: 'a1' }));
    await service.setStatus('org-1', 'boost-1', false);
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
    expect(await service.setStatus('org-1', 'boost-1', false)).toEqual({ active: false });
    expect(provider.setAdStatus).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'int-1' }),
      { adAccountId: 'act_42', campaignId: 'c1', adId: 'a1' },
      false
    );
    repository.getBoost.mockResolvedValue(
      row({ status: 'created', campaignId: 'c1', adId: 'a1', endTime: new Date(now - 1) })
    );
    await expect(service.setStatus('org-1', 'boost-1', true)).rejects.toThrow('ended');
    repository.getBoost.mockResolvedValue(row({ status: 'failed' }));
    await expect(service.setStatus('org-1', 'boost-1', false)).rejects.toThrow('not found');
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
