// a stand-in service class (the spec reads route metadata and delegation);
// the flag helper is the real one, its module's own imports are mocked below
jest.mock('@gitroom/nestjs-libraries/database/prisma/ads/ads.service', () => {
  const actual = jest.requireActual('@gitroom/nestjs-libraries/database/prisma/ads/ads.service');
  return { AdsService: class {}, adsEnabled: actual.adsEnabled };
});
jest.mock('@gitroom/nestjs-libraries/database/prisma/integrations/integration.service', () => ({
  IntegrationService: class {},
}));
jest.mock('@gitroom/nestjs-libraries/integrations/integration.manager', () => ({
  IntegrationManager: class {},
}));

import { NotFoundException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { AdStatusDto, BoostPostDto } from '@gitroom/nestjs-libraries/dtos/ads/boost.post.dto';
import { CHECK_POLICIES_KEY } from '@gitroom/backend/services/auth/permissions/permissions.ability';
import {
  AuthorizationActions,
  Sections,
} from '@gitroom/backend/services/auth/permissions/permission.exception.class';
import { AdsController } from './ads.controller';

const policiesOf = (name: keyof AdsController) =>
  Reflect.getMetadata(CHECK_POLICIES_KEY, AdsController.prototype[name]);

describe('AdsController authorization', () => {
  it.each(['accounts', 'selectAccount', 'boost', 'setStatus', 'discard'] as const)(
    '%s spends or commits the customer\'s money: org admins only',
    (name) => {
      expect(policiesOf(name)).toEqual([[AuthorizationActions.Create, Sections.ADMIN]]);
    }
  );

  it.each(['channels', 'posts', 'boosts', 'live'] as const)('%s is open to any member', (name) => {
    expect(policiesOf(name)).toBeUndefined();
  });
});

describe('AdsController flag', () => {
  const original = { ...process.env };
  const org = { id: 'org-1' } as any;
  const user = { id: 'u1' } as any;
  const service = {
    channels: jest.fn().mockResolvedValue([]),
    accounts: jest.fn().mockResolvedValue([]),
    selectAccount: jest.fn().mockResolvedValue({}),
    posts: jest.fn().mockResolvedValue([]),
    boosts: jest.fn().mockResolvedValue({}),
    liveBoosts: jest.fn().mockResolvedValue([]),
    boost: jest.fn().mockResolvedValue({}),
    setStatus: jest.fn().mockResolvedValue({}),
    discard: jest.fn().mockResolvedValue({}),
  };
  const controller = new AdsController(service as any);
  const calls = () => [
    () => controller.channels(org),
    () => controller.accounts(org, 'int-1'),
    () => controller.selectAccount(org, user, 'int-1', {} as any),
    () => controller.posts(org, 'int-1'),
    () => controller.boosts(org, 'int-1'),
    () => controller.live(org, 'int-1'),
    () => controller.boost(org, user, 'int-1', {} as any),
    () => controller.setStatus(org, 'b1', { active: false }),
    () => controller.discard(org, 'b1'),
  ];
  afterEach(() => {
    process.env = { ...original };
    jest.clearAllMocks();
  });

  it('answers 404 on every route while PD_FF_ADS is off', () => {
    delete process.env.PD_FF_ADS;
    for (const call of calls()) expect(call).toThrow(NotFoundException);
    expect(Object.values(service).every((fn) => !fn.mock.calls.length)).toBe(true);
  });

  it('answers 404 under optin unless the organization is listed', () => {
    process.env.PD_FF_ADS = 'optin';
    process.env.PD_FF_ADS_ORGS = 'org-2';
    for (const call of calls()) expect(call).toThrow(NotFoundException);
    process.env.PD_FF_ADS_ORGS = 'org-2,org-1';
    for (const call of calls()) expect(call).not.toThrow();
  });

  it('delegates with the organization, and the user who confirms', () => {
    process.env.PD_FF_ADS = 'on';
    controller.boost(org, user, 'int-1', { postId: 'p1' } as any);
    expect(service.boost).toHaveBeenCalledWith('org-1', 'u1', 'int-1', { postId: 'p1' });
    controller.selectAccount(org, user, 'int-1', { adAccountId: 'act_1' } as any);
    expect(service.selectAccount).toHaveBeenCalledWith('org-1', 'u1', 'int-1', { adAccountId: 'act_1' });
  });
});

describe('Ads spending confirmation DTOs', () => {
  const approval = {
    active: true, confirmed: true, adAccountId: 'act_1', adsIntegrationId: 'link',
    maxTotal: 700, currency: 'USD', version: '2026-12-15T00:00:00.000Z',
  };

  it('keeps pause available without a review, but refuses an incomplete resume', () => {
    expect(validateSync(plainToInstance(AdStatusDto, { active: false }))).toEqual([]);
    expect(validateSync(plainToInstance(AdStatusDto, approval))).toEqual([]);
    expect(validateSync(plainToInstance(AdStatusDto, { active: true }))).toHaveLength(6);
    expect(validateSync(plainToInstance(AdStatusDto, { ...approval, confirmed: 'true' }))).toHaveLength(1);
  });

  it('requires a positive confirmation, release, post version and link for new spend', () => {
    const body = {
      ...approval, idempotencyKey: 'review-key-123456', postId: 'post', releaseId: 'source',
      postVersion: approval.version, linkVersion: 'a'.repeat(64), objective: 'engagement',
      countries: ['US'], days: 7, dailyBudget: 100, totalBudget: 700, specialAdCategories: [],
    };
    expect(validateSync(plainToInstance(BoostPostDto, body))).toEqual([]);
    for (const key of ['confirmed', 'releaseId', 'postVersion', 'linkVersion', 'adAccountId', 'adsIntegrationId']) {
      expect(validateSync(plainToInstance(BoostPostDto, { ...body, [key]: undefined })))
        .toContainEqual(expect.objectContaining({ property: key }));
    }
  });
});
