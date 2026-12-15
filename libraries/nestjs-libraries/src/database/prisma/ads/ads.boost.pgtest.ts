// Explicit CI-only integration suite (PD_FF_ADS). Normal Jest runs do not
// match .pgtest.ts. Proves on PostgreSQL that a confirmation creates one
// boost row, and a post holds one open boost, however the requests race.
// the service's own dependencies are stand-ins: the database is real
jest.mock('@gitroom/nestjs-libraries/integrations/integration.manager', () => ({ IntegrationManager: class {} }));
jest.mock('@gitroom/nestjs-libraries/database/prisma/integrations/integration.service', () => ({ IntegrationService: class {} }));
jest.mock('@gitroom/nestjs-libraries/database/prisma/owner-alerts/owner.alerts.service', () => ({ OwnerAlertsService: class {} }));

import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'crypto';
import { AdsRepository } from './ads.repository';
import { AdsService } from './ads.service';

const url = process.env.ADS_BOOST_TEST_DATABASE_URL;
if (
  !process.env.CI ||
  !url ||
  new URL(url).searchParams.get('schema') !== 'ads_boost' ||
  new URL(url).pathname !== '/pd_security_ledger_test'
) {
  throw new Error('Requires CI and the dedicated ads_boost test schema');
}

const db = new PrismaClient({ datasources: { db: { url } } });
const repo = new AdsRepository(
  { model: db } as any,
  { model: db } as any,
  { model: db } as any,
  { model: db } as any
);
let org: string;
let integration: string;

const claim = (over: Partial<Record<string, any>> = {}) =>
  repo.claimBoost(org, {
    integrationId: integration,
    adsIntegrationId: integration,
    postId: 'post-1',
    releaseId: '1001_555',
    idempotencyKey: randomUUID(),
    adAccountId: 'act_42',
    currency: 'USD',
    objective: 'engagement',
    specialAdCategories: [],
    countries: ['US'],
    dailyBudget: 1000,
    days: 7,
    maxTotal: 7000,
    startTime: new Date(),
    endTime: new Date(Date.now() + 7 * 86400000),
    ...over,
  });

beforeAll(async () => {
  org = (await db.organization.create({ data: { name: 'Ads fixture' } })).id;
  integration = (
    await db.integration.create({
      data: {
        organizationId: org,
        internalId: `page-${randomUUID()}`,
        name: 'Page',
        providerIdentifier: 'facebook',
        type: 'social',
        token: 'fixture',
      },
    })
  ).id;
});
beforeEach(async () => {
  await db.adBoost.deleteMany({ where: { organizationId: org } });
});
afterAll(async () => {
  await db.adBoost.deleteMany({ where: { organizationId: org } });
  await db.integration.deleteMany({ where: { organizationId: org } });
  await db.organization.delete({ where: { id: org } });
  await db.$disconnect();
});

it('creates one row for the same confirmation sent twice at once', async () => {
  const key = randomUUID();
  const results = await Promise.all([
    claim({ idempotencyKey: key }),
    claim({ idempotencyKey: key }),
  ]);
  expect(results.filter((result) => typeof result === 'object')).toHaveLength(1);
  // the unique key, not the post slot, refused the second: a double click
  expect(results).toContain('duplicate');
  expect(await db.adBoost.count({ where: { organizationId: org } })).toBe(1);
});

it('keeps a post to one open boost for different confirmations racing', async () => {
  const results = await Promise.all([claim(), claim(), claim()]);
  expect(results.filter((result) => typeof result === 'object')).toHaveLength(1);
  expect(results.filter((result) => result === 'busy')).toHaveLength(2);
});

it('frees the post once its boost failed or ended, never while it may run', async () => {
  const first = await claim();
  expect(typeof first).toBe('object');
  expect(await claim()).toBe('busy');
  await repo.finishBoost((first as any).id, { status: 'failed', error: 'x' });
  const second = await claim();
  expect(typeof second).toBe('object');

  // ended: the slot is released before the next claim
  await db.adBoost.update({
    where: { id: (second as any).id },
    data: { endTime: new Date(Date.now() - 1000) },
  });
  await repo.releaseSlot(integration, 'post-1', new Date());
  expect(typeof (await claim())).toBe('object');
});

it('moves a boost to ready only from creating, and to created only from ready', async () => {
  const row = (await claim()) as any;
  // discarded meanwhile: never marked as running afterwards
  await repo.finishBoost(row.id, { status: 'failed', error: 'Discarded' });
  await expect(repo.finishBoost(row.id, { status: 'ready', campaignId: 'c' } as any)).rejects.toMatchObject({
    code: 'P2025',
  });
  await expect(repo.finishBoost(row.id, { status: 'created' })).rejects.toMatchObject({ code: 'P2025' });
  expect((await db.adBoost.findUnique({ where: { id: row.id } }))!.status).toBe('failed');

  const next = (await claim()) as any;
  await expect(repo.finishBoost(next.id, { status: 'created' })).rejects.toMatchObject({ code: 'P2025' });
  await repo.finishBoost(next.id, { status: 'ready', campaignId: 'c2' } as any);
  await repo.finishBoost(next.id, { status: 'created' });
  expect((await db.adBoost.findUnique({ where: { id: next.id } }))!.status).toBe('created');
});

it('lists the boosts that may still spend, on or through a channel', async () => {
  const live = await claim();
  await repo.saveCampaign((live as any).id, 'camp-1');
  await claim({ postId: 'post-2' }); // no campaign yet: nothing can spend
  const rows = await repo.liveBoosts(org, new Date(), [integration]);
  expect(rows.map((row) => row.campaignId)).toEqual(['camp-1']);
});

describe('pausing before a removal, through the service', () => {
  const original = process.env.PD_FF_ADS;
  // a Facebook ads connection that records every pause it is asked for
  const paused: string[] = [];
  const provider = {
    adsAvailable: true,
    boostsNetworks: { facebook: ['engagement'] },
    adAccounts: jest.fn(),
    checkBoostOwner: jest.fn(),
    boostPost: jest.fn(),
    stopBoost: jest.fn(),
    adsInsights: jest.fn(),
    setAdStatus: jest.fn(async (_: any, boost: any, active: boolean) => {
      if (!active) paused.push(boost.campaignId);
    }),
  };
  const alerts = { boostNotPaused: jest.fn(async () => undefined) };
  const service = () =>
    new AdsService(
      repo,
      {
        getIntegrationById: async (orgId: string, id: string) =>
          db.integration.findFirst({ where: { organizationId: orgId, id } }),
      } as any,
      { getSocialIntegration: () => provider } as any,
      alerts as any
    );
  const live = async (postId: string, campaignId: string, over: Record<string, any> = {}) => {
    const row = await claim({ postId, ...over });
    await repo.finishBoost((row as any).id, { status: 'ready', campaignId, adId: `ad-${campaignId}` } as any);
    await repo.finishBoost((row as any).id, { status: 'created' });
    return (row as any).id as string;
  };
  beforeAll(async () => {
    process.env.PD_FF_ADS = 'on';
    await db.integration.update({ where: { id: integration }, data: { refreshToken: 'user' } });
  });
  afterAll(() => {
    process.env.PD_FF_ADS = original;
  });
  beforeEach(() => {
    paused.length = 0;
    alerts.boostNotPaused.mockClear();
    provider.setAdStatus.mockImplementation(async (_: any, boost: any, active: boolean) => {
      if (!active) paused.push(boost.campaignId);
    });
  });

  it('pauses a boost resumed in Meta Ads Manager since PostDelegate paused it', async () => {
    const id = await live('post-r', 'camp-r');
    // the customer paused it here, then resumed it in Ads Manager
    await repo.setPaused(id, new Date());
    await service().pauseLiveBoosts(org, [integration]);
    expect(paused).toEqual(['camp-r']);
  });

  it('sends one pause per boost for an organization removal, and stops the ones still being created', async () => {
    await live('post-a', 'camp-a');
    await live('post-b', 'camp-b');
    const creating = await claim({ postId: 'post-c' }); // no campaign yet
    await service().pauseLiveBoosts(org);
    expect(paused.sort()).toEqual(['camp-a', 'camp-b']);
    // the boost request still running sees it and never turns it on
    expect(await repo.stopRequested((creating as any).id)).toBe(true);
  });

  it('pauses again on delete, reconnect, resume in Meta Ads Manager, delete again', async () => {
    const id = await live('post-d', 'camp-d');
    await service().pauseLiveBoosts(org, [integration]);
    // the channel is deleted, then connected again: the same row is back
    await db.integration.update({ where: { id: integration }, data: { deletedAt: new Date() } });
    await db.integration.update({ where: { id: integration }, data: { deletedAt: null } });
    // the customer resumes the campaign in Ads Manager: nothing here knows
    const first = (await db.adBoost.findUnique({ where: { id } }))!.stopRequestedAt!;
    await new Promise((done) => setTimeout(done, 5));
    const second = await service().pauseLiveBoosts(org, [integration]);
    expect(paused).toEqual(['camp-d', 'camp-d']);
    expect(second.paused).toBe(1);
    const after = (await db.adBoost.findUnique({ where: { id } }))!;
    expect(after.stopRequestedAt!.getTime()).toBeGreaterThan(first.getTime());
    expect(after.pausedAt).not.toBeNull();
  });

  it('retries a pause that failed at a later removal, and alerts it once', async () => {
    const other = await db.integration.create({
      data: {
        organizationId: org,
        internalId: `page-${randomUUID()}`,
        name: 'Second page',
        providerIdentifier: 'facebook',
        type: 'social',
        token: 'fixture',
        refreshToken: 'user',
      },
    });
    try {
      const failing = await live('post-f', 'camp-f');
      await live('post-o', 'camp-o', { integrationId: other.id, adsIntegrationId: other.id });
      provider.setAdStatus.mockImplementation(async (_: any, boost: any, active: boolean) => {
        if (boost.campaignId === 'camp-f') throw new Error('down');
        if (!active) paused.push(boost.campaignId);
      });
      jest.spyOn(console, 'error').mockImplementation(() => undefined);
      expect(await service().pauseLiveBoosts(org, [integration])).toMatchObject({ paused: 0, failed: ['camp-f'] });
      expect(alerts.boostNotPaused).toHaveBeenCalledTimes(1);
      expect((await db.adBoost.findUnique({ where: { id: failing } }))!.pausedAt).toBeNull();

      // the other channel's removal pauses its own boost and retries this one
      provider.setAdStatus.mockImplementation(async (_: any, boost: any, active: boolean) => {
        if (!active) paused.push(boost.campaignId);
      });
      expect(await service().pauseLiveBoosts(org, [other.id])).toMatchObject({ paused: 2, failed: [] });
      expect(paused.sort()).toEqual(['camp-f', 'camp-o']);
      expect((await db.adBoost.findUnique({ where: { id: failing } }))!.pausedAt).not.toBeNull();
      expect(alerts.boostNotPaused).toHaveBeenCalledTimes(1);

      // retried once paused: never again
      paused.length = 0;
      await service().pauseLiveBoosts(org, [other.id]);
      expect(paused).toEqual(['camp-o']);
    } finally {
      await db.adBoost.deleteMany({ where: { integrationId: other.id } });
      await db.integration.delete({ where: { id: other.id } });
    }
  });

  it('lets the boosts run again when the removal did not happen', async () => {
    const id = await live('post-x', 'camp-x');
    const earlier = await live('post-y', 'camp-y');
    const old = new Date(Date.now() - 60000);
    await db.adBoost.update({ where: { id: earlier }, data: { stopRequestedAt: old } });
    const { marker } = await service().pauseLiveBoosts(org, [integration]);
    expect((await db.adBoost.findUnique({ where: { id } }))!.stopRequestedAt).toEqual(marker);
    await service().releaseStop(org, marker);
    expect((await db.adBoost.findUnique({ where: { id } }))!.stopRequestedAt).toBeNull();
    // the removal re-marked the earlier one too: it is released with it
    expect((await db.adBoost.findUnique({ where: { id: earlier } }))!.stopRequestedAt).toBeNull();
  });

  it('keeps a boost stopped when its channel is gone, though a later removal did not happen', async () => {
    const id = await live('post-g', 'camp-g');
    await db.integration.update({ where: { id: integration }, data: { deletedAt: new Date() } });
    try {
      const { marker } = await service().pauseLiveBoosts(org, [integration]);
      await service().releaseStop(org, marker);
      expect((await db.adBoost.findUnique({ where: { id } }))!.stopRequestedAt).toEqual(marker);
    } finally {
      await db.integration.update({ where: { id: integration }, data: { deletedAt: null } });
    }
  });

  it('keeps a boost stopped when its ads connection is gone, though a later removal did not happen', async () => {
    const through = await db.integration.create({
      data: {
        organizationId: org,
        internalId: `page-${randomUUID()}`,
        name: 'Ads connection',
        providerIdentifier: 'facebook',
        type: 'social',
        token: 'fixture',
        refreshToken: 'user',
      },
    });
    try {
      const id = await live('post-h', 'camp-h', { adsIntegrationId: through.id });
      const kept = await live('post-k', 'camp-k');
      // the ads connection was removed, then a removal of the page fails
      await service().pauseLiveBoosts(org, [through.id]);
      await db.integration.update({ where: { id: through.id }, data: { deletedAt: new Date() } });
      const { marker } = await service().pauseLiveBoosts(org, [integration]);
      await service().releaseStop(org, marker);
      expect((await db.adBoost.findUnique({ where: { id } }))!.stopRequestedAt).toEqual(marker);
      expect((await db.adBoost.findUnique({ where: { id: kept } }))!.stopRequestedAt).toBeNull();
    } finally {
      await db.adBoost.deleteMany({ where: { adsIntegrationId: through.id } });
      await db.integration.delete({ where: { id: through.id } });
    }
  });
});
