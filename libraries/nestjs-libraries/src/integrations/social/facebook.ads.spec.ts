import 'reflect-metadata';
import { FacebookProvider } from '@gitroom/nestjs-libraries/integrations/social/facebook.provider';
import {
  AdsAccessError,
  BoostPartialError,
} from '@gitroom/nestjs-libraries/integrations/social/social.integrations.interface';

// Only the Graph calls are replaced (global fetch), the ads methods run as
// is. Nothing here reaches Meta or spends money.
const integration = {
  id: 'int-1',
  internalId: '1001',
  token: 'PAGE-TOKEN',
  refreshToken: 'USER-TOKEN',
} as any;

type Call = { url: string; method: string; body: any };

const graph = (answer: (call: Call) => { status?: number; json: any }) => {
  const calls: Call[] = [];
  const spy = jest
    .spyOn(global, 'fetch')
    .mockImplementation(async (input: any, init: any = {}) => {
      const call = {
        url: String(input),
        method: init.method || 'GET',
        body: init.body ? JSON.parse(init.body) : undefined,
      };
      calls.push(call);
      const { status = 200, json } = answer(call);
      return {
        ok: status < 400,
        status,
        json: async () => json,
      } as any;
    });
  return { calls, spy };
};

// the Pages the connected user manages: 1001, linked to Instagram account 3003
const PAGES = {
  json: {
    data: [
      { id: '1001', instagram_business_account: { id: '3003' } },
      { id: '1002' },
    ],
  },
};
// the Page lookup: own Pages, business portfolios and their Pages
const isPages = (call: Call) =>
  /\/me\/accounts|\/me\/businesses|_pages\?|fields=id%2Caccess_token/.test(call.url);
const pages = (call: Call) =>
  call.url.includes('/me/accounts') ? PAGES : { json: { data: [] } };
// Marketing API calls after the Page lookup
const writes = (calls: Call[]) => calls.filter((call) => !isPages(call));

const boost = {
  reference: 'boost-1',
  adAccountId: 'act_42',
  network: 'facebook',
  ownerId: '1001',
  postId: '1001_555',
  objective: 'engagement' as const,
  totalBudget: 7000,
  startTime: new Date('2026-12-14T10:00:00Z'),
  endTime: new Date('2026-12-21T10:00:00Z'),
  countries: ['US', 'CA'],
  specialAdCategories: [] as any[],
  deadline: Date.now() + 10 * 60 * 1000,
};

const ADS_ENV = 'business_management ads_management ads_read pages_manage_ads instagram_basic';

describe('FacebookProvider ads (PD_FF_ADS)', () => {
  const original = process.env;
  let provider: FacebookProvider;
  beforeEach(() => {
    process.env = { ...original, FACEBOOK_OPTIONAL_SCOPES: ADS_ENV };
    provider = new FacebookProvider();
  });
  afterEach(() => {
    process.env = original;
    jest.restoreAllMocks();
  });

  it('never requests the ad permissions unless the optional-scope env lists them', () => {
    expect(provider.boostsNetworks).toEqual({
      facebook: ['engagement', 'traffic', 'awareness'],
      instagram: ['engagement', 'awareness'],
    });
    delete process.env.FACEBOOK_OPTIONAL_SCOPES;
    const p = new FacebookProvider();
    expect(p.scopes).toEqual([
      'pages_show_list',
      'pages_manage_posts',
      'pages_read_engagement',
    ]);
    expect(p.adsAvailable).toBe(false);

    process.env.FACEBOOK_OPTIONAL_SCOPES = 'ads_management,ads_read';
    expect(new FacebookProvider().adsAvailable).toBe(false);

    process.env.FACEBOOK_OPTIONAL_SCOPES = 'ads_management ads_read pages_manage_ads';
    const ads = new FacebookProvider();
    expect(ads.adsAvailable).toBe(true);
    expect(ads.scopes).toEqual([
      'pages_show_list',
      'pages_manage_posts',
      'pages_read_engagement',
      'ads_management',
      'ads_read',
      'pages_manage_ads',
    ]);
    // Instagram posts only once instagram_basic is requested too
    expect(Object.keys(ads.boostsNetworks)).toEqual(['facebook']);
    // a user who declines the ad permissions still connects for publishing
    expect(
      ads.checkScopes(ads.scopes, 'pages_show_list,pages_manage_posts,pages_read_engagement')
    ).toBe(true);
  });

  it('lists the ad accounts with the user token once the ad permissions are granted', async () => {
    const { calls } = graph(({ url }) =>
      url.includes('/me?')
        ? { json: { name: 'Ana Admin' } }
        : url.includes('/me/permissions')
        ? {
            json: {
              data: ['ads_management', 'ads_read', 'pages_manage_ads'].map(
                (permission) => ({ permission, status: 'granted' })
              ),
            },
          }
        : {
            json: {
              data: [
                {
                  id: 'act_42', name: 'Shop', currency: 'USD', account_status: 1, min_daily_budget: 100,
                  business_name: 'Shop LLC', default_dsa_beneficiary: 'Shop LLC', default_dsa_payor: 'Shop LLC',
                },
                { id: 'act_43', name: 'Old', currency: 'JPY', account_status: 2, min_daily_budget: 150 },
              ],
            },
          }
    );
    const accounts = await provider.adAccounts(integration);
    expect(accounts).toEqual([
      {
        id: 'act_42', name: 'Shop', currency: 'USD', minDailyBudget: 100, active: true,
        owner: 'Shop LLC', beneficiary: 'Shop LLC', payor: 'Shop LLC',
      },
      {
        id: 'act_43', name: 'Old', currency: 'JPY', minDailyBudget: 150, active: false,
        owner: 'Ana Admin (personal)', beneficiary: undefined, payor: undefined,
      },
    ]);
    expect(calls.every((call) => call.url.includes('access_token=USER-TOKEN'))).toBe(true);
    expect(calls.some((call) => call.url.includes('PAGE-TOKEN'))).toBe(false);
  });

  it('asks for a reconnect when the ad permissions were declined', async () => {
    graph(() => ({
      json: { data: [{ permission: 'ads_management', status: 'declined' }] },
    }));
    await expect(provider.adAccounts(integration)).rejects.toBeInstanceOf(AdsAccessError);
  });

  it('asks for a reconnect when the user token expired, without touching the channel', async () => {
    graph(() => ({
      status: 400,
      json: { error: { code: 190, message: 'Error validating access token' } },
    }));
    await expect(provider.adAccounts(integration)).rejects.toBeInstanceOf(AdsAccessError);
    await expect(
      provider.adAccounts({ ...integration, refreshToken: null })
    ).rejects.toBeInstanceOf(AdsAccessError);
  });

  it('creates a paused campaign, a lifetime-budget ad set, the creative and the ad, and never turns it on', async () => {
    let id = 0;
    const { calls } = graph((call) =>
      isPages(call) ? pages(call) : { json: { id: `obj-${++id}`, success: true } }
    );
    const saved: string[] = [];
    const result = await provider.boostPost(integration, {
      ...boost,
      onCampaign: async (campaignId) => {
        saved.push(campaignId);
        // saved before anything else was created
        expect(writes(calls)).toHaveLength(1);
      },
    });
    expect(saved).toEqual(['obj-1']);
    expect(result).toEqual({
      campaignId: 'obj-1',
      adSetId: 'obj-2',
      creativeId: 'obj-3',
      adId: 'obj-4',
    });
    expect(writes(calls).map((call) => `${call.method} ${new URL(call.url).pathname}`)).toEqual([
      'POST /v25.0/act_42/campaigns',
      'POST /v25.0/act_42/adsets',
      'POST /v25.0/act_42/adcreatives',
      'POST /v25.0/act_42/ads',
    ]);
    const [campaign, adSet, creative, ad] = writes(calls).map((call) => call.body);
    expect(campaign).toMatchObject({
      objective: 'OUTCOME_ENGAGEMENT',
      status: 'PAUSED',
      special_ad_categories: [],
      is_adset_budget_sharing_enabled: false,
      access_token: 'USER-TOKEN',
    });
    expect(campaign.special_ad_category_country).toBeUndefined();
    expect(adSet).toMatchObject({
      campaign_id: 'obj-1',
      lifetime_budget: 7000,
      start_time: '2026-12-14T10:00:00.000Z',
      end_time: '2026-12-21T10:00:00.000Z',
      billing_event: 'IMPRESSIONS',
      optimization_goal: 'POST_ENGAGEMENT',
      destination_type: 'ON_POST',
      targeting: {
        geo_locations: { countries: ['US', 'CA'] },
        publisher_platforms: ['facebook'],
        targeting_automation: { advantage_audience: 0 },
      },
    });
    expect(adSet.daily_budget).toBeUndefined();
    expect(creative).toMatchObject({ object_story_id: '1001_555' });
    expect(ad).toMatchObject({ adset_id: 'obj-2', creative: { creative_id: 'obj-3' } });
    // the campaign stays paused: the caller turns it on once the ids are saved
    expect(writes(calls).some((call) => call.url.endsWith('/obj-1'))).toBe(false);
  });

  it('deletes the campaign when its id can not be saved', async () => {
    let id = 0;
    const { calls } = graph((call) =>
      isPages(call) ? pages(call) : call.body?.status === 'DELETED'
        ? { json: { success: true } }
        : { json: { id: `obj-${++id}` } }
    );
    await expect(
      provider.boostPost(integration, {
        ...boost,
        onCampaign: async () => {
          throw new Error('database down');
        },
      })
    ).rejects.toThrow('database down');
    expect(writes(calls).map((call) => [new URL(call.url).pathname, call.body.status])).toEqual([
      ['/v25.0/act_42/campaigns', 'PAUSED'],
      ['/v25.0/obj-1', 'DELETED'],
    ]);
  });

  it('names who benefits and who pays for ads shown in the EU, and refuses them without', async () => {
    const refused = graph((call) => (isPages(call) ? pages(call) : { json: { id: 'x' } }));
    await expect(
      provider.boostPost(integration, { ...boost, countries: ['US', 'DE'] })
    ).rejects.toThrow(/EU/);
    expect(refused.calls).toEqual([]);
    jest.restoreAllMocks();

    let id = 0;
    const { calls } = graph((call) => (isPages(call) ? pages(call) : { json: { id: `obj-${++id}` } }));
    await provider.boostPost(integration, {
      ...boost,
      countries: ['DE'],
      beneficiary: 'Shop LLC',
      payor: 'Shop LLC',
    });
    expect(writes(calls)[1].body).toMatchObject({ dsa_beneficiary: 'Shop LLC', dsa_payor: 'Shop LLC' });

    // outside the EU nothing is sent
    jest.restoreAllMocks();
    const us = graph((call) => (isPages(call) ? pages(call) : { json: { id: 'y' } }));
    await provider.boostPost(integration, { ...boost, beneficiary: 'Shop LLC', payor: 'Shop LLC' });
    expect(writes(us.calls)[1].body.dsa_beneficiary).toBeUndefined();
  });

  it('never calls the platform past the deadline', async () => {
    const { calls } = graph(() => PAGES);
    await expect(
      provider.boostPost(integration, { ...boost, deadline: Date.now() - 1 })
    ).rejects.toThrow('too long');
    expect(calls).toEqual([]);
  });

  it('checks a Page of the user\'s business portfolios directly, without walking them', async () => {
    let id = 0;
    const { calls } = graph((call) =>
      call.url.includes('/me/accounts')
        ? { json: { data: [] } }
        : call.url.includes('/7007?fields=id%2Caccess_token')
        ? // Meta gives the Page's token only to a user who can manage it
          { json: { id: '7007', access_token: 'page-token' } }
        : { json: { id: `obj-${++id}` } }
    );
    await provider.boostPost(integration, { ...boost, ownerId: '7007', postId: '7007_1' });
    expect(calls.some((call) => call.url.includes('/me/businesses'))).toBe(false);
    expect(calls.find((call) => call.url.includes('/adcreatives'))!.body).toMatchObject({
      object_story_id: '7007_1',
    });
    // the Page token is never sent anywhere
    expect(JSON.stringify(calls.filter((call) => call.method === 'POST'))).not.toContain('page-token');
  });

  it('finds the business Page an Instagram account is linked to, stopping at the first match', async () => {
    let id = 0;
    const { calls } = graph((call) =>
      call.url.includes('/me/accounts')
        ? { json: { data: [] } }
        : call.url.includes('/me/businesses')
        ? { json: { data: [{ id: 'b1' }, { id: 'b2' }] } }
        : call.url.includes('/b1/owned_pages')
        ? { json: { data: [{ id: '7007', instagram_business_account: { id: '3003' } }] } }
        : call.url.includes('_pages')
        ? { json: { data: [] } }
        : call.url.includes('fields=id%2Cmedia_type')
        ? { json: { id: '18000', media_type: 'IMAGE' } }
        : { json: { id: `obj-${++id}` } }
    );
    await provider.boostPost(integration, { ...boost, network: 'instagram', ownerId: '3003', postId: '18000' });
    expect(calls.find((call) => call.url.includes('/adcreatives'))!.body).toMatchObject({ object_id: '7007' });
    expect(calls.some((call) => /\/b1\/client_pages|\/b2\//.test(call.url))).toBe(false);
  });

  it('refuses before creating anything when less than a full call is left', async () => {
    const { calls } = graph((call) => (isPages(call) ? pages(call) : { json: { id: 'obj' } }));
    await expect(
      provider.boostPost(integration, { ...boost, deadline: Date.now() + 15000 })
    ).rejects.toThrow('too long');
    expect(calls.filter((call) => call.method === 'POST')).toEqual([]);
  });

  it('keeps a pause within the deadline it is given', async () => {
    const { calls } = graph(() => ({ json: { success: true } }));
    const ref = { adAccountId: 'act_42', campaignId: 'c1', adId: 'a1' };
    await expect(provider.setAdStatus(integration, ref, false, Date.now() - 1)).rejects.toThrow('too long');
    expect(calls).toEqual([]);
    await provider.setAdStatus(integration, ref, false, Date.now() + 5000);
    expect(calls[0].body).toMatchObject({ status: 'PAUSED' });
  });

  it('stops a boost by deleting its campaign, or pausing it when that fails', async () => {
    const ref = { adAccountId: 'act_42', campaignId: 'c1', adId: 'a1' };
    graph(() => ({ json: { success: true } }));
    await expect(provider.stopBoost(integration, ref)).resolves.toBe('deleted');
    jest.restoreAllMocks();
    graph((call) =>
      call.body.status === 'DELETED' ? { status: 500, json: { error: { code: 1, message: 'x' } } } : { json: { success: true } }
    );
    await expect(provider.stopBoost(integration, ref)).resolves.toBe('paused');
    jest.restoreAllMocks();
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    graph(() => ({ status: 500, json: { error: { code: 1, message: 'down' } } }));
    await expect(provider.stopBoost(integration, ref)).rejects.toThrow('did not stop');
  });

  it('offers only the objectives a Facebook post allows', () => {
    expect(provider.boostObjectives({ releaseId: '1_2', content: 'Hello', settings: {} })).toEqual([
      'engagement',
      'awareness',
    ]);
    expect(
      provider.boostObjectives({ releaseId: '1_2', content: 'See https://shop.example', settings: {} })
    ).toEqual(['engagement', 'traffic', 'awareness']);
    expect(provider.boostObjectives({ releaseId: '1', content: '', settings: { post_type: 'story' } })).toEqual([]);
  });

  it('declares special ad categories with the targeted countries', async () => {
    let id = 0;
    const { calls } = graph((call) => (isPages(call) ? pages(call) : { json: { id: `obj-${++id}` } }));
    await provider.boostPost(integration, {
      ...boost,
      objective: 'awareness',
      specialAdCategories: ['housing', 'financial'],
    });
    const [campaign, adSet] = writes(calls);
    expect(campaign.body).toMatchObject({
      objective: 'OUTCOME_AWARENESS',
      special_ad_categories: ['HOUSING', 'FINANCIAL_PRODUCTS_SERVICES'],
      special_ad_category_country: ['US', 'CA'],
    });
    expect(adSet.body).toMatchObject({
      optimization_goal: 'REACH',
      promoted_object: { page_id: '1001' },
    });
  });

  it('refuses political ads before any call', async () => {
    const { calls } = graph(() => ({ json: {} }));
    await expect(
      provider.boostPost(integration, { ...boost, specialAdCategories: ['politics'] })
    ).rejects.toThrow(/Ads Manager/);
    expect(calls).toEqual([]);
  });

  it('deletes the campaign when a later step fails, so nothing is left to spend', async () => {
    const { calls } = graph((call) => {
      if (isPages(call)) return pages(call);
      if (call.url.includes('/adcreatives')) {
        return {
          status: 400,
          json: { error: { code: 100, message: 'Invalid', error_user_msg: 'This post can not be promoted' } },
        };
      }
      if (call.url.endsWith('/camp-1')) return { json: { success: true } };
      return { json: { id: call.url.includes('/campaigns') ? 'camp-1' : 'set-1' } };
    });
    await expect(provider.boostPost(integration, boost)).rejects.toThrow(
      'This post can not be promoted'
    );
    const last = calls[calls.length - 1];
    expect(new URL(last.url).pathname).toBe('/v25.0/camp-1');
    expect(last.body).toMatchObject({ status: 'DELETED' });
    // the ad was never created and the campaign never turned on
    expect(calls.some((call) => new URL(call.url).pathname.endsWith('/ads'))).toBe(false);
    expect(calls.some((call) => call.body?.status === 'ACTIVE' && call.url.endsWith('/camp-1'))).toBe(false);
  });

  it('pauses the campaign when it can not be deleted, and says so when it can not be stopped', async () => {
    const failing = (statuses: string[]) =>
      graph((call) => {
        if (isPages(call)) return pages(call);
        if (call.url.includes('/ads') && !call.url.includes('/adsets')) {
          return { status: 500, json: { error: { code: 1, message: 'Timeout' } } };
        }
        if (call.url.endsWith('/camp-1') && statuses.includes(call.body?.status)) {
          return { status: 500, json: { error: { code: 2, message: 'Down' } } };
        }
        if (call.url.endsWith('/camp-1')) return { json: { success: true } };
        return { json: { id: call.url.includes('/campaigns') ? 'camp-1' : 'obj' } };
      });

    const paused = failing(['DELETED']);
    await expect(provider.boostPost(integration, boost)).rejects.toThrow('Timeout');
    expect(paused.calls.slice(-2).map((call) => call.body.status)).toEqual(['DELETED', 'PAUSED']);
    jest.restoreAllMocks();

    failing(['DELETED', 'PAUSED']);
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const error = await provider.boostPost(integration, boost).catch((err) => err);
    expect(error).toBeInstanceOf(BoostPartialError);
    expect(error.campaignId).toBe('camp-1');
    expect(error.message).toMatch(/Ads Manager/);
  });

  it('promotes a video by its feed post and never a post of another page', async () => {
    let id = 0;
    const { calls } = graph((call) =>
      isPages(call)
        ? pages(call)
        : call.url.includes('fields=post_id')
        ? { json: { post_id: '777' } }
        : { json: { id: `obj-${++id}` } }
    );
    await provider.boostPost(integration, { ...boost, postId: '9999' });
    expect(calls.find((call) => call.url.includes('/adcreatives'))!.body).toMatchObject({
      object_story_id: '1001_777',
    });

    const other = graph((call) => (isPages(call) ? pages(call) : { json: { id: 'x' } }));
    await expect(
      provider.boostPost(integration, { ...boost, postId: '2002_1' })
    ).rejects.toThrow('not published by the channel');
    expect(writes(other.calls)).toEqual([]);
  });

  it('refuses a Page the connected user does not manage before any campaign', async () => {
    const { calls } = graph((call) => (isPages(call) ? pages(call) : { json: { id: 'x' } }));
    await expect(
      provider.boostPost(integration, { ...boost, ownerId: '5005', postId: '5005_1' })
    ).rejects.toThrow("doesn't manage that Page");
    expect(writes(calls)).toEqual([]);
  });

  it('boosts an Instagram post from the linked Page on Instagram feed, Stories and Reels', async () => {
    let id = 0;
    const { calls } = graph((call) =>
      isPages(call)
        ? pages(call)
        : call.url.includes('fields=id%2Cmedia_type')
        ? { json: { id: '18000', media_type: 'VIDEO', media_product_type: 'REELS' } }
        : { json: { id: `obj-${++id}` } }
    );
    await provider.boostPost(integration, {
      ...boost,
      network: 'instagram',
      ownerId: '3003',
      postId: '18000',
    });
    const created = calls.filter((call) => call.method === 'POST');
    expect(created[1].body.targeting).toMatchObject({
      publisher_platforms: ['instagram'],
      instagram_positions: ['stream', 'story', 'reels'],
    });
    expect(created[2].body).toEqual({
      name: 'PostDelegate boost boost-1',
      object_id: '1001',
      instagram_user_id: '3003',
      source_instagram_media_id: '18000',
      access_token: 'USER-TOKEN',
    });
  });

  it('says what to link when the Instagram account has no Page of the connected user', async () => {
    const { calls } = graph((call) => (isPages(call) ? pages(call) : { json: { id: 'x' } }));
    await expect(
      provider.checkBoostOwner(integration, { network: 'instagram', ownerId: '9009' })
    ).rejects.toThrow(/link the Instagram account to a Facebook Page/);
    await expect(
      provider.boostPost(integration, { ...boost, network: 'instagram', ownerId: '9009', postId: '1' })
    ).rejects.toThrow(/link the Instagram account/);
    expect(writes(calls)).toEqual([]);
    await expect(
      provider.checkBoostOwner(integration, { network: 'instagram', ownerId: '3003' })
    ).resolves.toBeUndefined();
  });

  it('refuses Instagram traffic boosts and Instagram without instagram_basic', async () => {
    const { calls } = graph(() => PAGES);
    await expect(
      provider.boostPost(integration, { ...boost, network: 'instagram', ownerId: '3003', objective: 'traffic' })
    ).rejects.toThrow('not available');
    process.env.FACEBOOK_OPTIONAL_SCOPES = 'ads_management ads_read pages_manage_ads';
    await expect(
      new FacebookProvider().checkBoostOwner(integration, { network: 'instagram', ownerId: '3003' })
    ).rejects.toThrow('can not boost');
    expect(calls).toEqual([]);
  });

  it('reads status and results of each boost', async () => {
    graph(({ url }) =>
      url.includes('/insights')
        ? {
            json: {
              data: [
                { campaign_id: 'c1', account_currency: 'USD', spend: '12.34', impressions: '1000', reach: '800', clicks: '25' },
              ],
            },
          }
        : {
            json: {
              ad1: { effective_status: 'ACTIVE' },
              ad2: {
                effective_status: 'DISAPPROVED',
                ad_review_feedback: { global: { ADULT_CONTENT: 'Ads can not promote adult content' } },
              },
            },
          }
    );
    const result = await provider.adsInsights(integration, [
      { adAccountId: 'act_42', campaignId: 'c1', adId: 'ad1' },
      { adAccountId: 'act_42', campaignId: 'c2', adId: 'ad2' },
    ]);
    expect(result).toEqual({
      // spend in cents, like the budgets
      c1: { status: 'active', spend: 1234, impressions: 1000, reach: 800, clicks: 25 },
      c2: {
        status: 'rejected',
        reviewFeedback: 'Ads can not promote adult content',
        spend: 0,
        impressions: 0,
        reach: 0,
        clicks: 0,
      },
    });
  });

  it.each([{}, { success: false }, { success: 'true' }])(
    'rejects an unconfirmed campaign update %j',
    async (json) => {
      graph(() => ({ json }));
      const ref = { campaignId: 'camp-1', adId: 'id', adAccountId: 'act_42' };
      await expect(provider.setAdStatus(integration, ref, true)).rejects.toThrow('did not confirm');
      await expect(provider.setAdStatus(integration, ref, false)).rejects.toThrow('did not confirm');
    }
  );

  it.each(['campaigns', 'adsets', 'adcreatives', 'ads'])(
    'never accepts a missing %s id or continues creating after it',
    async (path) => {
      const { calls } = graph((call) => {
        if (isPages(call)) return pages(call);
        if (call.url.endsWith('/' + path)) return { json: { id: ' ' } };
        if (call.url.endsWith('/camp-1')) return { json: { success: true } };
        return { json: { id: 'camp-1' } };
      });
      await expect(provider.boostPost(integration, boost)).rejects.toThrow('did not confirm creation');
      const failed = calls.findIndex((call) => call.url.endsWith('/' + path));
      expect(calls.slice(failed + 1).map(({ body }) => body.status)).toEqual(
        path === 'campaigns' ? [] : ['DELETED']
      );
    }
  );

  it('checks the live account, sole ad set, budget and end date before resume', async () => {
    const endTime = new Date(Date.now() + 86400000);
    const ref = { campaignId: 'c1', adSetId: 's1', adId: 'a1', adAccountId: 'act_42', maxTotal: 7000, endTime };
    const set = { id: 's1', lifetime_budget: '7000', end_time: endTime.toISOString() };
    const valid = { id: 'c1', account_id: '42', adsets: { data: [set] } };
    const { spy } = graph(() => ({ json: valid }));
    await expect(provider.checkBoostBudget(integration, ref)).resolves.toBeUndefined();
    spy.mockRestore();
    for (const changed of [
      { account_id: '43' },
      { adsets: { data: [set, set] } },
      { adsets: { data: [{ ...set, id: 's2' }] } },
      { adsets: { data: [{ ...set, lifetime_budget: '7001' }] } },
      { adsets: { data: [{ ...set, end_time: new Date(endTime.getTime() + 86400000).toISOString() }] } },
      { adsets: null },
    ]) {
      const check = graph(() => ({ json: { ...valid, ...changed } }));
      await expect(provider.checkBoostBudget(integration, ref)).rejects.toThrow('original');
      check.spy.mockRestore();
    }
  });

  it('pauses and resumes the campaign', async () => {
    const { calls } = graph(() => ({ json: { success: true } }));
    const ref = { adAccountId: 'act_42', campaignId: 'c1', adId: 'ad1' };
    await provider.setAdStatus(integration, ref, false);
    await provider.setAdStatus(integration, ref, true);
    expect(calls.map((call) => [new URL(call.url).pathname, call.body.status])).toEqual([
      ['/v25.0/c1', 'PAUSED'],
      ['/v25.0/c1', 'ACTIVE'],
    ]);
  });
});

describe('Instagram posts boosted through Facebook (PD_FF_ADS)', () => {
  it('offers engagement and awareness for a published media, nothing for a story or a non-media release', () => {
    const { InstagramProvider } = require('@gitroom/nestjs-libraries/integrations/social/instagram.provider');
    const { InstagramStandaloneProvider } = require('@gitroom/nestjs-libraries/integrations/social/instagram.standalone.provider');
    for (const provider of [new InstagramProvider(), new InstagramStandaloneProvider()]) {
      expect(provider.adsNetwork).toBe('instagram');
      expect(provider.boostObjectives({ releaseId: '18000', content: 'https://x.y', settings: {} })).toEqual([
        'engagement',
        'awareness',
      ]);
      expect(provider.boostObjectives({ releaseId: '18000', content: '', settings: { post_type: 'story' } })).toEqual([]);
      expect(provider.boostObjectives({ releaseId: 'missing', content: '', settings: {} })).toEqual([]);
    }
  });
});

it('REVIEW – a negative reply is not confirmation of a stopped ad', async () => {
  const provider = new FacebookProvider();
  const ref = { adAccountId: 'act_42', campaignId: 'c1', adId: 'a1' };
  const { spy } = graph(() => ({ json: { success: false } }));
  try {
    await expect(provider.stopBoost(integration, ref)).rejects.toThrow();
  } finally { spy.mockRestore(); }
});
