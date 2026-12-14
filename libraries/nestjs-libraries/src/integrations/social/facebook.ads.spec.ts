import 'reflect-metadata';
import { FacebookProvider } from '@gitroom/nestjs-libraries/integrations/social/facebook.provider';
import { AdsAccessError } from '@gitroom/nestjs-libraries/integrations/social/social.integrations.interface';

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

const boost = {
  reference: 'boost-1',
  adAccountId: 'act_42',
  postId: '1001_555',
  objective: 'engagement' as const,
  totalBudget: 7000,
  startTime: new Date('2026-12-14T10:00:00Z'),
  endTime: new Date('2026-12-21T10:00:00Z'),
  countries: ['US', 'CA'],
  specialAdCategories: [] as any[],
};

describe('FacebookProvider ads (PD_FF_ADS)', () => {
  const original = process.env;
  afterEach(() => {
    process.env = original;
    jest.restoreAllMocks();
  });

  it('never requests the ad permissions unless the optional-scope env lists them', () => {
    process.env = { ...original };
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
    // a user who declines the ad permissions still connects for publishing
    expect(
      ads.checkScopes(ads.scopes, 'pages_show_list,pages_manage_posts,pages_read_engagement')
    ).toBe(true);
  });

  it('lists the ad accounts with the user token once the ad permissions are granted', async () => {
    const { calls } = graph(({ url }) =>
      url.includes('/me/permissions')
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
                { id: 'act_42', name: 'Shop', currency: 'USD', account_status: 1, min_daily_budget: 100 },
                { id: 'act_43', name: 'Old', currency: 'JPY', account_status: 2, min_daily_budget: 150 },
              ],
            },
          }
    );
    const accounts = await new FacebookProvider().adAccounts(integration);
    expect(accounts).toEqual([
      { id: 'act_42', name: 'Shop', currency: 'USD', minDailyBudget: 100, active: true },
      { id: 'act_43', name: 'Old', currency: 'JPY', minDailyBudget: 150, active: false },
    ]);
    expect(calls.every((call) => call.url.includes('access_token=USER-TOKEN'))).toBe(true);
    expect(calls.some((call) => call.url.includes('PAGE-TOKEN'))).toBe(false);
  });

  it('asks for a reconnect when the ad permissions were declined', async () => {
    graph(() => ({
      json: { data: [{ permission: 'ads_management', status: 'declined' }] },
    }));
    await expect(new FacebookProvider().adAccounts(integration)).rejects.toBeInstanceOf(
      AdsAccessError
    );
  });

  it('asks for a reconnect when the user token expired, without touching the channel', async () => {
    graph(() => ({
      status: 400,
      json: { error: { code: 190, message: 'Error validating access token' } },
    }));
    await expect(new FacebookProvider().adAccounts(integration)).rejects.toBeInstanceOf(
      AdsAccessError
    );
    await expect(
      new FacebookProvider().adAccounts({ ...integration, refreshToken: null })
    ).rejects.toBeInstanceOf(AdsAccessError);
  });

  it('creates a paused campaign, a lifetime-budget ad set, the creative and the ad, then turns it on', async () => {
    let id = 0;
    const { calls } = graph(() => ({ json: { id: `obj-${++id}`, success: true } }));
    const result = await new FacebookProvider().boostPost(integration, boost);
    expect(result).toEqual({
      campaignId: 'obj-1',
      adSetId: 'obj-2',
      creativeId: 'obj-3',
      adId: 'obj-4',
    });
    expect(calls.map((call) => `${call.method} ${new URL(call.url).pathname}`)).toEqual([
      'POST /v25.0/act_42/campaigns',
      'POST /v25.0/act_42/adsets',
      'POST /v25.0/act_42/adcreatives',
      'POST /v25.0/act_42/ads',
      'POST /v25.0/obj-1',
    ]);
    const [campaign, adSet, creative, ad, activate] = calls.map((call) => call.body);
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
        targeting_automation: { advantage_audience: 0 },
      },
    });
    expect(adSet.daily_budget).toBeUndefined();
    expect(creative).toMatchObject({ object_story_id: '1001_555' });
    expect(ad).toMatchObject({ adset_id: 'obj-2', creative: { creative_id: 'obj-3' } });
    expect(activate).toMatchObject({ status: 'ACTIVE' });
  });

  it('declares special ad categories with the targeted countries', async () => {
    let id = 0;
    const { calls } = graph(() => ({ json: { id: `obj-${++id}` } }));
    await new FacebookProvider().boostPost(integration, {
      ...boost,
      objective: 'awareness',
      specialAdCategories: ['housing', 'financial'],
    });
    expect(calls[0].body).toMatchObject({
      objective: 'OUTCOME_AWARENESS',
      special_ad_categories: ['HOUSING', 'FINANCIAL_PRODUCTS_SERVICES'],
      special_ad_category_country: ['US', 'CA'],
    });
    expect(calls[1].body).toMatchObject({
      optimization_goal: 'REACH',
      promoted_object: { page_id: '1001' },
    });
  });

  it('refuses political ads before any call', async () => {
    const { calls } = graph(() => ({ json: {} }));
    await expect(
      new FacebookProvider().boostPost(integration, {
        ...boost,
        specialAdCategories: ['politics'],
      })
    ).rejects.toThrow(/Ads Manager/);
    expect(calls).toEqual([]);
  });

  it('deletes the campaign when a later step fails, so nothing is left to spend', async () => {
    const { calls } = graph(({ url, method }) => {
      if (url.includes('/adcreatives')) {
        return {
          status: 400,
          json: { error: { code: 100, message: 'Invalid', error_user_msg: 'This post can not be promoted' } },
        };
      }
      return { json: { id: url.includes('/campaigns') ? 'camp-1' : 'set-1', method } };
    });
    await expect(new FacebookProvider().boostPost(integration, boost)).rejects.toThrow(
      'This post can not be promoted'
    );
    const last = calls[calls.length - 1];
    expect(new URL(last.url).pathname).toBe('/v25.0/camp-1');
    expect(last.body).toMatchObject({ status: 'DELETED' });
    // the ad was never created and the campaign never turned on
    expect(calls.some((call) => call.url.includes('/ads?') || call.url.endsWith('/ads'))).toBe(false);
    expect(calls.some((call) => call.body?.status === 'ACTIVE' && call.url.endsWith('/camp-1'))).toBe(false);
  });

  it('promotes a video by its feed post and never a post of another page', async () => {
    let id = 0;
    const { calls } = graph(({ url }) =>
      url.includes('fields=post_id') ? { json: { post_id: '777' } } : { json: { id: `obj-${++id}` } }
    );
    await new FacebookProvider().boostPost(integration, { ...boost, postId: '9999' });
    expect(calls.find((call) => call.url.includes('/adcreatives'))!.body).toMatchObject({
      object_story_id: '1001_777',
    });

    const other = graph(() => ({ json: { id: 'x' } }));
    await expect(
      new FacebookProvider().boostPost(integration, { ...boost, postId: '2002_1' })
    ).rejects.toThrow('not published by the channel');
    expect(other.calls).toEqual([]);
  });

  it('reads status and results of each boost', async () => {
    graph(({ url }) =>
      url.includes('/insights')
        ? {
            json: {
              data: [
                { campaign_id: 'c1', spend: '12.34', impressions: '1000', reach: '800', clicks: '25' },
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
    const result = await new FacebookProvider().adsInsights(integration, [
      { adAccountId: 'act_42', campaignId: 'c1', adId: 'ad1' },
      { adAccountId: 'act_42', campaignId: 'c2', adId: 'ad2' },
    ]);
    expect(result).toEqual({
      c1: { status: 'active', spend: 12.34, impressions: 1000, reach: 800, clicks: 25 },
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

  it('pauses and resumes the campaign', async () => {
    const { calls } = graph(() => ({ json: { success: true } }));
    const p = new FacebookProvider();
    const ref = { adAccountId: 'act_42', campaignId: 'c1', adId: 'ad1' };
    await p.setAdStatus(integration, ref, false);
    await p.setAdStatus(integration, ref, true);
    expect(calls.map((call) => [new URL(call.url).pathname, call.body.status])).toEqual([
      ['/v25.0/c1', 'PAUSED'],
      ['/v25.0/c1', 'ACTIVE'],
    ]);
  });
});
