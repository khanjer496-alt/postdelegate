// the real services pull in every social provider, only the controller is under test
jest.mock('@gitroom/nestjs-libraries/database/prisma/subscriptions/subscription.service', () => ({ SubscriptionService: class {} }));
jest.mock('@gitroom/nestjs-libraries/database/prisma/notifications/notification.service', () => ({ NotificationService: class {} }));
jest.mock('@gitroom/nestjs-libraries/database/prisma/users/users.service', () => ({ UsersService: class {} }));
jest.mock('@gitroom/nestjs-libraries/services/payment/payment.service', () => ({ PaymentService: class {} }));

import { ValidationPipe } from '@nestjs/common';
import { BillingSubscribeDto } from '@gitroom/nestjs-libraries/dtos/billing/billing.subscribe.dto';
import { CHECK_POLICIES_KEY } from '@gitroom/backend/services/auth/permissions/permissions.ability';
import {
  AuthorizationActions,
  Sections,
} from '@gitroom/backend/services/auth/permissions/permission.exception.class';
import { BillingController } from './billing.controller';

const policiesOf = (name: keyof BillingController) =>
  Reflect.getMetadata(CHECK_POLICIES_KEY, BillingController.prototype[name]);

describe('BillingController authorization', () => {
  it.each([
    'embedded',
    'subscribe',
    'startTrial',
    'startIosTrial',
    'sync',
    'modifyPayment',
    'cancel',
    'prorate',
    'finishTrial',
    'applyDiscount',
    'getInvoices',
    'getExtraChannels',
    'setExtraChannels',
  ] as const)('%s requires an org admin', (name) => {
    expect(policiesOf(name)).toEqual([
      [AuthorizationActions.Create, Sections.ADMIN],
    ]);
  });
});

describe('iOS trial access', () => {
  const org = { id: 'org_1' } as any;
  const user = { id: 'user_1', email: 'test@example.com' } as any;
  const req = { headers: { 'x-postdelegate-client': 'ios-native', showorg: org.id } } as any;
  const trial = jest.fn().mockResolvedValue({ started: true });
  const users = {
    getUserWithActiveSubscriptionByEmail: jest.fn().mockResolvedValue(null),
    canStartTrial: jest.fn().mockResolvedValue(true),
  };
  const controller = new BillingController({} as any, {} as any, users as any, {
    getProviderForOrganization: async () => ({ startIosTrial: trial }),
  } as any);

  beforeEach(() => jest.clearAllMocks());

  it('uses the signed-in identities and does not accept checkout options', async () => {
    await expect(controller.startIosTrial(org, user, org.id, req)).resolves.toEqual({ started: true });
    expect(trial).toHaveBeenCalledWith(org.id, user.id);
    await expect(controller.startTrial(org, user, {} as any, false, req)).rejects.toMatchObject({ status: 403 });
    await expect(controller.embedded(org, user, {} as any, false, req)).rejects.toMatchObject({ status: 403 });
  });

  it('requires the native client and both workspace checks', async () => {
    await expect(controller.startIosTrial(org, user, org.id, { headers: {} } as any)).rejects.toMatchObject({ status: 403 });
    await expect(controller.startIosTrial(org, user, 'other', req)).rejects.toMatchObject({ status: 409 });
    const stale = { headers: { ...req.headers, showorg: 'other' } } as any;
    await expect(controller.startIosTrial(org, user, org.id, stale)).rejects.toMatchObject({ status: 409 });
    expect(trial).not.toHaveBeenCalled();
  });

  it('never overrides prior use or another subscribed account', async () => {
    users.canStartTrial.mockResolvedValueOnce(false);
    await expect(controller.startIosTrial(org, user, org.id, req)).resolves.toEqual({ trialUsed: true });
    users.getUserWithActiveSubscriptionByEmail.mockResolvedValueOnce({ id: 'another' });
    await expect(controller.startIosTrial(org, user, org.id, req)).resolves.toEqual({ blocked: true });
    expect(trial).not.toHaveBeenCalled();
  });
});

describe('BillingController web checkout', () => {
  const pipe = new ValidationPipe({ transform: true });
  const parseBody = (input: unknown) =>
    pipe.transform(input, { type: 'body', metatype: BillingSubscribeDto });

  it.each(['embedded', 'subscribe'] as const)(
    'keeps the pay-now choice separate from %s metadata',
    async (route) => {
      const checkout = jest.fn().mockResolvedValue({ id: 'checkout_1' });
      const users = {
        getUserWithActiveSubscriptionByEmail: jest.fn().mockResolvedValue(null),
        canStartTrial: jest.fn().mockResolvedValue(true),
      };
      const payments = {
        getProviderForOrganization: jest
          .fn()
          .mockResolvedValue({ [route]: checkout }),
      };
      const controller = new BillingController(
        {} as any,
        {} as any,
        users as any,
        payments as any
      );
      const input = {
        billing: 'PRO',
        period: 'YEARLY',
        skipTrial: true,
        service: 'untrusted',
      };
      await controller[route](
        { id: 'org_1' } as any,
        { id: 'user_1', email: 'user@example.com' } as any,
        await parseBody(input),
        input.skipTrial,
        { cookies: { track: 'x'.repeat(501) }, headers: {} } as any
      );
      expect(checkout).toHaveBeenCalledWith(
        undefined,
        'org_1',
        'user_1',
        { billing: 'PRO', period: 'YEARLY' },
        false
      );
    }
  );

  it.each([
    { billing: 'FREE', period: 'MONTHLY' },
    { billing: 'STANDARD', period: 'WEEKLY' },
  ])('still rejects invalid plans and billing periods', async (body) => {
    await expect(parseBody(body)).rejects.toThrow();
  });
});

describe('BillingController self-service refunds', () => {
  // the Chatbase refund-and-cancel routes let any org admin refund the last
  // charge, so they are gone; cancelling at period end is the documented flow
  it.each(['chatbaseRefund', 'chatbaseRefundPreview'])(
    '%s is not exposed',
    (name) => {
      expect(
        (BillingController.prototype as unknown as Record<string, unknown>)[
          name
        ]
      ).toBeUndefined();
    }
  );
});

// Someone who wants to buy today should not be forced through seven free days.
// The rule has to be one-way: skipTrial may only ever REMOVE a trial, never
// grant one to an organisation that has already used its own.
describe('allowTrialFor', () => {
  const { allowTrialFor } = require('./billing.controller');

  it('gives the trial when the org is entitled and does not opt out', () => {
    expect(allowTrialFor(true, {})).toBe(true);
    expect(allowTrialFor(true, { skipTrial: false })).toBe(true);
  });

  it('skips the trial when the buyer asks to pay now', () => {
    expect(allowTrialFor(true, { skipTrial: true })).toBe(false);
  });

  // the important direction: a request cannot talk its way into a trial
  it('never grants a trial to an org that is not entitled to one', () => {
    expect(allowTrialFor(false, {})).toBe(false);
    expect(allowTrialFor(false, { skipTrial: false })).toBe(false);
    expect(allowTrialFor(false, { skipTrial: true })).toBe(false);
  });

  // only a real boolean true declines it: the string "false" is truthy in
  // JavaScript, and this codebase has shipped that bug before
  it('treats anything other than a true opt-out as not opting out', () => {
    expect(allowTrialFor(true, { skipTrial: undefined })).toBe(true);
    expect(allowTrialFor(true, {} as any)).toBe(true);
    expect(allowTrialFor(true, { skipTrial: 'false' })).toBe(true);
    expect(allowTrialFor(true, { skipTrial: 'true' })).toBe(true);
    expect(allowTrialFor(true, { skipTrial: 0 })).toBe(true);
  });
});

describe('BillingController Android app guard', () => {
  const { BillingController } = require('./billing.controller');
  const { HttpException } = require('@nestjs/common');
  const { ANDROID_TWA_MANAGE_PLAN_MESSAGE } = require('@gitroom/helpers/utils/android.twa');
  const controller = new BillingController({}, {}, {}, {});

  it('allows Stripe checkout in a browser with the old shared cookie', () => {
    expect(() =>
      controller.assertWebBilling({
        cookies: { pd_android_twa: '1' },
        headers: {},
      })
    ).not.toThrow();
  });

  it.each(['android-twa', 'android-native'])('blocks Stripe checkout for %s', (client) => {
    try {
      controller.assertWebBilling({
        cookies: {},
        headers: { 'x-postdelegate-client': client },
      });
      throw new Error('expected to throw');
    } catch (err) {
      expect(err).toBeInstanceOf(HttpException);
      expect(err.getStatus()).toBe(403);
      expect(err.message).toBe(ANDROID_TWA_MANAGE_PLAN_MESSAGE);
    }
  });

  it('allows billing routes for ordinary web requests', () => {
    expect(() =>
      controller.assertWebBilling({ cookies: {}, headers: {} })
    ).not.toThrow();
  });
});
