jest.mock('@gitroom/nestjs-libraries/integrations/integration.manager', () => ({ IntegrationManager: class {} }));
jest.mock('@gitroom/nestjs-libraries/database/prisma/integrations/integration.service', () => ({ IntegrationService: class {} }));

import {
  adsEnabled,
  AdsService,
  boostView,
} from '@gitroom/nestjs-libraries/database/prisma/ads/ads.service';
import { AdsAccessError } from '@gitroom/nestjs-libraries/integrations/social/social.integrations.interface';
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

const setup = ({ adsAvailable = true, account = {} as any } = {}) => {
  const provider = {
    adsAvailable,
    adAccounts: jest.fn().mockResolvedValue([
      { id: 'act_42', name: 'Shop', currency: 'USD', minDailyBudget: 100, active: true, ...account },
    ]),
    boostPost: jest.fn().mockResolvedValue({
      campaignId: 'c1',
      adSetId: 's1',
      creativeId: 'cr1',
      adId: 'a1',
    }),
    adsInsights: jest.fn().mockResolvedValue({}),
    setAdStatus: jest.fn().mockResolvedValue(undefined),
  };
  const integration = {
    id: 'int-1',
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
  };
  const repository = {
    links: jest.fn().mockResolvedValue([]),
    link: jest.fn().mockResolvedValue({
      integrationId: 'int-1',
      adAccountId: 'act_42',
      name: 'Shop',
      currency: 'USD',
    }),
    saveLink: jest.fn().mockImplementation(async (org: string, id: string, data: any) => ({ integrationId: id, ...data })),
    publishedPosts: jest.fn().mockResolvedValue([]),
    publishedPost: jest.fn().mockResolvedValue({ id: 'post-1', releaseId: '1001_555' }),
    boosts: jest.fn().mockResolvedValue([]),
    getBoost: jest.fn().mockResolvedValue(null),
    boostByKey: jest.fn().mockResolvedValue(null),
    openBoost: jest.fn().mockResolvedValue(null),
    claimBoost: jest.fn().mockImplementation(async (org: string, data: any) => row({ ...data, id: 'boost-1' })),
    finishBoost: jest.fn().mockImplementation(async (id: string, data: any) => row({ id, ...data })),
  };
  const integrationService = {
    getIntegrationById: jest.fn().mockResolvedValue(integration),
    getIntegrationsList: jest.fn().mockResolvedValue([integration]),
  };
  const manager = { getSocialIntegration: jest.fn().mockReturnValue(provider) };
  const service = new AdsService(repository as any, integrationService as any, manager as any);
  return { service, provider, repository, integration };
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

  it('lists only channels whose provider has the ad permissions requested', async () => {
    expect(await setup().service.channels('org-1')).toEqual([
      expect.objectContaining({ id: 'int-1', adAccount: null }),
    ]);
    expect(await setup({ adsAvailable: false }).service.channels('org-1')).toEqual([]);
  });

  it('saves only an active ad account of the connected user', async () => {
    const { service, repository } = setup();
    await expect(service.selectAccount('org-1', 'int-1', 'act_99')).rejects.toThrow('not found');
    await service.selectAccount('org-1', 'int-1', 'act_42');
    expect(repository.saveLink).toHaveBeenCalledWith('org-1', 'int-1', {
      adAccountId: 'act_42',
      name: 'Shop',
      currency: 'USD',
    });
    const inactive = setup({ account: { active: false } });
    await expect(inactive.service.selectAccount('org-1', 'int-1', 'act_42')).rejects.toThrow(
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
    expect(repository.claimBoost).toHaveBeenCalledWith(
      'org-1',
      expect.objectContaining({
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
    expect(created).toMatchObject({ status: 'created' });
  });

  it('returns the first boost for a double click instead of creating a second one', async () => {
    const { service, provider, repository } = setup();
    repository.boostByKey.mockResolvedValue(row({ status: 'created', campaignId: 'c1' }));
    const again = await service.boost('org-1', 'user-1', 'int-1', body() as any);
    expect(again).toMatchObject({ id: 'boost-1', status: 'created' });
    expect(provider.boostPost).not.toHaveBeenCalled();
    expect(repository.claimBoost).not.toHaveBeenCalled();

    // two requests racing past the lookup: the unique key lets one through
    const race = setup();
    race.repository.claimBoost.mockResolvedValue(null);
    race.repository.boostByKey
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(row());
    await race.service.boost('org-1', 'user-1', 'int-1', body() as any);
    expect(race.provider.boostPost).not.toHaveBeenCalled();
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
    ['a political ad', body({ specialAdCategories: ['politics'] }), 'Ads Manager'],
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

  it('refuses a post that is not published, or already has a boost running', async () => {
    const unpublished = setup();
    unpublished.repository.publishedPost.mockResolvedValue(null);
    await expect(
      unpublished.service.boost('org-1', 'user-1', 'int-1', body() as any)
    ).rejects.toThrow('published');

    const running = setup();
    running.repository.openBoost.mockResolvedValue({ id: 'b0', status: 'created', endTime: new Date(now + 1000) });
    await expect(running.service.boost('org-1', 'user-1', 'int-1', body() as any)).rejects.toMatchObject({
      status: 409,
    });
    expect(running.provider.boostPost).not.toHaveBeenCalled();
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
    expect(degraded.boosts[0]).toMatchObject({ status: 'unknown', spend: null });
  });

  it('shows an ended boost as completed and a stuck creation as failed', () => {
    const ended = row({
      status: 'created',
      campaignId: 'c1',
      endTime: new Date(now - 1000),
    });
    expect(
      boostView(ended as any, { status: 'active', spend: 70, impressions: 1, reach: 1, clicks: 0 }, now).status
    ).toBe('completed');
    expect(boostView(row({ createdAt: new Date(now - 11 * 60000) }) as any, undefined, now).status).toBe(
      'failed'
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
    expect(formatMinor(7000, 'USD')).toBe('$70.00');
    expect(formatMinor(1500, 'JPY')).toBe('¥1,500');
  });
});
