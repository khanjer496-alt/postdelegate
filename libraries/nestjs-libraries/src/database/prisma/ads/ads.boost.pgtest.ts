// Explicit CI-only integration suite (PD_FF_ADS). Normal Jest runs do not
// match .pgtest.ts. Proves on PostgreSQL that a confirmation creates one
// boost row, and a post holds one open boost, however the requests race.
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'crypto';
import { AdsRepository } from './ads.repository';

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

it('lists the boosts that may still spend, on or through a channel', async () => {
  const live = await claim();
  await repo.saveCampaign((live as any).id, 'camp-1');
  await claim({ postId: 'post-2' }); // no campaign yet: nothing can spend
  const rows = await repo.liveBoosts(org, new Date(), [integration]);
  expect(rows.map((row) => row.campaignId)).toEqual(['camp-1']);
});

it('marks every open boost of a removed channel, also one still being created, and pauses each once', async () => {
  const running = await claim();
  await repo.saveCampaign((running as any).id, 'camp-1');
  const creating = await claim({ postId: 'post-2' }); // no campaign yet
  expect(await repo.stopRequested((creating as any).id)).toBe(false);

  const now = new Date();
  await repo.requestStop(org, now, [integration]);
  // the boost request still running sees it and never turns it on
  expect(await repo.stopRequested((creating as any).id)).toBe(true);
  expect(await repo.stopRequested((running as any).id)).toBe(true);

  expect((await repo.boostsToPause(org, now, [integration])).map((row) => row.campaignId)).toEqual(['camp-1']);
  await repo.setPaused((running as any).id, now);
  // a later removal (the organization's) does not pause it again
  expect(await repo.boostsToPause(org, now)).toEqual([]);
  // still listed while it may run
  expect((await repo.liveBoosts(org, now, [integration])).map((row) => row.campaignId)).toEqual(['camp-1']);
});
