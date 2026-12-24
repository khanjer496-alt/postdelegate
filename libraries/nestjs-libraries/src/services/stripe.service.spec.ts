const mockStripe = {
  prices: { list: jest.fn(), create: jest.fn(), retrieve: jest.fn() },
  products: { list: jest.fn(), create: jest.fn() },
  subscriptions: {
    list: jest.fn(),
    cancel: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    retrieve: jest.fn(),
  },
  promotionCodes: { list: jest.fn() },
  customers: { create: jest.fn(), retrieve: jest.fn(), update: jest.fn() },
  paymentMethods: { list: jest.fn(), detach: jest.fn() },
  paymentIntents: { create: jest.fn(), cancel: jest.fn() },
  billingPortal: { sessions: { create: jest.fn() } },
  checkout: { sessions: { create: jest.fn() } },
  invoicePayments: { list: jest.fn() },
  invoices: {
    retrieve: jest.fn(),
    voidInvoice: jest.fn(),
    createPreview: jest.fn(),
  },
  coupons: { create: jest.fn() },
  charges: { retrieve: jest.fn(), list: jest.fn() },
  refunds: { create: jest.fn() },
};

jest.mock('stripe', () => ({
  __esModule: true,
  default: jest.fn(() => mockStripe),
}));
jest.mock('@sentry/nestjs', () => ({ captureMessage: jest.fn() }));
import * as Sentry from '@sentry/nestjs';
jest.mock(
  '@gitroom/nestjs-libraries/database/prisma/subscriptions/subscription.service',
  () => ({ SubscriptionService: class {} })
);
jest.mock(
  '@gitroom/nestjs-libraries/database/prisma/organizations/organization.service',
  () => ({ OrganizationService: class {} })
);
jest.mock(
  '@gitroom/nestjs-libraries/database/prisma/users/users.service',
  () => ({ UsersService: class {} })
);
jest.mock('@gitroom/nestjs-libraries/track/track.service', () => ({
  TrackService: class {},
}));
jest.mock('@gitroom/helpers/auth/auth.service', () => ({ AuthService: {} }));
jest.mock(
  '@gitroom/nestjs-libraries/database/prisma/notifications/notification.service',
  () => ({ NotificationService: class {} })
);

import {
  currentSubscriptionOf,
  extraChannelsOf,
  growthStatsOf,
  launchOfferLine,
  launchOfferOf,
  monthlyAmountOf,
  planItemOf,
  planProductIds,
  resolveExtraChannelPrice,
  resolveTierPrice,
  StripeService,
  trialEndsSoonDetails,
} from '@gitroom/nestjs-libraries/services/stripe.service';

beforeEach(() => {
  jest.spyOn(StripeService.prototype, 'validatedPlan').mockImplementation(async sub => ({ ...sub.metadata, extraChannels: extraChannelsOf(sub) }) as any);
});
afterEach(() => jest.restoreAllMocks());

const planPrice = (id: string, unit_amount: number, interval = 'month') => ({
  id,
  unit_amount,
  currency: 'usd',
  recurring: { interval, interval_count: 1, usage_type: 'licensed' },
});

describe('resolveTierPrice', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  it('uses the price found by lookup key when the amount matches', async () => {
    mockStripe.prices.list.mockResolvedValueOnce({
      data: [planPrice('price_starter_month', 1900)],
    });

    const price = await resolveTierPrice(
      mockStripe as any,
      'STANDARD',
      'MONTHLY'
    );

    expect(price.id).toBe('price_starter_month');
    expect(mockStripe.prices.list).toHaveBeenCalledWith({
      lookup_keys: ['postdelegate_starter_month'],
      active: true,
    });
    expect(mockStripe.products.list).not.toHaveBeenCalled();
    expect(mockStripe.prices.create).not.toHaveBeenCalled();
  });

  it('builds the yearly lookup key and amount', async () => {
    mockStripe.prices.list.mockResolvedValueOnce({
      data: [planPrice('price_ultimate_year', 75600, 'year')],
    });

    const price = await resolveTierPrice(
      mockStripe as any,
      'ULTIMATE',
      'YEARLY'
    );

    expect(price.id).toBe('price_ultimate_year');
    expect(mockStripe.prices.list.mock.calls[0][0].lookup_keys).toEqual([
      'postdelegate_ultimate_year',
    ]);
  });

  it('falls back to the name based lookup when the amount does not match', async () => {
    mockStripe.prices.list
      .mockResolvedValueOnce({
        data: [{ id: 'price_wrong', unit_amount: 2900 }],
      })
      .mockResolvedValueOnce({
        data: [
          planPrice('price_by_name', 1900),
        ],
      });
    mockStripe.products.list.mockResolvedValueOnce({
      data: [{ id: 'prod_1', name: 'standard' }],
    });

    const price = await resolveTierPrice(
      mockStripe as any,
      'STANDARD',
      'MONTHLY'
    );

    expect(price.id).toBe('price_by_name');
    expect(console.warn).toHaveBeenCalled();
    expect(mockStripe.prices.create).not.toHaveBeenCalled();
  });

  it.each([
    { currency: 'eur' },
    { recurring: null },
    { recurring: { interval: 'year', interval_count: 1 } },
    { recurring: { interval: 'month', interval_count: 3 } },
    {
      recurring: {
        interval: 'month',
        interval_count: 1,
        usage_type: 'metered',
      },
    },
    { transform_quantity: { divide_by: 2, round: 'down' } },
  ])('skips an incompatible lookup and fallback price (%j)', async (fields) => {
    const wrong = { ...planPrice('price_wrong', 1900), ...fields };
    const expected = planPrice('price_valid', 1900);
    mockStripe.prices.list
      .mockResolvedValueOnce({ data: [wrong] })
      .mockResolvedValueOnce({ data: [wrong, expected] });
    mockStripe.products.list.mockResolvedValueOnce({
      data: [{ id: 'prod_1', name: 'standard' }],
    });

    await expect(
      resolveTierPrice(mockStripe as any, 'STANDARD', 'MONTHLY')
    ).resolves.toEqual(expected);
    expect(mockStripe.products.list).toHaveBeenCalledWith({
      active: true,
      limit: 100,
    });
    expect(mockStripe.prices.create).not.toHaveBeenCalled();
  });

  it('creates the product and price when nothing exists', async () => {
    mockStripe.prices.list
      .mockResolvedValueOnce({ data: [] })
      .mockResolvedValueOnce({ data: [] });
    mockStripe.products.list.mockResolvedValueOnce({ data: [] });
    mockStripe.products.create.mockResolvedValueOnce({ id: 'prod_new' });
    mockStripe.prices.create.mockResolvedValueOnce({ id: 'price_new' });

    const price = await resolveTierPrice(mockStripe as any, 'TEAM', 'YEARLY');

    expect(price.id).toBe('price_new');
    expect(mockStripe.products.create).toHaveBeenCalledWith({
      active: true,
      name: 'TEAM',
    });
    expect(mockStripe.prices.create).toHaveBeenCalledWith(
      expect.objectContaining({
        product: 'prod_new',
        unit_amount: 27600,
        recurring: { interval: 'year' },
      })
    );
  });
});

describe('StripeService failed payments', () => {
  const subscriptionService = {
    createOrUpdateSubscription: jest.fn(),
    deleteSubscription: jest.fn(),
  };
  const organizationService = {
    getOrgByCustomerId: jest.fn().mockResolvedValue({ allowTrial: false }),
  };
  const service = new StripeService(
    subscriptionService as any,
    organizationService as any,
    {} as any,
    {} as any
  );

  // the re-read returns the subscription of the latest event, unless a test
  // says Stripe has it otherwise now
  let latest: any;
  const event = (status: string, id = 'sub_1') => {
    latest = {
      id,
      status,
      customer: 'cus_1',
      cancel_at: null,
      metadata: {
        service: 'gitroom',
        billing: 'STANDARD',
        period: 'MONTHLY',
        uniqueId: 'u1',
      },
    };
    return {
      type: 'customer.subscription.updated',
      data: { object: latest },
    } as any;
  };

  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
    mockStripe.subscriptions.list.mockResolvedValue({ data: [] });
    mockStripe.subscriptions.retrieve.mockImplementation(async () => latest);
  });
  afterAll(() => {
    mockStripe.subscriptions.retrieve.mockReset();
  });

  it('drops the paid tier when the subscription ended with customer.subscription.deleted', async () => {
    await service.dispatchWebhook({
      ...event('canceled'),
      type: 'customer.subscription.deleted',
    });

    expect(subscriptionService.deleteSubscription).toHaveBeenCalledWith(
      'cus_1',
      'stripe',
      undefined
    );
  });

  it('does not drop a customer that has paid since a late unpaid or paused event', async () => {
    for (const status of ['unpaid', 'paused']) {
      const late = event(status);
      mockStripe.subscriptions.retrieve.mockResolvedValueOnce({
        ...latest,
        status: 'active',
      });
      await service.dispatchWebhook(late);
    }

    expect(subscriptionService.deleteSubscription).not.toHaveBeenCalled();
    expect(
      subscriptionService.createOrUpdateSubscription
    ).toHaveBeenCalledTimes(2);
  });

  it('never drops the plan on the event alone when the subscription cannot be re-read', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    mockStripe.subscriptions.retrieve.mockRejectedValue(new Error('down'));

    expect(await service.dispatchWebhook(event('unpaid'))).toEqual({
      retry: true,
    });
    expect(subscriptionService.deleteSubscription).not.toHaveBeenCalled();
    expect(
      subscriptionService.createOrUpdateSubscription
    ).not.toHaveBeenCalled();
  });

  it.each(['unpaid', 'paused'])(
    'drops the paid tier when a subscription becomes %s',
    async (status) => {
      await service.dispatchWebhook(event(status));

      // unpaid is a failed payment; a paused plan ended some other way
      expect(subscriptionService.deleteSubscription).toHaveBeenCalledWith(
        'cus_1',
        'stripe',
        status === 'unpaid' ? 'payment_failed' : undefined
      );
      expect(
        subscriptionService.createOrUpdateSubscription
      ).not.toHaveBeenCalled();
    }
  );

  it('keeps the tier while Stripe retries a past_due renewal', async () => {
    await service.dispatchWebhook(event('past_due'));

    expect(subscriptionService.deleteSubscription).not.toHaveBeenCalled();
    expect(subscriptionService.createOrUpdateSubscription).toHaveBeenCalled();
  });

  it('does not treat an unpaid sibling as a survivor', async () => {
    mockStripe.subscriptions.list.mockResolvedValue({
      data: [
        { id: 'sub_1', status: 'unpaid', metadata: {} },
        { id: 'sub_other', status: 'unpaid', metadata: {} },
      ],
    });

    await service.dispatchWebhook(event('unpaid'));

    expect(subscriptionService.deleteSubscription).toHaveBeenCalled();
  });

  it('keeps an active survivor instead of downgrading', async () => {
    mockStripe.subscriptions.list.mockResolvedValue({
      data: [
        { id: 'sub_1', status: 'unpaid', metadata: {} },
        {
          id: 'sub_2',
          status: 'active',
          cancel_at: null,
          metadata: {
            billing: 'PRO',
            period: 'MONTHLY',
            uniqueId: 'u2',
          },
        },
      ],
    });

    await service.dispatchWebhook(event('unpaid'));

    expect(subscriptionService.deleteSubscription).not.toHaveBeenCalled();
    expect(subscriptionService.createOrUpdateSubscription).toHaveBeenCalledWith(
      'stripe',
      false,
      'u2',
      'cus_1',
      expect.any(Number),
      'PRO',
      'MONTHLY',
      null,
      undefined,
      undefined,
      expect.objectContaining({ status: 'active' })
    );
  });

  it('keeps a past_due survivor as a paid plan, not a trial', async () => {
    mockStripe.subscriptions.list.mockResolvedValue({
      data: [
        { id: 'sub_1', status: 'unpaid', metadata: {} },
        {
          id: 'sub_2',
          status: 'past_due',
          cancel_at: null,
          metadata: { billing: 'PRO', period: 'MONTHLY', uniqueId: 'u2' },
        },
      ],
    });

    await service.dispatchWebhook(event('unpaid'));

    const call = subscriptionService.createOrUpdateSubscription.mock.calls[0];
    expect(call[1]).toBe(false);
    expect(call[10]).toEqual(expect.objectContaining({ status: 'past_due' }));
  });

  it('does not keep a paused sibling as a survivor', async () => {
    mockStripe.subscriptions.list.mockResolvedValue({
      data: [
        { id: 'sub_1', status: 'unpaid', metadata: {} },
        {
          id: 'sub_2',
          status: 'paused',
          metadata: { billing: 'PRO', period: 'MONTHLY', uniqueId: 'u2' },
        },
      ],
    });

    await service.dispatchWebhook(event('unpaid'));

    expect(subscriptionService.deleteSubscription).toHaveBeenCalledWith(
      'cus_1',
      'stripe',
      'payment_failed'
    );
    expect(
      subscriptionService.createOrUpdateSubscription
    ).not.toHaveBeenCalled();
  });

  it('asks Stripe for the event again when the subscriptions cannot be listed, never throwing', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    mockStripe.subscriptions.list.mockRejectedValue(new Error('down'));

    await expect(service.dispatchWebhook(event('paused'))).resolves.toEqual({
      retry: true,
    });
    await expect(
      service.dispatchWebhook({
        ...event('canceled'),
        type: 'customer.subscription.deleted',
      })
    ).resolves.toEqual({ retry: true });
    expect(subscriptionService.deleteSubscription).not.toHaveBeenCalled();
  });
});

describe('createBillingPortalLink', () => {
  const service = new StripeService({} as any, {} as any, {} as any, {} as any);
  const original = process.env.STRIPE_PORTAL_CONFIGURATION;
  afterEach(() => {
    if (original === undefined) {
      delete process.env.STRIPE_PORTAL_CONFIGURATION;
    } else {
      process.env.STRIPE_PORTAL_CONFIGURATION = original;
    }
  });

  it('only passes a configuration when one is set', async () => {
    delete process.env.STRIPE_PORTAL_CONFIGURATION;
    await service.createBillingPortalLink('cus_1');
    expect(
      mockStripe.billingPortal.sessions.create.mock.calls[0][0]
    ).not.toHaveProperty('configuration');

    process.env.STRIPE_PORTAL_CONFIGURATION = 'bpc_123';
    await service.createBillingPortalLink('cus_1');
    expect(
      mockStripe.billingPortal.sessions.create.mock.calls[1][0].configuration
    ).toBe('bpc_123');
  });
});

describe('applyDiscount', () => {
  const service = new StripeService({} as any, {} as any, {} as any, {} as any);
  const original = process.env.STRIPE_DISCOUNT_ID;
  beforeEach(() => {
    process.env.STRIPE_DISCOUNT_ID = 'coupon_save';
    mockStripe.subscriptions.update.mockReset();
    mockStripe.charges.list.mockResolvedValue({ data: [{ amount: 7900 }] });
  });
  afterEach(() => {
    if (original === undefined) {
      delete process.env.STRIPE_DISCOUNT_ID;
    } else {
      process.env.STRIPE_DISCOUNT_ID = original;
    }
  });

  const subscription = (interval: string, discounts: any[] = []) => ({
    data: [
      {
        id: 'sub_1',
        status: 'active',
        discounts,
        items: { data: [{ price: { recurring: { interval } } }] },
      },
    ],
  });

  it('applies the coupon to an eligible monthly subscription', async () => {
    mockStripe.subscriptions.list.mockResolvedValue(subscription('month'));
    expect(await service.applyDiscount({ paymentId: 'cus_1' } as any)).toBe(
      true
    );
    expect(mockStripe.subscriptions.update).toHaveBeenCalledTimes(1);
  });

  it('refuses a yearly subscription', async () => {
    mockStripe.subscriptions.list.mockResolvedValue(subscription('year'));
    expect(await service.applyDiscount({ paymentId: 'cus_1' } as any)).toBe(
      false
    );
    expect(mockStripe.subscriptions.update).not.toHaveBeenCalled();
  });

  it('refuses a subscription that already has a discount', async () => {
    mockStripe.subscriptions.list.mockResolvedValue(
      subscription('month', [{ id: 'di_1' }])
    );
    expect(await service.applyDiscount({ paymentId: 'cus_1' } as any)).toBe(
      false
    );
    expect(mockStripe.subscriptions.update).not.toHaveBeenCalled();
  });
});

describe('StripeService affiliate events', () => {
  const affiliateService = {
    recordInvoicePayment: jest.fn(),
    reverseCommission: jest.fn(),
  };
  const service = new StripeService(
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    affiliateService as any
  );

  const invoiceEvent = (over: Record<string, unknown> = {}) =>
    ({
      type: 'invoice.payment_succeeded',
      data: {
        object: {
          id: 'in_1',
          customer: 'cus_1',
          amount_paid: 2900,
          total: 2900,
          total_taxes: [{ amount: 400, tax_behavior: 'exclusive' }],
          currency: 'usd',
          created: 1790000000,
          status_transitions: { paid_at: 1790000100 },
          metadata: {},
          ...over,
        },
      },
    } as any);

  beforeEach(() => {
    jest.resetAllMocks();
    jest.spyOn(StripeService.prototype, 'validatedPlan').mockImplementation(async sub => ({ ...sub.metadata, extraChannels: extraChannelsOf(sub) }) as any);
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    mockStripe.invoices.retrieve.mockImplementation(async id => ({ ...invoiceEvent().data.object, id, status: 'paid' }));
  });

  it('records the commission of a paid invoice without needing gitroom metadata', async () => {
    await service.dispatchWebhook(invoiceEvent());

    expect(affiliateService.recordInvoicePayment).toHaveBeenCalledWith({
      invoiceId: 'in_1',
      customerId: 'cus_1',
      amountPaidCents: 2900,
      totalCents: 2900,
      taxCents: 400,
      currency: 'usd',
      paidAt: new Date(1790000100 * 1000),
    });
  });

  it('reads the customer from an expanded object and falls back to the creation date', async () => {
    await service.dispatchWebhook(
      invoiceEvent({
        customer: { id: 'cus_9' },
        status_transitions: { paid_at: null },
        total_taxes: null,
      })
    );

    expect(affiliateService.recordInvoicePayment).toHaveBeenCalledWith(
      expect.objectContaining({
        customerId: 'cus_9',
        taxCents: 0,
        paidAt: new Date(1790000000 * 1000),
      })
    );
  });

  it('keeps the event retryable when the commission cannot be recorded', async () => {
    affiliateService.recordInvoicePayment.mockRejectedValue(new Error('db'));

    await expect(service.dispatchWebhook(invoiceEvent())).resolves.toEqual({
      retry: true,
    });
    expect(console.error).toHaveBeenCalledWith(
      'affiliate_commission_failed',
      { stripe_invoice_id: 'in_1' },
      expect.any(Error)
    );
  });

  it('creates the invoice commission before an out-of-order refund', async () => {
    const sequence: string[] = [];
    affiliateService.recordInvoicePayment.mockImplementation(async () => { sequence.push('create'); });
    affiliateService.reverseCommission.mockImplementation(async () => { sequence.push('reverse'); });
    await service.chargeRefunded({ data: { object: { invoice: 'in_1', amount: 2900, amount_refunded: 2900 } } } as any);
    expect(sequence).toEqual(['create', 'reverse']);
  });
  it('keeps a reversal retryable when commission creation fails', async () => {
    affiliateService.recordInvoicePayment.mockRejectedValue(new Error('db'));
    await expect(service.chargeRefunded({ data: { object: { invoice: 'in_1', amount: 2900, amount_refunded: 2900 } } } as any)).resolves.toEqual({ retry: true });
    expect(affiliateService.reverseCommission).not.toHaveBeenCalled();
  });

  it('reverses the commission on charge.refunded although the charge has no service metadata', async () => {
    mockStripe.invoicePayments.list.mockResolvedValue({
      data: [{ invoice: 'in_1' }],
    });

    await service.dispatchWebhook({
      type: 'charge.refunded',
      data: {
        object: {
          id: 'ch_1',
          payment_intent: 'pi_1',
          amount: 2900,
          amount_refunded: 1450,
          metadata: {},
        },
      },
    } as any);

    expect(mockStripe.invoicePayments.list).toHaveBeenCalledWith({
      payment: { type: 'payment_intent', payment_intent: 'pi_1' },
      limit: 1,
    });
    expect(affiliateService.reverseCommission).toHaveBeenCalledWith({
      invoiceId: 'in_1',
      reversedCents: 1450,
      chargedCents: 2900,
    });
  });

  it('uses the invoice that older API versions put on the charge', async () => {
    await service.dispatchWebhook({
      type: 'charge.refunded',
      data: {
        object: {
          id: 'ch_1',
          invoice: 'in_old',
          amount: 1000,
          amount_refunded: 1000,
        },
      },
    } as any);

    expect(mockStripe.invoicePayments.list).not.toHaveBeenCalled();
    expect(affiliateService.reverseCommission).toHaveBeenCalledWith({
      invoiceId: 'in_old',
      reversedCents: 1000,
      chargedCents: 1000,
    });
  });

  it('ignores refunds of charges that belong to no invoice', async () => {
    mockStripe.invoicePayments.list.mockResolvedValue({ data: [] });

    await expect(
      service.dispatchWebhook({
        type: 'charge.refunded',
        data: {
          object: {
            id: 'ch_1',
            payment_intent: 'pi_1',
            amount: 1000,
            amount_refunded: 1000,
          },
        },
      } as any)
    ).resolves.toEqual({ ok: true });
    expect(affiliateService.reverseCommission).not.toHaveBeenCalled();
  });

  describe('a refund of the current invoice cancels the subscription', () => {
    const refundEvent = (over: Record<string, unknown> = {}) =>
      ({
        type: 'charge.refunded',
        data: {
          object: {
            id: 'ch_1',
            invoice: 'in_1',
            amount: 1900,
            amount_refunded: 1900,
            ...over,
          },
        },
      } as any);
    const withSubscription = (sub: Record<string, unknown> = {}) => {
      mockStripe.invoices.retrieve.mockImplementation(async (id: string) => ({
        ...invoiceEvent().data.object,
        id,
        status: 'paid',
        parent: { subscription_details: { subscription: 'sub_1' } },
      }));
      mockStripe.subscriptions.retrieve.mockResolvedValue({
        id: 'sub_1',
        status: 'active',
        metadata: { service: 'gitroom' },
        latest_invoice: 'in_1',
        ...sub,
      });
      mockStripe.subscriptions.cancel.mockResolvedValue({});
    };

    it('cancels the subscription at once, without proration or a final invoice', async () => {
      withSubscription();

      await expect(service.dispatchWebhook(refundEvent())).resolves.toEqual({ ok: true });

      expect(mockStripe.subscriptions.cancel).toHaveBeenCalledTimes(1);
      expect(mockStripe.subscriptions.cancel).toHaveBeenCalledWith('sub_1', {
        prorate: false,
        invoice_now: false,
      });
      // the affiliate reversal still happens
      expect(affiliateService.reverseCommission).toHaveBeenCalledWith({
        invoiceId: 'in_1',
        reversedCents: 1900,
        chargedCents: 1900,
      });
    });

    it('reads the subscription from the older invoice shape too', async () => {
      withSubscription();
      mockStripe.invoices.retrieve.mockImplementation(async (id: string) => ({
        ...invoiceEvent().data.object,
        id,
        status: 'paid',
        subscription: 'sub_1',
      }));

      await service.dispatchWebhook(refundEvent());

      expect(mockStripe.subscriptions.cancel).toHaveBeenCalledWith('sub_1', expect.anything());
    });

    it('cancels on a partial refund of the current invoice (a yearly plan refunds one twelfth)', async () => {
      withSubscription();

      await service.dispatchWebhook(refundEvent({ amount_refunded: 900 }));

      expect(mockStripe.subscriptions.cancel).toHaveBeenCalledTimes(1);
      expect(mockStripe.subscriptions.cancel).toHaveBeenCalledWith('sub_1', {
        prorate: false,
        invoice_now: false,
      });
      expect(affiliateService.reverseCommission).toHaveBeenCalledWith({
        invoiceId: 'in_1',
        reversedCents: 900,
        chargedCents: 1900,
      });
    });

    it('does not cancel on a partial refund of an older invoice', async () => {
      withSubscription({ latest_invoice: 'in_2' });

      await service.dispatchWebhook(refundEvent({ amount_refunded: 900 }));

      expect(mockStripe.subscriptions.cancel).not.toHaveBeenCalled();
      expect(affiliateService.reverseCommission).toHaveBeenCalledWith({
        invoiceId: 'in_1',
        reversedCents: 900,
        chargedCents: 1900,
      });
    });

    it('does nothing when nothing was refunded', async () => {
      withSubscription();

      await service.dispatchWebhook(refundEvent({ amount_refunded: 0 }));

      expect(mockStripe.subscriptions.cancel).not.toHaveBeenCalled();
    });

    it('ignores a charge that belongs to no subscription', async () => {
      // an invoice without a subscription, and a charge without any invoice
      mockStripe.invoices.retrieve.mockImplementation(async (id: string) => ({
        ...invoiceEvent().data.object,
        id,
        status: 'paid',
      }));
      await expect(service.dispatchWebhook(refundEvent())).resolves.toEqual({ ok: true });

      mockStripe.invoicePayments.list.mockResolvedValue({ data: [] });
      await expect(
        service.dispatchWebhook(
          refundEvent({ invoice: undefined, payment_intent: 'pi_1' })
        )
      ).resolves.toEqual({ ok: true });

      expect(mockStripe.subscriptions.retrieve).not.toHaveBeenCalled();
      expect(mockStripe.subscriptions.cancel).not.toHaveBeenCalled();
    });

    it('leaves subscriptions of other services on the Stripe account alone', async () => {
      withSubscription({ metadata: { service: 'other' } });

      await service.dispatchWebhook(refundEvent());

      expect(mockStripe.subscriptions.cancel).not.toHaveBeenCalled();
    });

    it('is a no-op when the subscription already ended (replay)', async () => {
      withSubscription({ status: 'canceled' });

      await expect(service.dispatchWebhook(refundEvent())).resolves.toEqual({ ok: true });

      expect(mockStripe.subscriptions.cancel).not.toHaveBeenCalled();
    });

    it('treats a cancel that loses a race with another cancel as done', async () => {
      withSubscription();
      mockStripe.subscriptions.retrieve
        .mockResolvedValueOnce({ id: 'sub_1', status: 'active', metadata: { service: 'gitroom' }, latest_invoice: 'in_1' })
        .mockResolvedValueOnce({ id: 'sub_1', status: 'canceled', metadata: { service: 'gitroom' }, latest_invoice: 'in_1' });
      mockStripe.subscriptions.cancel.mockRejectedValue(new Error('No such subscription'));

      await expect(service.dispatchWebhook(refundEvent())).resolves.toEqual({ ok: true });
    });

    it('does not cancel when an older renewal is fully refunded', async () => {
      // the subscription has since renewed: its current invoice is in_2
      withSubscription({ latest_invoice: 'in_2' });

      await expect(service.dispatchWebhook(refundEvent())).resolves.toEqual({ ok: true });

      expect(mockStripe.subscriptions.cancel).not.toHaveBeenCalled();
      // the affiliate reversal for the refunded invoice still happens
      expect(affiliateService.reverseCommission).toHaveBeenCalledWith({
        invoiceId: 'in_1',
        reversedCents: 1900,
        chargedCents: 1900,
      });
    });

    it('does not cancel when a proration or extra-channel invoice is fully refunded', async () => {
      // the plan invoice in_plan is still the current one; in_extra is a later add-on invoice
      withSubscription({ latest_invoice: 'in_plan' });

      await service.dispatchWebhook(refundEvent({ invoice: 'in_extra' }));

      expect(mockStripe.subscriptions.cancel).not.toHaveBeenCalled();
    });

    it('does not cancel when a duplicate charge is fully refunded', async () => {
      // the duplicate invoice is not the one the subscription points at
      withSubscription({ latest_invoice: 'in_original' });

      await service.dispatchWebhook(refundEvent({ id: 'ch_dup', invoice: 'in_dup' }));

      expect(mockStripe.subscriptions.cancel).not.toHaveBeenCalled();
    });

    it('recognises the current invoice when Stripe sends it expanded', async () => {
      withSubscription({ latest_invoice: { id: 'in_1' } });

      await service.dispatchWebhook(refundEvent());

      expect(mockStripe.subscriptions.cancel).toHaveBeenCalledWith('sub_1', {
        prorate: false,
        invoice_now: false,
      });
    });

    it('a second partial refund after the subscription was cancelled is a no-op', async () => {
      // the first refund finds the subscription active and cancels it; by the
      // second refund Stripe reports it canceled
      mockStripe.invoices.retrieve.mockImplementation(async (id: string) => ({
        ...invoiceEvent().data.object,
        id,
        status: 'paid',
        parent: { subscription_details: { subscription: 'sub_1' } },
      }));
      mockStripe.subscriptions.cancel.mockResolvedValue({});
      mockStripe.subscriptions.retrieve
        .mockResolvedValueOnce({ id: 'sub_1', status: 'active', metadata: { service: 'gitroom' }, latest_invoice: 'in_1' })
        .mockResolvedValueOnce({ id: 'sub_1', status: 'canceled', metadata: { service: 'gitroom' }, latest_invoice: 'in_1' });

      await expect(service.dispatchWebhook(refundEvent({ amount_refunded: 500 }))).resolves.toEqual({ ok: true });
      await expect(service.dispatchWebhook(refundEvent({ amount_refunded: 900 }))).resolves.toEqual({ ok: true });

      expect(mockStripe.subscriptions.cancel).toHaveBeenCalledTimes(1);
      // each refund still reverses its share of the commission
      expect(affiliateService.reverseCommission).toHaveBeenCalledTimes(2);
    });

    it('cancels on redelivery after a failed cancel and reverses the commission the same way', async () => {
      withSubscription();
      mockStripe.subscriptions.cancel
        .mockRejectedValueOnce(new Error('stripe down'))
        .mockResolvedValueOnce({});

      await expect(service.dispatchWebhook(refundEvent())).resolves.toEqual({ retry: true });
      await expect(service.dispatchWebhook(refundEvent())).resolves.toEqual({ ok: true });

      expect(mockStripe.subscriptions.cancel).toHaveBeenCalledTimes(2);
      const reversal = { invoiceId: 'in_1', reversedCents: 1900, chargedCents: 1900 };
      expect(affiliateService.reverseCommission).toHaveBeenCalledTimes(2);
      expect(affiliateService.reverseCommission).toHaveBeenNthCalledWith(1, reversal);
      expect(affiliateService.reverseCommission).toHaveBeenNthCalledWith(2, reversal);
    });

    it('keeps the event retryable when the cancel fails', async () => {
      withSubscription();
      mockStripe.subscriptions.cancel.mockRejectedValue(new Error('stripe down'));

      await expect(service.dispatchWebhook(refundEvent())).resolves.toEqual({ retry: true });
      expect(console.error).toHaveBeenCalledWith(
        'subscription_refund_cancel_failed',
        { stripe_charge_id: 'ch_1' },
        expect.any(Error)
      );
    });
  });

  it('reverses the disputed share on charge.dispute.created', async () => {
    mockStripe.charges.retrieve.mockResolvedValue({
      id: 'ch_1',
      payment_intent: 'pi_1',
      amount: 2900,
    });
    mockStripe.invoicePayments.list.mockResolvedValue({
      data: [{ invoice: { id: 'in_1' } }],
    });

    await service.dispatchWebhook({
      type: 'charge.dispute.created',
      data: { object: { id: 'dp_1', charge: 'ch_1', amount: 2900 } },
    } as any);

    expect(mockStripe.charges.retrieve).toHaveBeenCalledWith('ch_1');
    expect(affiliateService.reverseCommission).toHaveBeenCalledWith({
      invoiceId: 'in_1',
      reversedCents: 2900,
      chargedCents: 2900,
    });
  });

  it('keeps failed refund processing retryable', async () => {
    mockStripe.invoicePayments.list.mockRejectedValue(new Error('stripe'));

    await expect(
      service.dispatchWebhook({
        type: 'charge.refunded',
        data: {
          object: {
            id: 'ch_1',
            payment_intent: 'pi_1',
            amount: 1,
            amount_refunded: 1,
          },
        },
      } as any)
    ).resolves.toEqual({ retry: true });
  });

  it('still ignores other events that carry no gitroom metadata', async () => {
    await service.dispatchWebhook({
      type: 'customer.subscription.updated',
      data: { object: { id: 'sub_1', metadata: {} } },
    } as any);
    await service.dispatchWebhook({
      type: 'charge.succeeded',
      data: { object: { id: 'ch_1', metadata: {} } },
    } as any);

    expect(affiliateService.recordInvoicePayment).not.toHaveBeenCalled();
    expect(affiliateService.reverseCommission).not.toHaveBeenCalled();
    expect(mockStripe.invoicePayments.list).not.toHaveBeenCalled();
  });
});

describe('StripeService refundCharges', () => {
  const organizationService = { getOrgById: jest.fn() };
  const service = new StripeService(
    {} as any,
    organizationService as any,
    {} as any,
    {} as any,
    {} as any
  );

  beforeEach(() => {
    jest.resetAllMocks();
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    organizationService.getOrgById.mockResolvedValue({ id: 'org_a', paymentId: 'cus_A' });
    mockStripe.refunds.create.mockResolvedValue({});
  });

  it('refunds a charge of the workspace customer', async () => {
    mockStripe.charges.retrieve.mockResolvedValue({ id: 'ch_a', customer: 'cus_A' });

    await expect(service.refundCharges('org_a', ['ch_a'])).resolves.toEqual({
      refunded: ['ch_a'],
      failed: [],
    });
    expect(mockStripe.refunds.create).toHaveBeenCalledWith({ charge: 'ch_a' });
  });

  it('reads the customer from an expanded charge too', async () => {
    mockStripe.charges.retrieve.mockResolvedValue({ id: 'ch_a', customer: { id: 'cus_A' } });

    await expect(service.refundCharges('org_a', ['ch_a'])).resolves.toEqual({
      refunded: ['ch_a'],
      failed: [],
    });
  });

  it('refunds and cancels nothing for a charge of another customer', async () => {
    mockStripe.charges.retrieve.mockResolvedValue({ id: 'ch_b', customer: 'cus_B' });

    await expect(service.refundCharges('org_a', ['ch_b'])).resolves.toEqual({
      refunded: [],
      failed: ['ch_b'],
    });
    expect(mockStripe.refunds.create).not.toHaveBeenCalled();
    expect(mockStripe.subscriptions.cancel).not.toHaveBeenCalled();
    // the log carries the charge id only
    expect(console.error).toHaveBeenCalledWith('refund_charge_customer_mismatch', {
      stripe_charge_id: 'ch_b',
    });
  });

  it('skips a charge without a customer and still refunds the workspace charges', async () => {
    mockStripe.charges.retrieve
      .mockResolvedValueOnce({ id: 'ch_none', customer: null })
      .mockResolvedValueOnce({ id: 'ch_a', customer: 'cus_A' });

    await expect(service.refundCharges('org_a', ['ch_none', 'ch_a'])).resolves.toEqual({
      refunded: ['ch_a'],
      failed: ['ch_none'],
    });
    expect(mockStripe.refunds.create).toHaveBeenCalledTimes(1);
    expect(mockStripe.refunds.create).toHaveBeenCalledWith({ charge: 'ch_a' });
  });

  it('reports a charge that cannot be read as failed', async () => {
    mockStripe.charges.retrieve.mockRejectedValue(new Error('No such charge'));

    await expect(service.refundCharges('org_a', ['ch_x'])).resolves.toEqual({
      refunded: [],
      failed: ['ch_x'],
    });
    expect(mockStripe.refunds.create).not.toHaveBeenCalled();
  });

  it('still refuses a workspace without a Stripe customer', async () => {
    organizationService.getOrgById.mockResolvedValue({ id: 'org_a', paymentId: 'user_1' });

    await expect(service.refundCharges('org_a', ['ch_a'])).rejects.toThrow(
      'No payment customer found for this organization'
    );
    expect(mockStripe.charges.retrieve).not.toHaveBeenCalled();
  });
});

describe('StripeService cardless trial', () => {
  const subscriptionService = {
    claimCustomerId: jest.fn(),
    createOrUpdateSubscription: jest.fn(),
    getSubscription: jest.fn(),
    deleteSubscription: jest.fn(),
  };
  const organizationService = {
    getTeam: jest.fn(),
    getOrgById: jest.fn(),
    getOrgByCustomerId: jest.fn(),
  };
  const userService = {
    getUserById: jest.fn().mockResolvedValue({ email: 'a@b.com' }),
  };
  const trackService = { track: jest.fn() };
  const notificationService = {
    inAppNotification: jest.fn(),
    sendEmailsToOrgAdmins: jest.fn(),
  };
  const service = new StripeService(
    subscriptionService as any,
    organizationService as any,
    userService as any,
    trackService as any,
    {} as any,
    notificationService as any
  );

  const cardless = {
    trial_settings: { end_behavior: { missing_payment_method: 'cancel' } },
  };
  // subscriptions.retrieve returns the subscription of the latest event
  let latest: any;
  const subscriptionEvent = (type: string, object: any) => {
    latest = {
      id: 'sub_1',
      customer: 'cus_1',
      cancel_at: null,
      metadata: {
        service: 'gitroom',
        billing: 'STANDARD',
        period: 'MONTHLY',
        uniqueId: 'u1',
      },
      ...object,
    };
    return { type, data: { object: latest } } as any;
  };

  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
    mockStripe.subscriptions.list.mockResolvedValue({ data: [] });
    mockStripe.paymentMethods.list.mockResolvedValue({ data: [] });
    mockStripe.promotionCodes.list.mockResolvedValue({ data: [] });
    mockStripe.subscriptions.retrieve.mockImplementation(async () => latest);
    mockStripe.customers.retrieve.mockResolvedValue({
      invoice_settings: { default_payment_method: null },
    });
    organizationService.getOrgByCustomerId.mockResolvedValue({
      id: 'org_1',
      allowTrial: true,
    });
  });

  it('charges the customer that won a concurrent first checkout', async () => {
    organizationService.getOrgById.mockResolvedValueOnce({
      id: 'org_1',
      name: 'Workspace',
      paymentId: null,
    });
    organizationService.getTeam.mockResolvedValueOnce({
      users: [
        {
          role: 'SUPERADMIN',
          disabled: true,
          user: { email: 'old@example.com' },
        },
        { role: 'USER', user: { email: 'member@example.com' } },
        { role: 'SUPERADMIN', user: { email: 'owner@example.com' } },
      ],
    });
    mockStripe.customers.create.mockResolvedValueOnce({ id: 'cus_second' });
    subscriptionService.claimCustomerId.mockResolvedValueOnce('cus_first');
    mockStripe.prices.list.mockResolvedValueOnce({
      data: [planPrice('price_team_month', 2900)],
    });
    mockStripe.checkout.sessions.create.mockResolvedValueOnce({
      client_secret: 'secret',
    });

    await service.embedded(
      'cookie',
      'org_1',
      'user_1',
      { billing: 'TEAM', period: 'MONTHLY' } as any,
      false
    );
    expect(mockStripe.customers.create).toHaveBeenCalledWith(
      { email: 'owner@example.com', name: 'Workspace' },
      { idempotencyKey: 'postdelegate:customer:org_1' }
    );
    expect(subscriptionService.claimCustomerId).toHaveBeenCalledWith(
      'org_1',
      null,
      'cus_second'
    );
    expect(mockStripe.checkout.sessions.create).toHaveBeenCalledWith(
      expect.objectContaining({ customer: 'cus_first' })
    );
    expect(
      mockStripe.checkout.sessions.create.mock.calls[0][0].subscription_data
    ).not.toHaveProperty('trial_period_days');
  });

  it('stops if another provider changed the billing contact during checkout', async () => {
    organizationService.getTeam.mockResolvedValueOnce({
      users: [{ role: 'ADMIN', user: { email: 'admin@example.com' } }],
    });
    mockStripe.customers.create.mockResolvedValueOnce({ id: 'cus_unlinked' });
    subscriptionService.claimCustomerId.mockResolvedValueOnce('other_provider');
    await expect(
      service.createOrGetCustomer({
        id: 'org_1',
        name: 'Workspace',
        paymentId: 'admin_1',
      } as any)
    ).rejects.toThrow('Billing changed');
    expect(subscriptionService.claimCustomerId).toHaveBeenCalledWith(
      'org_1',
      'admin_1',
      'cus_unlinked'
    );
  });

  it.each(['trialing', 'active', 'past_due'])(
    'blocks hosted checkout for a %s subscription awaiting its webhook',
    async (status) => {
      organizationService.getOrgById.mockResolvedValueOnce({
        id: 'org_1',
        paymentId: 'cus_1',
      });
      subscriptionService.getSubscription.mockResolvedValueOnce(null);
      mockStripe.subscriptions.list.mockResolvedValueOnce({
        data: [{ id: 'sub_live', status }],
      });

      await expect(
        service.subscribe(
          'cookie',
          'org_1',
          'user_1',
          { billing: 'TEAM', period: 'MONTHLY' } as any,
          false
        )
      ).resolves.toEqual({
        error: expect.stringContaining('already has a subscription'),
      });
      expect(mockStripe.checkout.sessions.create).not.toHaveBeenCalled();
      expect(mockStripe.prices.list).not.toHaveBeenCalled();
    }
  );

  it.each(['customer.subscription.created', 'customer.subscription.updated'])(
    'retries a transient customer default payment method lookup failure on %s',
    async (type) => {
      jest.spyOn(console, 'error').mockImplementation(() => undefined);
      const event = subscriptionEvent(type, {
        status: 'trialing',
      });
      mockStripe.customers.retrieve
        .mockRejectedValueOnce(new Error('Unavailable'))
        .mockResolvedValueOnce({
          invoice_settings: { default_payment_method: 'pm_default' },
        });
      mockStripe.paymentIntents.create.mockResolvedValueOnce({
        id: 'pi_default',
        status: 'requires_capture',
      });

      await expect(service.dispatchWebhook(event)).resolves.toEqual({
        retry: true,
      });
      expect(
        subscriptionService.createOrUpdateSubscription
      ).not.toHaveBeenCalled();
      expect(mockStripe.subscriptions.cancel).not.toHaveBeenCalled();
      await service.dispatchWebhook(event);
      expect(mockStripe.paymentIntents.create).toHaveBeenCalledWith(
        expect.objectContaining({ payment_method: 'pm_default' }),
        expect.anything()
      );
      expect(
        subscriptionService.createOrUpdateSubscription
      ).toHaveBeenCalledTimes(1);
    }
  );

  describe.each(['customer.subscription.created', 'customer.subscription.updated'])(
    'replaying %s',
    (type) => {
      it.each(['active', 'canceled'])(
        'does not check or detach a card when the trial is now %s',
        async (status) => {
          const event = subscriptionEvent(type, {
            status: 'trialing',
            default_payment_method: 'pm_old',
          });
          mockStripe.subscriptions.retrieve.mockResolvedValueOnce({
            ...event.data.object,
            status,
            default_payment_method: 'pm_replacement',
          });
          mockStripe.paymentMethods.list.mockResolvedValue({
            data: [{ id: 'pm_replacement', created: 1 }],
          });

          await service.dispatchWebhook(event);
          expect(mockStripe.paymentIntents.create).not.toHaveBeenCalled();
          expect(mockStripe.subscriptions.cancel).not.toHaveBeenCalled();
          expect(mockStripe.paymentMethods.detach).not.toHaveBeenCalled();
          expect(
            subscriptionService.createOrUpdateSubscription
          ).toHaveBeenCalledTimes(status === 'active' ? 1 : 0);
        }
      );

      it('retries an unreadable trial before checking a card or granting access', async () => {
        jest.spyOn(console, 'error').mockImplementation(() => undefined);
        const event = subscriptionEvent(type, {
          status: 'trialing',
          default_payment_method: 'pm_old',
        });
        mockStripe.subscriptions.retrieve.mockRejectedValueOnce(
          new Error('down')
        );
        await expect(service.dispatchWebhook(event)).resolves.toEqual({
          retry: true,
        });
        expect(mockStripe.paymentIntents.create).not.toHaveBeenCalled();
        expect(
          subscriptionService.createOrUpdateSubscription
        ).not.toHaveBeenCalled();
      });

      it('leaves unrelated saved cards alone on a cardless trial', async () => {
        const event = subscriptionEvent(type, {
          status: 'trialing',
          ...cardless,
        });
        mockStripe.paymentMethods.list.mockResolvedValue({
          data: [{ id: 'pm_unrelated', created: 1 }],
        });
        await service.dispatchWebhook(event);
        expect(mockStripe.paymentMethods.list).not.toHaveBeenCalled();
        expect(mockStripe.paymentIntents.create).not.toHaveBeenCalled();
        expect(
          subscriptionService.createOrUpdateSubscription
        ).toHaveBeenCalledTimes(1);
      });
    }
  );

  it('keeps the iPhone trial fixed, non-renewing and safe to retry', async () => {
    organizationService.getOrgById.mockResolvedValue({ id: 'org_1', paymentId: 'cus_1' });
    mockStripe.prices.list.mockResolvedValueOnce({ data: [planPrice('price_starter', 1900)] });
    await expect(service.startIosTrial('org_1', 'user_1')).resolves.toEqual({ started: true });
    expect(mockStripe.subscriptions.create).toHaveBeenCalledWith({
      customer: 'cus_1',
      items: [{ price: 'price_starter', quantity: 1 }],
      trial_period_days: 7,
      cancel_at_period_end: true,
      trial_settings: { end_behavior: { missing_payment_method: 'cancel' } },
      metadata: {
        service: 'gitroom', origin: 'ios', billing: 'STANDARD', period: 'MONTHLY',
        userId: 'user_1', uniqueId: 'ios-org_1',
      },
    }, { idempotencyKey: 'postdelegate:ios-trial:org_1' });
    expect(mockStripe.paymentIntents.create).not.toHaveBeenCalled();
  });

  it('leaves an existing live subscription alone on iPhone', async () => {
    organizationService.getOrgById.mockResolvedValue({ id: 'org_1', paymentId: 'cus_1' });
    mockStripe.subscriptions.list.mockResolvedValueOnce({ data: [{ status: 'trialing' }] });
    await expect(service.startIosTrial('org_1', 'user_1')).resolves.toEqual({ subscribed: true });
    expect(mockStripe.subscriptions.create).not.toHaveBeenCalled();
  });

  it('starts the trial without a card and cancels it when no card was added', async () => {
    organizationService.getOrgById.mockResolvedValue({
      id: 'org_1',
      paymentId: 'cus_1',
    });
    mockStripe.prices.list.mockResolvedValueOnce({
      data: [planPrice('price_team_month', 2900)],
    });

    const result = await service.startTrial('cookie', 'org_1', 'user_1', {
      billing: 'TEAM',
      period: 'MONTHLY',
    } as any);

    expect(result).toEqual({ id: expect.any(String) });
    expect(mockStripe.subscriptions.create).toHaveBeenCalledWith(
      expect.objectContaining({
        customer: 'cus_1',
        items: [{ price: 'price_team_month', quantity: 1 }],
        trial_period_days: 7,
        trial_settings: {
          end_behavior: { missing_payment_method: 'cancel' },
        },
        metadata: expect.objectContaining({
          service: 'gitroom',
          billing: 'TEAM',
          period: 'MONTHLY',
          uniqueId: result.id,
          ud: 'cookie',
        }),
      })
    );
  });

  it('saves the site visit on the trial subscription', async () => {
    organizationService.getOrgById.mockResolvedValue({
      id: 'org_1',
      paymentId: 'cus_1',
    });
    mockStripe.prices.list.mockResolvedValueOnce({
      data: [planPrice('price_team_month', 2900)],
    });

    await service.startTrial('cookie', 'org_1', 'user_1', {
      billing: 'TEAM',
      period: 'MONTHLY',
      pulse_vid: '0123456789abcdef0123456789abcdef',
    } as any);

    expect(mockStripe.subscriptions.create).toHaveBeenCalledWith(
      expect.objectContaining({
        metadata: expect.objectContaining({
          pulse_vid: '0123456789abcdef0123456789abcdef',
        }),
      })
    );
  });

  describe('checkout of a workspace that cannot start a trial', () => {
    const checkout = async (body: Record<string, string>) => {
      organizationService.getOrgById.mockResolvedValue({
        id: 'org_1',
        paymentId: 'cus_1',
      });
      mockStripe.prices.list.mockResolvedValueOnce({
        data: [planPrice('price_team_month', 2900)],
      });
      mockStripe.checkout.sessions.create.mockResolvedValue({
        client_secret: 'secret',
      });
      await service.embedded(
        'cookie',
        'org_1',
        'user_1',
        { billing: 'TEAM', period: 'MONTHLY', ...body } as any,
        false
      );
      return mockStripe.checkout.sessions.create.mock.calls[0][0];
    };

    it('saves the site visit on the session and the subscription', async () => {
      const session = await checkout({
        pulse_vid: '0123456789abcdef0123456789abcdef',
      });

      expect(session.metadata).toEqual({
        pulse_vid: '0123456789abcdef0123456789abcdef',
      });
      expect(session.subscription_data.metadata.pulse_vid).toBe(
        '0123456789abcdef0123456789abcdef'
      );
    });

    it('keeps the DataFast visit beside it', async () => {
      const session = await checkout({
        datafast_visitor_id: 'v1',
        datafast_session_id: 's1',
        pulse_vid: '0123456789abcdef0123456789abcdef',
      });

      expect(session.metadata).toEqual({
        datafast_visitor_id: 'v1',
        datafast_session_id: 's1',
        pulse_vid: '0123456789abcdef0123456789abcdef',
      });
    });

    it('adds no session metadata without a visit', async () => {
      const session = await checkout({});

      expect(session).not.toHaveProperty('metadata');
      expect(session.subscription_data.metadata).not.toHaveProperty(
        'pulse_vid'
      );
    });
  });

  it.each([undefined, 'slideshow-maker'] as const)(
    'keeps the checkout return scoped to its source (%s)',
    async (from) => {
      organizationService.getOrgById.mockResolvedValue({
        id: 'org_1',
        paymentId: 'cus_1',
      });
      subscriptionService.getSubscription.mockResolvedValue(null);
      mockStripe.prices.list.mockResolvedValueOnce({
        data: [planPrice('price_team_month', 2900)],
      });
      mockStripe.checkout.sessions.create.mockResolvedValue({
        url: 'https://checkout.stripe.test/session',
      });

      await service.subscribe(
        'cookie',
        'org_1',
        'user_1',
        { billing: 'TEAM', period: 'MONTHLY', from } as any,
        false
      );

      const [session] = mockStripe.checkout.sessions.create.mock.calls[0];
      expect(session.success_url).toMatch(/\/launches\?.*&check=/);
      expect(session.cancel_url).toMatch(/\/billing\?cancel=true/);
      const params = (url: string) => new URLSearchParams(url.split('?')[1]);
      expect(params(session.success_url).get('from')).toBe(from ?? null);
      expect(params(session.cancel_url).get('from')).toBe(from ?? null);
      expect(session.subscription_data).not.toHaveProperty('trial_period_days');
      expect(session.subscription_data.metadata).not.toHaveProperty('from');
    }
  );

  it('does not start a second subscription', async () => {
    organizationService.getOrgById.mockResolvedValue({
      id: 'org_1',
      paymentId: 'cus_1',
    });
    mockStripe.subscriptions.list.mockResolvedValue({
      data: [{ id: 'sub_live', status: 'trialing' }],
    });

    expect(
      await service.startTrial('cookie', 'org_1', 'user_1', {
        billing: 'TEAM',
        period: 'MONTHLY',
      } as any)
    ).toEqual({ subscribed: true });
    expect(mockStripe.subscriptions.create).not.toHaveBeenCalled();
  });

  it('records a trial that has no card', async () => {
    await service.dispatchWebhook(
      subscriptionEvent('customer.subscription.created', {
        status: 'trialing',
        trial_end: 1793664000,
        ...cardless,
      })
    );

    expect(notificationService.inAppNotification).toHaveBeenCalledWith(
      'org_1',
      'Your free trial has started',
      expect.stringContaining('no credit card needed')
    );

    expect(subscriptionService.createOrUpdateSubscription).toHaveBeenCalledWith(
      'stripe',
      true,
      'u1',
      'cus_1',
      expect.any(Number),
      'STANDARD',
      'MONTHLY',
      null,
      undefined,
      undefined,
      {
        status: 'trialing',
        trialEndsAt: new Date(1793664000 * 1000),
        currentPeriodEnd: null,
        measurementSubscriptionId: 'sub_1',
      }
    );
  });

  it.each([
    ['without the pixel cookies (no analytics consent)', {}, false],
    ['with the pixel cookies', { fbc: 'fb.1.1', fbp: 'fb.1.2' }, true],
  ])('sends the StartTrial pixel event only %s', async (_, cookies, sent) => {
    userService.getUserById.mockResolvedValue({ email: 'a@b.com' });
    trackService.track.mockResolvedValue(undefined);
    const event = subscriptionEvent('customer.subscription.created', {
      status: 'trialing',
      trial_end: 1793664000,
      ...cardless,
    });
    event.data.object.metadata = {
      ...event.data.object.metadata,
      userId: 'user_1',
      ...cookies,
    };
    await service.dispatchWebhook(event);
    await new Promise((resolve) => setImmediate(resolve));

    expect(trackService.track).toHaveBeenCalledTimes(sent ? 1 : 0);
  });

  it('checks only the current subscription default even when another card is newer', async () => {
    mockStripe.paymentMethods.list.mockResolvedValue({
      data: [
        { id: 'pm_old', created: 1 },
        { id: 'pm_new', created: 5 },
      ],
    });
    mockStripe.paymentIntents.create.mockResolvedValue({
      id: 'pi_1',
      status: 'requires_payment_method',
    });
    jest.spyOn(console, 'error').mockImplementation(() => undefined);

    const event = subscriptionEvent('customer.subscription.created', {
      status: 'trialing',
      default_payment_method: 'pm_previous',
    });
    latest = { ...event.data.object, default_payment_method: { id: 'pm_old' } };
    await service.dispatchWebhook(event);

    expect(mockStripe.paymentIntents.create).toHaveBeenCalledWith(
      expect.objectContaining({ payment_method: 'pm_old' }),
      { idempotencyKey: 'postdelegate:trial:sub_1:pm_old' }
    );
    expect(mockStripe.paymentMethods.detach).toHaveBeenCalledWith('pm_old');
    expect(
      subscriptionService.createOrUpdateSubscription
    ).not.toHaveBeenCalled();
  });

  it.each(['authorize', 'release'])(
    'retries a temporary failure to %s a trial card without canceling it',
    async (stage) => {
      jest.spyOn(console, 'error').mockImplementation(() => undefined);
      const event = subscriptionEvent('customer.subscription.created', {
        status: 'trialing',
        default_payment_method: 'pm_trial',
      });
      if (stage === 'authorize') {
        mockStripe.paymentIntents.create.mockRejectedValueOnce(
          new Error('timeout')
        );
      } else {
        mockStripe.paymentIntents.cancel.mockRejectedValueOnce(
          new Error('timeout')
        );
      }
      mockStripe.paymentIntents.create.mockResolvedValue({
        id: 'pi_trial',
        status: 'requires_capture',
      });

      await expect(service.dispatchWebhook(event)).resolves.toEqual({
        retry: true,
      });
      expect(mockStripe.paymentMethods.detach).not.toHaveBeenCalled();
      expect(mockStripe.subscriptions.cancel).not.toHaveBeenCalled();
      expect(
        subscriptionService.createOrUpdateSubscription
      ).not.toHaveBeenCalled();

      await service.dispatchWebhook(event);
      const key = 'postdelegate:trial:sub_1:pm_trial';
      for (const [, options] of mockStripe.paymentIntents.create.mock.calls) {
        expect(options).toEqual({ idempotencyKey: key });
      }
      expect(mockStripe.paymentIntents.cancel).toHaveBeenCalledWith(
        'pi_trial',
        {
          idempotencyKey: `${key}:release`,
        }
      );
      expect(
        subscriptionService.createOrUpdateSubscription
      ).toHaveBeenCalledTimes(1);
    }
  );

  it('still cancels a trial for an explicit card decline', async () => {
    mockStripe.paymentIntents.create.mockRejectedValueOnce({
      type: 'StripeCardError',
    });
    const event = subscriptionEvent('customer.subscription.created', {
      status: 'trialing',
      default_payment_method: 'pm_declined',
    });
    await expect(service.dispatchWebhook(event)).resolves.toEqual({
      ok: false,
    });
    expect(mockStripe.subscriptions.cancel).toHaveBeenCalledWith('sub_1');
    expect(mockStripe.paymentMethods.detach).toHaveBeenCalledWith(
      'pm_declined'
    );
    expect(
      subscriptionService.createOrUpdateSubscription
    ).not.toHaveBeenCalled();
  });

  it.each([
    { status: 'active' },
    { default_payment_method: 'pm_replacement' },
  ])(
    'avoids cancellation when the trial changes during authorization (%j)',
    async (change) => {
      jest.spyOn(console, 'error').mockImplementation(() => undefined);
      const event = subscriptionEvent('customer.subscription.updated', {
        status: 'trialing',
        default_payment_method: 'pm_trial',
      });
      mockStripe.paymentIntents.create.mockImplementationOnce(async () => {
        latest = { ...latest, ...change };
        throw { type: 'StripeCardError' };
      });
      await expect(service.dispatchWebhook(event)).resolves.toEqual({
        retry: true,
      });
      expect(mockStripe.subscriptions.cancel).not.toHaveBeenCalled();
      expect(mockStripe.paymentMethods.detach).not.toHaveBeenCalled();
      expect(
        subscriptionService.createOrUpdateSubscription
      ).not.toHaveBeenCalled();
    }
  );

  it('does not check a second card after cancellation succeeded but detach failed', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const event = subscriptionEvent('customer.subscription.created', {
      status: 'trialing',
      default_payment_method: 'pm_declined',
    });
    mockStripe.paymentIntents.create.mockRejectedValueOnce({
      type: 'StripeCardError',
    });
    mockStripe.paymentMethods.detach.mockRejectedValueOnce(new Error('timeout'));
    await expect(service.dispatchWebhook(event)).resolves.toEqual({
      retry: true,
    });
    latest = { ...latest, status: 'canceled', default_payment_method: 'pm_other' };
    await expect(service.dispatchWebhook(event)).resolves.toEqual({ ok: true });
    expect(mockStripe.paymentIntents.create).toHaveBeenCalledTimes(1);
    expect(mockStripe.subscriptions.cancel).toHaveBeenCalledTimes(1);
    expect(mockStripe.paymentMethods.detach).toHaveBeenCalledTimes(1);
    expect(mockStripe.paymentMethods.detach).toHaveBeenCalledWith('pm_declined');
    expect(
      subscriptionService.createOrUpdateSubscription
    ).not.toHaveBeenCalled();
  });

  it('does not announce a cardless trial that converted before delivery', async () => {
    const event = subscriptionEvent('customer.subscription.created', {
      status: 'trialing',
      ...cardless,
    });
    latest = { ...latest, status: 'active' };
    await service.dispatchWebhook(event);
    expect(notificationService.inAppNotification).not.toHaveBeenCalled();
    expect(subscriptionService.createOrUpdateSubscription.mock.calls[0][1]).toBe(false);
  });

  it('still rejects a card trial that has no card', async () => {
    await service.dispatchWebhook(
      subscriptionEvent('customer.subscription.created', {
        status: 'trialing',
      })
    );

    expect(
      subscriptionService.createOrUpdateSubscription
    ).not.toHaveBeenCalled();
  });

  it('reminds the workspace to add a card before the trial ends', async () => {
    await service.dispatchWebhook(
      subscriptionEvent('customer.subscription.trial_will_end', {
        status: 'trialing',
        trial_end: 1793664000,
        ...cardless,
      })
    );

    expect(notificationService.inAppNotification).toHaveBeenCalledWith(
      'org_1',
      'Your free trial ends soon',
      expect.stringContaining('Add a card')
    );
  });

  it('emails the reminder only to the workspace admins', async () => {
    await service.dispatchWebhook(
      subscriptionEvent('customer.subscription.trial_will_end', {
        status: 'trialing',
        trial_end: 1793664000,
        ...cardless,
      })
    );

    expect(notificationService.inAppNotification).toHaveBeenCalledWith(
      'org_1',
      'Your free trial ends soon',
      expect.any(String)
    );
    expect(notificationService.sendEmailsToOrgAdmins).toHaveBeenCalledWith(
      'org_1',
      'Your free trial ends soon',
      expect.stringContaining('Add a card')
    );
  });

  it('adds what a card keeps and the plan prices to the reminder email only', async () => {
    await service.dispatchWebhook(
      subscriptionEvent('customer.subscription.trial_will_end', {
        status: 'trialing',
        trial_end: 1793664000,
        ...cardless,
      })
    );

    const [, , email] = notificationService.sendEmailsToOrgAdmins.mock.calls[0];
    expect(email).toContain('What a card keeps going');
    expect(email).toContain('<strong>Starter</strong> at $19 a month');
    const [, , inApp] = notificationService.inAppNotification.mock.calls[0];
    expect(inApp).not.toContain('What a card keeps going');
  });

  it('drops the list price from the reminder when a discount applies', async () => {
    await service.dispatchWebhook(
      subscriptionEvent('customer.subscription.trial_will_end', {
        status: 'trialing',
        trial_end: 1793664000,
        ...cardless,
        discounts: ['di_1'],
      })
    );

    const [, , email] = notificationService.sendEmailsToOrgAdmins.mock.calls[0];
    expect(email).not.toContain('at $19 a month');
    expect(email).toContain('plan has a discount');
  });

  describe('auto-apply promotion', () => {
    const autoApply = {
      id: 'promo_1',
      code: 'LAUNCH',
      metadata: {},
      promotion: {
        coupon: { id: 'coupon_1', metadata: { autoapply: 'true' } },
      },
      expires_at: null,
      max_redemptions: null,
      times_redeemed: 0,
    };
    const monthly = (interval: string) => ({
      items: { data: [{ price: { recurring: { interval } } }] },
    });

    beforeEach(() => {
      mockStripe.promotionCodes.list.mockResolvedValue({ data: [autoApply] });
    });

    it('is added to a monthly trial when it is about to convert', async () => {
      await service.dispatchWebhook(
        subscriptionEvent('customer.subscription.trial_will_end', {
          status: 'trialing',
          trial_end: 1793664000,
          discounts: [],
          ...monthly('month'),
          ...cardless,
        })
      );

      expect(mockStripe.subscriptions.update).toHaveBeenCalledWith('sub_1', {
        discounts: [{ promotion_code: 'promo_1' }],
      });
    });

    it('tells the reminder about the offer it just added, from the coupon', async () => {
      mockStripe.promotionCodes.list.mockResolvedValue({
        data: [
          {
            ...autoApply,
            expires_at: null,
            promotion: {
              coupon: {
                id: 'coupon_1',
                metadata: { autoapply: 'true' },
                percent_off: 30,
                duration: 'repeating',
                duration_in_months: 3,
                redeem_by: Date.UTC(2026, 11, 31, 23, 59) / 1000,
              },
            },
          },
        ],
      });

      await service.dispatchWebhook(
        subscriptionEvent('customer.subscription.trial_will_end', {
          status: 'trialing',
          trial_end: 1793664000,
          discounts: [],
          ...monthly('month'),
          ...cardless,
        })
      );

      const [, , email] =
        notificationService.sendEmailsToOrgAdmins.mock.calls[0];
      expect(email).toContain('<strong>Launch offer:</strong> 30% off your first 3 months.');
      expect(email).toContain('applied automatically');
      // the discount is already on the plan, a redeem deadline would mislead
      expect(email).not.toContain('The offer ends');
      expect(email).toContain('plan has a discount');
    });

    it('says nothing about an offer when there is no auto-apply promotion', async () => {
      mockStripe.promotionCodes.list.mockResolvedValue({ data: [] });

      await service.dispatchWebhook(
        subscriptionEvent('customer.subscription.trial_will_end', {
          status: 'trialing',
          trial_end: 1793664000,
          discounts: [],
          ...monthly('month'),
          ...cardless,
        })
      );

      const [, , email] =
        notificationService.sendEmailsToOrgAdmins.mock.calls[0];
      expect(mockStripe.subscriptions.update).not.toHaveBeenCalled();
      expect(email).not.toContain('Launch offer');
      expect(email).toContain('<strong>Starter</strong> at $19 a month');
    });

    it('says nothing about an offer on a yearly trial', async () => {
      await service.dispatchWebhook(
        subscriptionEvent('customer.subscription.trial_will_end', {
          status: 'trialing',
          trial_end: 1793664000,
          discounts: [],
          ...monthly('year'),
          ...cardless,
        })
      );

      const [, , email] =
        notificationService.sendEmailsToOrgAdmins.mock.calls[0];
      expect(email).not.toContain('Launch offer');
    });

    it('is not added again by a late retry after the trial converted', async () => {
      const event = subscriptionEvent('customer.subscription.trial_will_end', {
        status: 'trialing',
        trial_end: 1793664000,
        discounts: [],
        ...monthly('month'),
        ...cardless,
      });
      mockStripe.subscriptions.retrieve.mockResolvedValue({
        ...latest,
        status: 'active',
        discounts: ['di_1'],
      });

      await service.dispatchWebhook(event);

      expect(mockStripe.subscriptions.update).not.toHaveBeenCalled();
    });

    it('is not added to a yearly trial', async () => {
      await service.dispatchWebhook(
        subscriptionEvent('customer.subscription.trial_will_end', {
          status: 'trialing',
          trial_end: 1793664000,
          discounts: [],
          ...monthly('year'),
          ...cardless,
        })
      );

      expect(mockStripe.subscriptions.update).not.toHaveBeenCalled();
    });

    it('is not stacked on a trial that already has a discount', async () => {
      await service.dispatchWebhook(
        subscriptionEvent('customer.subscription.trial_will_end', {
          status: 'trialing',
          trial_end: 1793664000,
          discounts: ['di_1'],
          ...monthly('month'),
          ...cardless,
        })
      );

      expect(mockStripe.subscriptions.update).not.toHaveBeenCalled();
    });

    it('still sends the reminder when the discount cannot be added', async () => {
      jest.spyOn(console, 'error').mockImplementation(() => undefined);
      mockStripe.subscriptions.update.mockRejectedValueOnce(
        new Error('restricted')
      );

      await service.dispatchWebhook(
        subscriptionEvent('customer.subscription.trial_will_end', {
          status: 'trialing',
          trial_end: 1793664000,
          discounts: [],
          ...monthly('month'),
          ...cardless,
        })
      );

      expect(notificationService.sendEmailsToOrgAdmins).toHaveBeenCalled();
    });

    it('is added before a trial is ended early', async () => {
      mockStripe.customers.retrieve.mockResolvedValue({
        invoice_settings: { default_payment_method: 'pm_1' },
      });
      mockStripe.subscriptions.list.mockResolvedValue({
        data: [
          {
            id: 'sub_1',
            status: 'trialing',
            customer: 'cus_1',
            discounts: [],
            ...monthly('month'),
            ...cardless,
          },
        ],
      });
      mockStripe.subscriptions.retrieve.mockResolvedValue({
        latest_invoice: null,
      });

      await service.finishTrial({ paymentId: 'cus_1' } as any);

      expect(mockStripe.subscriptions.update.mock.calls[0]).toEqual([
        'sub_1',
        { discounts: [{ promotion_code: 'promo_1' }] },
      ]);
      expect(mockStripe.subscriptions.update.mock.calls[1]).toEqual([
        'sub_1',
        { trial_end: 'now' },
      ]);
    });

    it('is dropped when switching to yearly, keeping other discounts', async () => {
      const subscriptionService2 = {
        getSubscription: jest.fn().mockResolvedValue({ id: 'local' }),
      };
      const switching = new StripeService(
        subscriptionService2 as any,
        {
          getOrgById: jest
            .fn()
            .mockResolvedValue({ id: 'org_1', paymentId: 'cus_1' }),
        } as any,
        userService as any,
        trackService as any,
        {} as any,
        notificationService as any
      );
      mockStripe.prices.list.mockResolvedValueOnce({
        data: [planPrice('price_team_year', 27600, 'year')],
      });
      mockStripe.subscriptions.list.mockResolvedValue({
        data: [
          {
            id: 'sub_1',
            status: 'active',
            items: { data: [{ id: 'si_1' }] },
          },
        ],
      });
      mockStripe.subscriptions.retrieve.mockImplementation(
        async (id: string, params: any) =>
          params?.expand?.includes('discounts.promotion_code.promotion.coupon')
            ? {
                discounts: [
                  { id: 'di_auto', promotion_code: autoApply },
                  {
                    id: 'di_other',
                    promotion_code: {
                      ...autoApply,
                      id: 'promo_2',
                      metadata: {},
                      promotion: { coupon: { id: 'coupon_2', metadata: {} } },
                    },
                  },
                ],
              }
            : { latest_invoice: null }
      );

      await switching.subscribe(
        'cookie',
        'org_1',
        'user_1',
        {
          billing: 'TEAM',
          period: 'YEARLY',
        } as any,
        false
      );

      expect(mockStripe.subscriptions.update).toHaveBeenCalledWith(
        'sub_1',
        expect.objectContaining({ discounts: [{ discount: 'di_other' }] })
      );
    });
  });

  it('tells a trial with a card when it will be charged, not to add a card', async () => {
    mockStripe.customers.retrieve.mockResolvedValue({
      invoice_settings: { default_payment_method: 'pm_1' },
    });

    await service.dispatchWebhook(
      subscriptionEvent('customer.subscription.trial_will_end', {
        status: 'trialing',
        trial_end: 1793664000,
        ...cardless,
      })
    );

    const [, subject, email] =
      notificationService.sendEmailsToOrgAdmins.mock.calls[0];
    expect(subject).toBe('Your free trial ends soon');
    expect(email).toContain('the card on file will then be charged');
    expect(email).toContain('Starter');
    expect(email).not.toContain('What a card keeps going');
    expect(notificationService.inAppNotification).toHaveBeenCalledTimes(1);
  });

  it('does not tell a trial with a card that is set to cancel it will be charged', async () => {
    mockStripe.customers.retrieve.mockResolvedValue({
      invoice_settings: { default_payment_method: 'pm_1' },
    });

    await service.dispatchWebhook(
      subscriptionEvent('customer.subscription.trial_will_end', {
        status: 'trialing',
        trial_end: 1793664000,
        cancel_at_period_end: true,
        ...cardless,
      })
    );

    expect(notificationService.sendEmailsToOrgAdmins).not.toHaveBeenCalled();
  });

  it('does not remind a trial that is set to cancel', async () => {
    await service.dispatchWebhook(
      subscriptionEvent('customer.subscription.trial_will_end', {
        status: 'trialing',
        trial_end: 1793664000,
        cancel_at_period_end: true,
        ...cardless,
      })
    );

    expect(notificationService.inAppNotification).not.toHaveBeenCalled();
    expect(notificationService.sendEmailsToOrgAdmins).not.toHaveBeenCalled();
  });

  it('never fails the webhook when the reminder cannot be sent', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    notificationService.inAppNotification.mockRejectedValueOnce(
      new Error('email down')
    );

    expect(
      await service.dispatchWebhook(
        subscriptionEvent('customer.subscription.trial_will_end', {
          status: 'trialing',
          trial_end: 1793664000,
          ...cardless,
        })
      )
    ).toEqual({ ok: true });
  });

  it('moves the workspace to FREE and tells it when the trial ended without a card', async () => {
    await service.dispatchWebhook(
      subscriptionEvent('customer.subscription.deleted', {
        status: 'canceled',
        trial_end: 1793664000,
        ended_at: 1793664000,
        ...cardless,
      })
    );

    expect(subscriptionService.deleteSubscription).toHaveBeenCalledWith(
      'cus_1',
      'stripe',
      undefined
    );
    expect(notificationService.inAppNotification).toHaveBeenCalledWith(
      'org_1',
      'Your free trial has ended',
      expect.any(String)
    );
  });

  it('does not send the trial ended notice for a subscription canceled before the trial ended', async () => {
    await service.dispatchWebhook(
      subscriptionEvent('customer.subscription.deleted', {
        status: 'canceled',
        trial_end: 1793664000,
        ended_at: 1793000000,
        ...cardless,
      })
    );

    expect(subscriptionService.deleteSubscription).toHaveBeenCalled();
    expect(notificationService.inAppNotification).not.toHaveBeenCalled();
    expect(notificationService.sendEmailsToOrgAdmins).not.toHaveBeenCalled();
  });

  it('does not send the trial ended notice when a converted subscription is canceled later', async () => {
    await service.dispatchWebhook(
      subscriptionEvent('customer.subscription.deleted', {
        status: 'canceled',
        trial_end: 1793664000,
        ended_at: 1793664000 + 90 * 86400,
        ...cardless,
      })
    );

    expect(subscriptionService.deleteSubscription).toHaveBeenCalled();
    expect(notificationService.inAppNotification).not.toHaveBeenCalled();
    expect(notificationService.sendEmailsToOrgAdmins).not.toHaveBeenCalled();
  });

  it('does not run the card check on a paid subscription', async () => {
    await service.dispatchWebhook(
      subscriptionEvent('customer.subscription.updated', { status: 'active' })
    );

    expect(mockStripe.paymentMethods.list).not.toHaveBeenCalled();
    expect(subscriptionService.createOrUpdateSubscription).toHaveBeenCalled();
  });

  it('does not end a trial early before a card was added', async () => {
    mockStripe.subscriptions.list.mockResolvedValue({
      data: [
        { id: 'sub_1', status: 'trialing', customer: 'cus_1', ...cardless },
      ],
    });

    await expect(
      service.finishTrial({ paymentId: 'cus_1' } as any)
    ).rejects.toThrow();
    expect(mockStripe.subscriptions.update).not.toHaveBeenCalled();
  });

  it('asks for a card while the trial has none', async () => {
    organizationService.getOrgById.mockResolvedValue({ paymentId: 'cus_1' });
    mockStripe.subscriptions.list.mockResolvedValue({
      data: [
        {
          id: 'sub_1',
          status: 'trialing',
          customer: 'cus_1',
          trial_end: 1793664000,
          ...cardless,
        },
      ],
    });

    expect(await service.getRenewalDate('org_1')).toEqual({
      renewsAt: 1793664000,
      trialing: true,
      needsPaymentMethod: true,
    });
  });
});

describe('isTrialing', () => {
  const organizationService = { getOrgById: jest.fn() };
  const service = new StripeService(
    {} as any,
    organizationService as any,
    {} as any,
    {} as any
  );

  beforeEach(() => {
    jest.resetAllMocks();
    jest.spyOn(StripeService.prototype, 'validatedPlan').mockImplementation(async sub => ({ ...sub.metadata, extraChannels: extraChannelsOf(sub) }) as any);
    organizationService.getOrgById.mockResolvedValue({
      id: 'org_1',
      paymentId: 'cus_1',
    });
  });

  const live = (...statuses: string[]) =>
    mockStripe.subscriptions.list.mockResolvedValue({
      data: statuses.map((status, i) => ({ id: `sub_${i}`, status })),
    });

  it('is a trial only while Stripe has the subscription trialing', async () => {
    live('trialing');
    expect(await service.isTrialing('org_1')).toBe(true);
  });

  it.each([['past_due'], ['active'], ['unpaid']])(
    'is not a trial when the subscription is %s',
    async (status) => {
      live(status);
      expect(await service.isTrialing('org_1')).toBe(false);
    }
  );

  it('never sends a user id (a plan an admin set) to Stripe', async () => {
    organizationService.getOrgById.mockResolvedValue({
      id: 'org_1',
      paymentId: 'user_1',
    });
    await service.cancelAllSubscriptions('org_1');
    await expect(service.portalLink('org_1')).rejects.toBeDefined();
    expect(await service.getInvoices('org_1')).toEqual([]);
    expect(await service.getCharges('org_1')).toEqual([]);
    expect(mockStripe.subscriptions.list).not.toHaveBeenCalled();
    expect(mockStripe.billingPortal.sessions.create).not.toHaveBeenCalled();
    expect(mockStripe.charges.list).not.toHaveBeenCalled();
  });

  it('removes the plan as an account deletion when everything is cancelled', async () => {
    const subscriptionService = { deleteSubscription: jest.fn(async () => ({ count: 1 })) };
    const deleting = new StripeService(
      subscriptionService as any,
      organizationService as any,
      {} as any,
      {} as any
    );
    live('active');
    const key = process.env.STRIPE_PUBLISHABLE_KEY;
    process.env.STRIPE_PUBLISHABLE_KEY = 'pk_test';
    await deleting.cancelAllSubscriptions('org_1');
    if (key === undefined) delete process.env.STRIPE_PUBLISHABLE_KEY;
    else process.env.STRIPE_PUBLISHABLE_KEY = key;
    expect(subscriptionService.deleteSubscription).toHaveBeenCalledWith(
      'cus_1',
      'stripe',
      'account_deleted'
    );
  });

  it('is not a trial without a Stripe customer', async () => {
    organizationService.getOrgById.mockResolvedValue({
      id: 'org_1',
      paymentId: 'user_1',
    });
    expect(await service.isTrialing('org_1')).toBe(false);
    expect(mockStripe.subscriptions.list).not.toHaveBeenCalled();
  });
});

describe('currentSubscriptionOf', () => {
  const sub = (id: string, status: string, uniqueId?: string) =>
    ({ id, status, metadata: { uniqueId } } as any);

  it('picks the live subscription that grants the plan, the stored one first', () => {
    expect(
      currentSubscriptionOf(
        [
          sub('sub_new', 'active', 'other'),
          sub('sub_old', 'past_due', 'u1'),
        ],
        'u1'
      )
    ).toEqual({ subscription: sub('sub_old', 'past_due', 'u1'), entitled: true });
    expect(
      currentSubscriptionOf([sub('sub_1', 'canceled'), sub('sub_2', 'trialing')])
        .subscription.id
    ).toBe('sub_2');
  });

  it.each(['unpaid', 'paused', 'incomplete', 'canceled', 'incomplete_expired'])(
    'says a %s subscription grants no plan',
    (status) => {
      expect(currentSubscriptionOf([sub('sub_1', status)])).toEqual({
        subscription: sub('sub_1', status),
        entitled: false,
      });
    }
  );

  it('has no subscription for a customer without one', () => {
    expect(currentSubscriptionOf([])).toEqual({
      subscription: undefined,
      entitled: false,
    });
  });
});

describe('launchOfferOf and launchOfferLine', () => {
  const promotion = (coupon: Record<string, unknown>, expires_at: number | null = null) =>
    ({
      id: 'promo_1',
      code: 'LAUNCH30',
      expires_at,
      promotion: { coupon: { id: 'coupon_1', metadata: {}, ...coupon } },
    }) as any;

  it('reads the discount and the months from Stripe', () => {
    const offer = launchOfferOf(
      promotion(
        {
          percent_off: 30,
          duration: 'repeating',
          duration_in_months: 3,
          redeem_by: Date.UTC(2027, 0, 31) / 1000,
        },
        Date.UTC(2026, 11, 31, 23, 59) / 1000
      )
    );
    expect(offer).toEqual({
      percentOff: 30,
      amountOff: null,
      currency: null,
      duration: 'repeating',
      months: 3,
    });
    expect(launchOfferLine(offer!)).toBe(
      "<p style=\"margin:0 0 16px\"><strong>Launch offer:</strong> 30% off your first 3 months. It's already on your plan and applied automatically when you add a card, no code needed.</p>"
    );
  });

  it('words other coupons from their own data', () => {
    expect(
      launchOfferLine(
        launchOfferOf(
          promotion({ amount_off: 500, currency: 'usd', duration: 'once' })
        )!
      )
    ).toContain('$5 off your first month.');
    const forever = launchOfferLine(
      launchOfferOf(promotion({ percent_off: 10, duration: 'forever' }))!
    );
    expect(forever).toContain('10% off every payment.');
    expect(forever).not.toContain('The offer ends');
  });

  it('is no offer without an expanded coupon that gives something', () => {
    expect(
      launchOfferOf({ promotion: { coupon: 'coupon_1' } } as any)
    ).toBeNull();
    expect(launchOfferOf(promotion({ duration: 'once' }))).toBeNull();
  });
});

describe('trialEndsSoonDetails', () => {
  it('shows the plan of the trial and every paid plan from the pricing', () => {
    const html = trialEndsSoonDetails(
      'STANDARD',
      'MONTHLY',
      false,
      'https://app.test'
    );
    expect(html).toContain('<strong>Starter</strong> at $19 a month');
    for (const plan of ['Starter', 'Team', 'Pro', 'Ultimate']) {
      expect(html).toContain(plan);
    }
    expect(html).not.toContain('FREE');
    expect(html).toContain('https://app.test/billing');
    expect(html).toContain('publishing stops when the trial ends');
    expect(html).not.toMatch(/postiz|open source/i);
  });

  it('uses the yearly price of a yearly trial', () => {
    expect(trialEndsSoonDetails('PRO', 'YEARLY', false)).toContain(
      '<strong>Pro</strong> at $372 a year'
    );
  });

  it('says a discount applies instead of the list price', () => {
    const html = trialEndsSoonDetails('STANDARD', 'MONTHLY', true);
    expect(html).not.toContain('at $19 a month');
    expect(html).toContain('<strong>Starter</strong> plan has a discount');
  });

  it('leaves out the plan line when the plan is unknown', () => {
    const html = trialEndsSoonDetails(undefined, undefined, false);
    expect(html).not.toContain('Your plan is');
    expect(html).toContain('What a card keeps going');
  });
});

describe('extra channels', () => {
  const extraItem = (quantity: number, interval = 'month') => ({
    id: 'si_extra',
    quantity,
    price: {
      id: `price_extra_${interval}`,
      lookup_key: `postdelegate_extra_channel_${interval}`,
      recurring: { interval },
    },
  });
  const planItem = (interval = 'month') => ({
    id: 'si_plan',
    quantity: 1,
    price: {
      id: `price_ultimate_${interval}`,
      lookup_key: `postdelegate_ultimate_${interval}`,
      recurring: { interval },
    },
  });
  const stripeSubscription = (over: Record<string, any> = {}) => ({
    id: 'sub_1',
    status: 'active',
    customer: 'cus_1',
    cancel_at: null,
    latest_invoice: { id: 'in_last' },
    metadata: {
      service: 'gitroom',
      billing: 'ULTIMATE',
      period: 'MONTHLY',
      uniqueId: 'u1',
    },
    items: { data: [planItem()] },
    ...over,
  });

  const subscriptionService = {
    createOrUpdateSubscription: jest.fn(),
    deleteSubscription: jest.fn(),
    getSubscription: jest.fn(),
    getSubscriptionByOrganizationId: jest.fn(),
    getActiveChannelsCount: jest.fn(),
  };
  const organizationService = {
    getOrgById: jest.fn(),
    getOrgByCustomerId: jest.fn(),
  };
  const service = new StripeService(
    subscriptionService as any,
    organizationService as any,
    {} as any,
    {} as any
  );

  beforeEach(() => {
    jest.resetAllMocks();
    jest.spyOn(StripeService.prototype, 'validatedPlan').mockImplementation(async sub => ({ ...sub.metadata, extraChannels: extraChannelsOf(sub) }) as any);
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
    organizationService.getOrgById.mockResolvedValue({
      id: 'org_1',
      paymentId: 'cus_1',
    });
    organizationService.getOrgByCustomerId.mockResolvedValue({
      allowTrial: false,
    });
    subscriptionService.getSubscriptionByOrganizationId.mockResolvedValue({
      provider: 'stripe',
      subscriptionTier: 'ULTIMATE',
      period: 'MONTHLY',
      isLifetime: false,
    });
    subscriptionService.getSubscription.mockResolvedValue({ id: 'local' });
    subscriptionService.getActiveChannelsCount.mockResolvedValue(80);
    mockStripe.subscriptions.retrieve.mockResolvedValue({
      latest_invoice: null,
    });
  });

  const live = (subscription: any) =>
    mockStripe.subscriptions.list.mockResolvedValue({ data: [subscription] });
  const extraPrice = (interval = 'month', unit_amount = 100) =>
    mockStripe.prices.list.mockResolvedValueOnce({
      data: [
        { id: `price_extra_${interval}`, unit_amount, recurring: { interval } },
      ],
    });

  describe('reading the subscription', () => {
    it('counts the quantity of the extra channel item, 0 without it', () => {
      expect(
        extraChannelsOf(
          stripeSubscription({
            items: { data: [planItem(), extraItem(25)] },
          }) as any
        )
      ).toBe(25);
      expect(extraChannelsOf(stripeSubscription() as any)).toBe(0);
      expect(extraChannelsOf({ items: undefined } as any)).toBe(0);
      expect(extraChannelsOf(undefined)).toBe(0);
    });

    it('finds the plan item wherever the extra channel item is', () => {
      expect(
        planItemOf({ items: { data: [extraItem(3), planItem()] } } as any)?.id
      ).toBe('si_plan');
    });
  });

  describe('resolveExtraChannelPrice', () => {
    it('uses the lookup key of the period and checks the amount', async () => {
      extraPrice('year', 960);

      const price = await resolveExtraChannelPrice(
        mockStripe as any,
        'ULTIMATE',
        'YEARLY'
      );

      expect(price?.id).toBe('price_extra_year');
      expect(mockStripe.prices.list).toHaveBeenCalledWith({
        lookup_keys: ['postdelegate_extra_channel_year'],
        active: true,
      });
    });

    it('never creates a price, a wrong amount or no price means none', async () => {
      extraPrice('month', 200);
      expect(
        await resolveExtraChannelPrice(mockStripe as any, 'ULTIMATE', 'MONTHLY')
      ).toBeNull();

      mockStripe.prices.list.mockResolvedValueOnce({ data: [] });
      expect(
        await resolveExtraChannelPrice(mockStripe as any, 'ULTIMATE', 'MONTHLY')
      ).toBeNull();

      expect(mockStripe.prices.create).not.toHaveBeenCalled();
      expect(mockStripe.products.create).not.toHaveBeenCalled();
    });

    it('has no price on a tier without extra channels', async () => {
      expect(
        await resolveExtraChannelPrice(mockStripe as any, 'PRO', 'MONTHLY')
      ).toBeNull();
      expect(mockStripe.prices.list).not.toHaveBeenCalled();
    });
  });

  describe('webhook sync', () => {
    const updated = (object: any) =>
      ({ type: 'customer.subscription.updated', data: { object } } as any);

    it('stores 100 + the extra channels of an Ultimate subscription', async () => {
      mockStripe.subscriptions.retrieve.mockResolvedValue(
        stripeSubscription({ items: { data: [planItem(), extraItem(25)] } })
      );
      await service.dispatchWebhook(
        updated(
          stripeSubscription({ items: { data: [planItem(), extraItem(25)] } })
        )
      );

      expect(mockStripe.subscriptions.retrieve).toHaveBeenCalledWith('sub_1');

      expect(
        subscriptionService.createOrUpdateSubscription
      ).toHaveBeenCalledWith(
        'stripe',
        false,
        'u1',
        'cus_1',
        125,
        'ULTIMATE',
        'MONTHLY',
        null,
        undefined,
        undefined,
        { status: 'active', trialEndsAt: null, currentPeriodEnd: null, measurementSubscriptionId: 'sub_1' }
      );
    });

    it('counts the extra channels on the subscription as it is now, not a late or replayed event', async () => {
      // the event still shows 25, they were lowered to 5 since
      mockStripe.subscriptions.retrieve.mockResolvedValue(
        stripeSubscription({ items: { data: [planItem(), extraItem(5)] } })
      );
      await service.dispatchWebhook(
        updated(
          stripeSubscription({ items: { data: [planItem(), extraItem(25)] } })
        )
      );

      expect(
        subscriptionService.createOrUpdateSubscription.mock.calls[0][4]
      ).toBe(105);
    });

    it('stores the tier, period, status and cancel date of the re-read subscription', async () => {
      mockStripe.subscriptions.retrieve.mockResolvedValue(
        stripeSubscription({
          status: 'past_due',
          cancel_at: 1900000000,
          trial_end: 1800000000,
          metadata: {
            service: 'gitroom',
            billing: 'ULTIMATE',
            period: 'YEARLY',
            uniqueId: 'u1',
          },
          items: { data: [planItem('year'), extraItem(2, 'year')] },
        })
      );
      await service.dispatchWebhook(updated(stripeSubscription()));

      expect(
        subscriptionService.createOrUpdateSubscription
      ).toHaveBeenCalledWith(
        'stripe',
        // a renewal Stripe retries keeps the plan and is no trial
        false,
        'u1',
        'cus_1',
        102,
        'ULTIMATE',
        'YEARLY',
        1900000000,
        undefined,
        undefined,
        {
          status: 'past_due',
          // the trial it once had, as Stripe keeps it
          trialEndsAt: new Date(1800000000 * 1000),
          currentPeriodEnd: null,
        measurementSubscriptionId: 'sub_1',
        }
      );
    });

    it('keeps the trial while Stripe retries the first charge after it', async () => {
      // the period the failed charge is for started when the trial ended
      mockStripe.subscriptions.retrieve.mockResolvedValue(
        stripeSubscription({
          status: 'past_due',
          trial_end: 1800000000,
          items: {
            data: [{ ...planItem(), current_period_start: 1800000000 }],
          },
        })
      );
      await service.dispatchWebhook(updated(stripeSubscription()));

      const call = subscriptionService.createOrUpdateSubscription.mock.calls[0];
      expect(call[1]).toBe(true);
      expect(call[10]).toEqual(expect.objectContaining({ status: 'past_due' }));
    });

    it('treats a past_due renewal of a subscription that paid before as the full plan', async () => {
      // the trial ended a period ago, this period was paid for once already
      mockStripe.subscriptions.retrieve.mockResolvedValue(
        stripeSubscription({
          status: 'past_due',
          trial_end: 1800000000,
          items: {
            data: [{ ...planItem(), current_period_start: 1802592000 }],
          },
        })
      );
      await service.dispatchWebhook(updated(stripeSubscription()));

      expect(
        subscriptionService.createOrUpdateSubscription.mock.calls[0][1]
      ).toBe(false);
    });

    it.each([
      ['trialing', true],
      ['active', false],
      ['past_due', false],
    ])(
      'stores a %s subscription with its status, a trial only while trialing',
      async (status, trial) => {
        mockStripe.subscriptions.retrieve.mockResolvedValue(
          stripeSubscription({
            status,
            items: {
              data: [{ ...planItem(), current_period_end: 1900000000 }],
            },
          })
        );
        await service.dispatchWebhook(updated(stripeSubscription()));

        const call =
          subscriptionService.createOrUpdateSubscription.mock.calls[0];
        expect(call[1]).toBe(trial);
        expect(call[10]).toEqual(
          expect.objectContaining({
            status,
            currentPeriodEnd: new Date(1900000000 * 1000),
          })
        );
        expect(subscriptionService.deleteSubscription).not.toHaveBeenCalled();
      }
    );

    it('drops the plan of a paused subscription like an unpaid one', async () => {
      mockStripe.subscriptions.retrieve.mockResolvedValue(
        stripeSubscription({ status: 'paused' })
      );
      mockStripe.subscriptions.list.mockResolvedValue({ data: [] });
      await service.dispatchWebhook(updated(stripeSubscription()));

      expect(
        subscriptionService.createOrUpdateSubscription
      ).not.toHaveBeenCalled();
      expect(subscriptionService.deleteSubscription).toHaveBeenCalledWith(
        'cus_1',
        'stripe',
      undefined
      );
    });

    it('stores the plan again when a paused subscription is resumed', async () => {
      mockStripe.subscriptions.retrieve.mockResolvedValue(
        stripeSubscription({ status: 'active' })
      );
      await service.dispatchWebhook(updated(stripeSubscription()));

      expect(subscriptionService.createOrUpdateSubscription).toHaveBeenCalled();
    });

    it('never stores an incomplete subscription', async () => {
      mockStripe.subscriptions.list.mockResolvedValue({ data: [] });
      await service.dispatchWebhook(
        updated(stripeSubscription({ status: 'incomplete' }))
      );
      await service.dispatchWebhook({
        type: 'customer.subscription.created',
        data: { object: stripeSubscription({ status: 'incomplete' }) },
      } as any);

      expect(
        subscriptionService.createOrUpdateSubscription
      ).not.toHaveBeenCalled();
      expect(subscriptionService.deleteSubscription).not.toHaveBeenCalled();
    });

    it.each(['canceled', 'incomplete_expired'])(
      'does nothing when the re-read subscription is %s since the event, its deleted event handled it',
      async (status) => {
        mockStripe.subscriptions.retrieve.mockResolvedValue(
          stripeSubscription({ status })
        );
        mockStripe.subscriptions.list.mockResolvedValue({ data: [] });
        expect(
          await service.dispatchWebhook(updated(stripeSubscription()))
        ).toEqual({ ok: true });

        expect(
          subscriptionService.createOrUpdateSubscription
        ).not.toHaveBeenCalled();
        expect(subscriptionService.deleteSubscription).not.toHaveBeenCalled();
      }
    );

    it('drops the plan when the re-read subscription became unpaid since the event', async () => {
      mockStripe.subscriptions.retrieve.mockResolvedValue(
        stripeSubscription({ status: 'unpaid' })
      );
      mockStripe.subscriptions.list.mockResolvedValue({ data: [] });
      await service.dispatchWebhook(updated(stripeSubscription()));

      expect(
        subscriptionService.createOrUpdateSubscription
      ).not.toHaveBeenCalled();
      expect(subscriptionService.deleteSubscription).toHaveBeenCalledWith(
        'cus_1',
        'stripe',
      'payment_failed'
      );
    });

    it('re-reads every tier, so a stale update after a cancellation never brings the plan back', async () => {
      const standard = (status: string) =>
        stripeSubscription({
          status,
          metadata: {
            service: 'gitroom',
            billing: 'STANDARD',
            period: 'MONTHLY',
            uniqueId: 'u1',
          },
        });
      mockStripe.subscriptions.retrieve.mockResolvedValue(standard('canceled'));
      mockStripe.subscriptions.list.mockResolvedValue({ data: [] });
      await service.dispatchWebhook(updated(standard('active')));
      await service.dispatchWebhook({
        type: 'customer.subscription.created',
        data: { object: standard('active') },
      } as any);

      expect(mockStripe.subscriptions.retrieve).toHaveBeenCalledWith('sub_1');
      expect(
        subscriptionService.createOrUpdateSubscription
      ).not.toHaveBeenCalled();
    });

    it('passes a failed write on, so Stripe sends the event again', async () => {
      subscriptionService.createOrUpdateSubscription.mockResolvedValue({
        retry: true,
      });
      expect(
        await service.dispatchWebhook(updated(stripeSubscription()))
      ).toEqual({ retry: true });

      subscriptionService.deleteSubscription.mockResolvedValue({
        count: 0,
        retry: true,
      });
      mockStripe.subscriptions.list.mockResolvedValue({ data: [] });
      expect(
        await service.dispatchWebhook({
          type: 'customer.subscription.deleted',
          data: { object: stripeSubscription({ status: 'canceled' }) },
        } as any)
      ).toEqual({ count: 0, retry: true });
    });

    it('keeps the event count when the subscription cannot be read, never failing the webhook', async () => {
      jest.spyOn(console, 'error').mockImplementation(() => undefined);
      mockStripe.subscriptions.retrieve.mockRejectedValue(new Error('down'));
      await service.dispatchWebhook(
        updated(
          stripeSubscription({ items: { data: [planItem(), extraItem(25)] } })
        )
      );

      expect(
        subscriptionService.createOrUpdateSubscription.mock.calls[0][4]
      ).toBe(125);
    });

    it('keeps 100 for an Ultimate subscription without the item', async () => {
      await service.dispatchWebhook(updated(stripeSubscription()));

      expect(
        subscriptionService.createOrUpdateSubscription.mock.calls[0][4]
      ).toBe(100);
    });

    it('ignores an extra channel item left on a tier without extra channels', async () => {
      await service.dispatchWebhook(
        updated(
          stripeSubscription({
            metadata: {
              service: 'gitroom',
              billing: 'PRO',
              period: 'MONTHLY',
              uniqueId: 'u1',
            },
            items: { data: [planItem(), extraItem(25)] },
          })
        )
      );

      // re-read like every tier, the extra channels item still never counts
      expect(mockStripe.subscriptions.retrieve).toHaveBeenCalledWith('sub_1');
      expect(
        subscriptionService.createOrUpdateSubscription.mock.calls[0][4]
      ).toBe(30);
    });
  });

  describe('getExtraChannels', () => {
    it('shows the quantity, the price and the channels in use', async () => {
      live(stripeSubscription({ items: { data: [planItem(), extraItem(7)] } }));
      extraPrice();

      expect(await service.getExtraChannels('org_1')).toEqual({
        available: true,
        trialing: false,
        extraChannels: 7,
        includedChannels: 100,
        activeChannels: 80,
        unitPrice: 1,
        period: 'MONTHLY',
        max: 900,
      });
    });

    it('is not offered before the Stripe price exists', async () => {
      live(stripeSubscription());
      mockStripe.prices.list.mockResolvedValueOnce({ data: [] });

      expect(await service.getExtraChannels('org_1')).toEqual({
        available: false,
      });
    });

    it.each([
      { provider: 'stripe', subscriptionTier: 'PRO', isLifetime: false },
      { provider: 'stripe', subscriptionTier: 'ULTIMATE', isLifetime: true },
      {
        provider: 'revenuecat',
        subscriptionTier: 'ULTIMATE',
        isLifetime: false,
      },
    ])('is not offered for %o', async (current) => {
      subscriptionService.getSubscriptionByOrganizationId.mockResolvedValue({
        ...current,
        period: 'MONTHLY',
      });

      expect(await service.getExtraChannels('org_1')).toEqual({
        available: false,
      });
      expect(mockStripe.subscriptions.list).not.toHaveBeenCalled();
    });
  });

  describe('setExtraChannels', () => {
    it('adds the item with proration, charging before the change applies', async () => {
      live(stripeSubscription());
      extraPrice();
      mockStripe.subscriptions.update.mockResolvedValue(
        stripeSubscription({ items: { data: [planItem(), extraItem(10)] } })
      );

      expect(await service.setExtraChannels('org_1', 10)).toEqual({
        extraChannels: 10,
        requiresAction: false,
      });

      expect(mockStripe.subscriptions.update).toHaveBeenCalledWith(
        'sub_1',
        {
          proration_behavior: 'always_invoice',
          payment_behavior: 'pending_if_incomplete',
          items: [{ price: 'price_extra_month', quantity: 10 }],
        },
        { idempotencyKey: 'extra-channels-sub_1-in_last-0-10' }
      );
      expect(
        subscriptionService.createOrUpdateSubscription
      ).toHaveBeenCalledWith(
        'stripe',
        false,
        'u1',
        'cus_1',
        110,
        'ULTIMATE',
        'MONTHLY',
        null,
        undefined,
        undefined,
        { status: 'active', trialEndsAt: null, currentPeriodEnd: null, measurementSubscriptionId: 'sub_1' }
      );
    });

    it('changes the quantity of the existing item, a decrease is credited', async () => {
      live(
        stripeSubscription({ items: { data: [planItem(), extraItem(30)] } })
      );
      mockStripe.subscriptions.update.mockResolvedValue(
        stripeSubscription({ items: { data: [planItem(), extraItem(20)] } })
      );

      await service.setExtraChannels('org_1', 20);

      expect(mockStripe.prices.list).not.toHaveBeenCalled();
      expect(mockStripe.subscriptions.update).toHaveBeenCalledWith(
        'sub_1',
        {
          proration_behavior: 'always_invoice',
          items: [{ id: 'si_extra', quantity: 20 }],
        },
        { idempotencyKey: 'extra-channels-sub_1-in_last-30-20' }
      );
      expect(
        subscriptionService.createOrUpdateSubscription.mock.calls[0][4]
      ).toBe(120);
    });

    it('removes the item at 0', async () => {
      live(stripeSubscription({ items: { data: [planItem(), extraItem(5)] } }));
      mockStripe.subscriptions.update.mockResolvedValue(stripeSubscription());

      await service.setExtraChannels('org_1', 0);

      expect(mockStripe.subscriptions.update.mock.calls[0][1].items).toEqual([
        { id: 'si_extra', deleted: true },
      ]);
      expect(
        subscriptionService.createOrUpdateSubscription.mock.calls[0][4]
      ).toBe(100);
    });

    it('is idempotent: the same quantity only re-syncs the limit', async () => {
      live(stripeSubscription({ items: { data: [planItem(), extraItem(5)] } }));

      expect(await service.setExtraChannels('org_1', 5)).toEqual({
        extraChannels: 5,
        requiresAction: false,
      });

      expect(mockStripe.subscriptions.update).not.toHaveBeenCalled();
      expect(
        subscriptionService.createOrUpdateSubscription.mock.calls[0][4]
      ).toBe(105);
    });

    it('blocks going below the channels in use', async () => {
      subscriptionService.getActiveChannelsCount.mockResolvedValue(112);
      live(
        stripeSubscription({ items: { data: [planItem(), extraItem(20)] } })
      );

      await expect(service.setExtraChannels('org_1', 10)).rejects.toThrow(
        'You have 112 active channels, so you need at least 12 extra channels. Disconnect or disable 2 channels first, then lower your extra channels.'
      );
      expect(mockStripe.subscriptions.update).not.toHaveBeenCalled();
    });

    it('allows going down to exactly the channels in use', async () => {
      subscriptionService.getActiveChannelsCount.mockResolvedValue(112);
      live(
        stripeSubscription({ items: { data: [planItem(), extraItem(20)] } })
      );
      mockStripe.subscriptions.update.mockResolvedValue(
        stripeSubscription({ items: { data: [planItem(), extraItem(12)] } })
      );

      await service.setExtraChannels('org_1', 12);

      expect(mockStripe.subscriptions.update).toHaveBeenCalled();
    });

    it('is only for Ultimate', async () => {
      subscriptionService.getSubscriptionByOrganizationId.mockResolvedValue({
        provider: 'stripe',
        subscriptionTier: 'PRO',
        period: 'MONTHLY',
        isLifetime: false,
      });

      await expect(service.setExtraChannels('org_1', 5)).rejects.toThrow(
        'Extra channels are only available on the Ultimate plan.'
      );
      expect(mockStripe.subscriptions.update).not.toHaveBeenCalled();
    });

    it('waits for the trial to end', async () => {
      live(stripeSubscription({ status: 'trialing' }));

      await expect(service.setExtraChannels('org_1', 5)).rejects.toThrow(
        'Extra channels can be added once your trial ends'
      );
      expect(mockStripe.subscriptions.update).not.toHaveBeenCalled();
    });

    it('needs an active subscription', async () => {
      live(stripeSubscription({ status: 'past_due' }));

      await expect(service.setExtraChannels('org_1', 5)).rejects.toThrow(
        'No active subscription found.'
      );
    });

    it('is not sold before the Stripe price exists', async () => {
      live(stripeSubscription());
      mockStripe.prices.list.mockResolvedValueOnce({ data: [] });

      await expect(service.setExtraChannels('org_1', 5)).rejects.toThrow(
        'Extra channels are not available right now'
      );
      expect(mockStripe.subscriptions.update).not.toHaveBeenCalled();
    });

    it('leaves the limit to the webhook while 3D Secure is pending', async () => {
      live(stripeSubscription());
      extraPrice();
      mockStripe.subscriptions.update.mockResolvedValue(
        stripeSubscription({ pending_update: { expires_at: 1 } })
      );
      mockStripe.subscriptions.retrieve.mockResolvedValue({
        latest_invoice: { id: 'in_new' },
      });
      mockStripe.invoices.retrieve.mockResolvedValue({
        id: 'in_new',
        status: 'open',
        payments: {
          data: [
            {
              payment: {
                payment_intent: {
                  status: 'requires_action',
                  client_secret: 'pi_secret',
                },
              },
            },
          ],
        },
      });

      expect(await service.setExtraChannels('org_1', 10)).toEqual({
        extraChannels: 0,
        pending: true,
        requiresAction: true,
        clientSecret: 'pi_secret',
      });
      expect(
        subscriptionService.createOrUpdateSubscription
      ).not.toHaveBeenCalled();
    });

    it('finishes a change that still waits for its payment instead of adding another', async () => {
      live(
        stripeSubscription({
          pending_update: {
            expires_at: 1,
            subscription_items: [extraItem(20)],
          },
        })
      );

      expect(await service.setExtraChannels('org_1', 20)).toEqual({
        extraChannels: 0,
        pending: true,
        requiresAction: false,
      });
      expect(mockStripe.subscriptions.update).not.toHaveBeenCalled();
    });

    it('prices the extra channels on the interval the plan is billed on', async () => {
      live(
        stripeSubscription({
          // metadata says monthly, the plan item is yearly
          items: { data: [planItem('year')] },
        })
      );
      extraPrice('year', 960);
      mockStripe.subscriptions.update.mockResolvedValue(
        stripeSubscription({
          items: { data: [planItem('year'), extraItem(4, 'year')] },
        })
      );

      await service.setExtraChannels('org_1', 4);

      expect(mockStripe.prices.list).toHaveBeenCalledWith({
        lookup_keys: ['postdelegate_extra_channel_year'],
        active: true,
      });
      expect(mockStripe.subscriptions.update.mock.calls[0][1].items).toEqual([
        { price: 'price_extra_year', quantity: 4 },
      ]);
    });

    const declinedInvoice = () =>
      mockStripe.invoices.retrieve.mockResolvedValue({
        id: 'in_new',
        status: 'open',
        payments: {
          data: [
            {
              payment: {
                payment_intent: { status: 'requires_payment_method' },
              },
            },
          ],
        },
      });

    it('voids the invoice of a declined card so a retry can run, and says so', async () => {
      live(stripeSubscription());
      extraPrice();
      mockStripe.subscriptions.update.mockResolvedValue(
        stripeSubscription({ pending_update: { expires_at: 1 } })
      );
      mockStripe.subscriptions.retrieve.mockResolvedValue({
        pending_update: { expires_at: 1 },
        latest_invoice: { id: 'in_new', status: 'open' },
      });
      declinedInvoice();

      await expect(service.setExtraChannels('org_1', 10)).rejects.toThrow(
        'We could not charge your card'
      );
      expect(mockStripe.invoices.voidInvoice).toHaveBeenCalledWith('in_new');
      expect(
        subscriptionService.createOrUpdateSubscription
      ).not.toHaveBeenCalled();
    });

    it('retries a declined change with a new key once its invoice is voided', async () => {
      live(
        stripeSubscription({
          pending_update: {
            expires_at: 1,
            subscription_items: [extraItem(10)],
          },
        })
      );
      mockStripe.subscriptions.retrieve
        // getRequiredActionFromSubscription
        .mockResolvedValueOnce({ latest_invoice: { id: 'in_new' } })
        // voidDeclinedInvoice
        .mockResolvedValueOnce({
          pending_update: { expires_at: 1 },
          latest_invoice: { id: 'in_new', status: 'open' },
        })
        // the subscription after the void, the pending update is gone
        .mockResolvedValueOnce(
          stripeSubscription({ latest_invoice: { id: 'in_new' } })
        );
      declinedInvoice();
      extraPrice();
      mockStripe.subscriptions.update.mockResolvedValue(
        stripeSubscription({ items: { data: [planItem(), extraItem(10)] } })
      );

      expect(await service.setExtraChannels('org_1', 10)).toEqual({
        extraChannels: 10,
        requiresAction: false,
      });
      expect(mockStripe.invoices.voidInvoice).toHaveBeenCalledWith('in_new');
      expect(mockStripe.subscriptions.update.mock.calls[0][2]).toEqual({
        idempotencyKey: 'extra-channels-sub_1-in_new-0-10',
      });
    });

    it('does not void an invoice that only waits for 3D Secure for the same quantity', async () => {
      live(
        stripeSubscription({
          pending_update: {
            expires_at: 1,
            subscription_items: [extraItem(10)],
          },
        })
      );
      mockStripe.subscriptions.retrieve.mockResolvedValue({
        latest_invoice: { id: 'in_new' },
      });
      mockStripe.invoices.retrieve.mockResolvedValue({
        id: 'in_new',
        status: 'open',
        payments: {
          data: [
            {
              payment: {
                payment_intent: {
                  status: 'requires_action',
                  client_secret: 'pi_secret',
                },
              },
            },
          ],
        },
      });

      expect(await service.setExtraChannels('org_1', 10)).toEqual(
        expect.objectContaining({ requiresAction: true })
      );
      expect(mockStripe.invoices.voidInvoice).not.toHaveBeenCalled();
      expect(mockStripe.subscriptions.update).not.toHaveBeenCalled();
    });
  });

  describe('a pending 3D Secure step for another quantity', () => {
    const pendingFor = (quantity: number) =>
      stripeSubscription({
        pending_update: {
          expires_at: 1,
          subscription_items: [extraItem(quantity)],
        },
      });
    const waitingFor3ds = () =>
      mockStripe.invoices.retrieve.mockResolvedValue({
        id: 'in_3ds',
        status: 'open',
        payments: {
          data: [
            {
              payment: {
                payment_intent: {
                  status: 'requires_action',
                  client_secret: 'pi_secret',
                },
              },
            },
          ],
        },
      });

    it('voids the old step and starts fresh', async () => {
      live(pendingFor(10));
      mockStripe.subscriptions.retrieve
        // voidPendingInvoice
        .mockResolvedValueOnce({
          pending_update: { expires_at: 1 },
          latest_invoice: { id: 'in_3ds', status: 'open' },
        })
        // after the void
        .mockResolvedValueOnce(
          stripeSubscription({ latest_invoice: { id: 'in_3ds' } })
        );
      waitingFor3ds();
      extraPrice();
      mockStripe.subscriptions.update.mockResolvedValue(
        stripeSubscription({ items: { data: [planItem(), extraItem(4)] } })
      );

      expect(await service.setExtraChannels('org_1', 4)).toEqual({
        extraChannels: 4,
        requiresAction: false,
      });
      expect(mockStripe.invoices.voidInvoice).toHaveBeenCalledWith('in_3ds');
      expect(mockStripe.subscriptions.update.mock.calls[0][1].items).toEqual([
        { price: 'price_extra_month', quantity: 4 },
      ]);
    });

    it('asks to finish the pending payment when it cannot be voided', async () => {
      live(pendingFor(10));
      mockStripe.subscriptions.retrieve.mockResolvedValue({
        pending_update: { expires_at: 1 },
        latest_invoice: { id: 'in_3ds', status: 'open' },
      });
      mockStripe.invoices.retrieve.mockResolvedValue({
        id: 'in_3ds',
        status: 'open',
        payments: {
          data: [{ payment: { payment_intent: { status: 'processing' } } }],
        },
      });

      await expect(service.setExtraChannels('org_1', 4)).rejects.toThrow(
        'Finish the pending payment for 10 extra channels first, then change the number again.'
      );
      expect(mockStripe.invoices.voidInvoice).not.toHaveBeenCalled();
      expect(mockStripe.subscriptions.update).not.toHaveBeenCalled();
    });
  });

  describe('cancel', () => {
    beforeEach(() => {
      subscriptionService['updateCancelAt'] = jest.fn();
      mockStripe.subscriptions.update.mockResolvedValue({
        cancel_at: 1900000000,
      });
    });

    it('cancels at the period end when the open invoice belongs to a pending extra channels update', async () => {
      live(
        stripeSubscription({
          pending_update: { expires_at: 1 },
          latest_invoice: { id: 'in_new', status: 'open' },
        })
      );

      const result = await service.setToCancel('org_1');

      expect(mockStripe.subscriptions.cancel).not.toHaveBeenCalled();
      expect(subscriptionService.deleteSubscription).not.toHaveBeenCalled();
      expect(mockStripe.subscriptions.update).toHaveBeenCalledWith(
        'sub_1',
        expect.objectContaining({ cancel_at_period_end: true })
      );
      expect(result.cancel_at).toEqual(new Date(1900000000 * 1000));
    });

    it('follows an explicit intent on every subscription, whatever the first one says', async () => {
      mockStripe.subscriptions.list.mockResolvedValue({
        data: [
          stripeSubscription({ id: 'sub_1', cancel_at_period_end: true }),
          stripeSubscription({ id: 'sub_2', cancel_at_period_end: false }),
        ],
      });

      // a second click on "cancel" never reactivates
      await service.setToCancel('org_1', 'cancel');
      expect(mockStripe.subscriptions.update).toHaveBeenCalledTimes(2);
      for (const [, params] of mockStripe.subscriptions.update.mock.calls) {
        expect(params.cancel_at_period_end).toBe(true);
      }

      mockStripe.subscriptions.update.mockClear();
      mockStripe.subscriptions.update.mockResolvedValue({ cancel_at: null });
      const result = await service.setToCancel('org_1', 'reactivate');
      // only the one that was set to cancel changes
      expect(mockStripe.subscriptions.update).toHaveBeenCalledTimes(1);
      expect(mockStripe.subscriptions.update).toHaveBeenCalledWith(
        'sub_1',
        expect.objectContaining({ cancel_at_period_end: false })
      );
      expect(result.cancel_at).toBeUndefined();
    });

    it('reactivates a subscription set to cancel on an explicit date', async () => {
      live(
        stripeSubscription({ cancel_at: 1900000000, cancel_at_period_end: false })
      );
      mockStripe.subscriptions.update.mockResolvedValue({ cancel_at: null });
      const result = await service.setToCancel('org_1', 'reactivate');
      expect(mockStripe.subscriptions.update).toHaveBeenCalledWith(
        'sub_1',
        expect.objectContaining({ cancel_at: '' })
      );
      expect(result).toMatchObject({ action: 'reactivate' });
      expect(result.cancel_at).toBeUndefined();
    });

    it('keeps toggling on the first subscription without an intent', async () => {
      live(stripeSubscription({ cancel_at_period_end: true }));
      mockStripe.subscriptions.update.mockResolvedValue({ cancel_at: null });
      await service.setToCancel('org_1');
      expect(mockStripe.subscriptions.update).toHaveBeenCalledWith(
        'sub_1',
        expect.objectContaining({ cancel_at_period_end: false })
      );
    });

    it('never creates a customer or calls Stripe for a workspace without one', async () => {
      organizationService.getOrgById.mockResolvedValue({
        id: 'org_1',
        paymentId: 'user_1',
      });
      await expect(service.setToCancel('org_1', 'cancel')).rejects.toThrow(
        'No active subscription found'
      );
      expect(mockStripe.subscriptions.list).not.toHaveBeenCalled();
    });

    it('still cancels right away after a failed renewal', async () => {
      live(
        stripeSubscription({
          latest_invoice: { id: 'in_renewal', status: 'open' },
        })
      );

      await service.setToCancel('org_1');

      expect(mockStripe.subscriptions.cancel).toHaveBeenCalledWith('sub_1');
      expect(subscriptionService.deleteSubscription).toHaveBeenCalledWith(
        'cus_1',
        'stripe',
      'payment_failed'
      );
    });
  });

  describe('admin coupons', () => {
    it('finds the plan products from the plan lookup keys', async () => {
      mockStripe.prices.list.mockResolvedValueOnce({
        data: [
          { id: 'p1', product: 'prod_starter' },
          { id: 'p2', product: 'prod_starter' },
          { id: 'p3', product: { id: 'prod_ultimate' } },
        ],
      });

      expect(await planProductIds(mockStripe as any)).toEqual([
        'prod_starter',
        'prod_ultimate',
      ]);
      expect(mockStripe.prices.list.mock.calls[0][0].lookup_keys).toEqual([
        'postdelegate_starter_month',
        'postdelegate_starter_year',
        'postdelegate_team_month',
        'postdelegate_team_year',
        'postdelegate_pro_month',
        'postdelegate_pro_year',
        'postdelegate_ultimate_month',
        'postdelegate_ultimate_year',
      ]);
    });

    it('limits an admin coupon to the plan products, so extra channels keep their price', async () => {
      live(
        stripeSubscription({
          discounts: [],
          items: {
            data: [
              {
                ...planItem(),
                price: { ...planItem().price, product: 'prod_legacy' },
              },
            ],
          },
        })
      );
      mockStripe.invoices.createPreview.mockResolvedValue({ total: 7900 });
      mockStripe.prices.list.mockResolvedValueOnce({
        data: [
          { id: 'p1', product: 'prod_pro' },
          { id: 'p2', product: 'prod_ultimate' },
        ],
      });
      mockStripe.coupons.create.mockResolvedValue({ id: 'coupon_1' });

      expect(
        await service.applyCoupon('org_1', {
          type: 'percentage',
          value: 50,
          months: 3,
        })
      ).toEqual({ applied: true });
      expect(mockStripe.coupons.create).toHaveBeenCalledWith(
        expect.objectContaining({
          percent_off: 50,
          applies_to: {
            products: ['prod_pro', 'prod_ultimate', 'prod_legacy'],
          },
        })
      );
    });
  });

  describe('plan changes', () => {
    const subscribe = (billing: string, period: string) =>
      service.subscribe(
        'cookie',
        'org_1',
        'user_1',
        { billing, period } as any,
        false
      );

    it('drops the extra channels when moving away from Ultimate', async () => {
      live(
        stripeSubscription({ items: { data: [extraItem(12), planItem()] } })
      );
      mockStripe.prices.list.mockResolvedValueOnce({
        data: [planPrice('price_pro_month', 3900)],
      });

      await subscribe('PRO', 'MONTHLY');

      expect(mockStripe.subscriptions.update.mock.calls[0][1]).toEqual(
        expect.objectContaining({
          proration_behavior: 'always_invoice',
          items: [
            { id: 'si_plan', price: 'price_pro_month', quantity: 1 },
            { id: 'si_extra', deleted: true },
          ],
        })
      );
    });

    it('moves the extra channels to the yearly price with the plan', async () => {
      live(
        stripeSubscription({ items: { data: [planItem(), extraItem(12)] } })
      );
      mockStripe.prices.list
        .mockResolvedValueOnce({
          data: [planPrice('price_ultimate_year', 75600, 'year')],
        })
        .mockResolvedValueOnce({
          data: [
            {
              id: 'price_extra_year',
              unit_amount: 960,
              recurring: { interval: 'year' },
            },
          ],
        });
      mockStripe.subscriptions.retrieve.mockResolvedValue({
        discounts: [],
        latest_invoice: null,
      });

      await subscribe('ULTIMATE', 'YEARLY');

      expect(mockStripe.subscriptions.update.mock.calls[0][1].items).toEqual([
        { id: 'si_plan', price: 'price_ultimate_year', quantity: 1 },
        { id: 'si_extra', price: 'price_extra_year', quantity: 12 },
      ]);
    });

    it('blocks a period change when the extra channel price of that period is missing', async () => {
      live(
        stripeSubscription({ items: { data: [planItem(), extraItem(12)] } })
      );
      mockStripe.prices.list
        .mockResolvedValueOnce({
          data: [planPrice('price_ultimate_year', 75600, 'year')],
        })
        .mockResolvedValueOnce({ data: [] });

      expect(await subscribe('ULTIMATE', 'YEARLY')).toEqual({
        error:
          'Your extra channels cannot move to this billing period right now. Remove them first, or contact support.',
      });
      expect(mockStripe.subscriptions.update).not.toHaveBeenCalled();
    });

    describe('during a trial', () => {
      const cardless = {
        trial_settings: { end_behavior: { missing_payment_method: 'cancel' } },
      };
      const trial = (billing: string, over: Record<string, any> = {}) =>
        stripeSubscription({
          status: 'trialing',
          trial_end: 1793664000,
          metadata: {
            service: 'gitroom',
            billing,
            period: 'MONTHLY',
            uniqueId: 'u1',
          },
          ...over,
        });
      const noCard = () =>
        mockStripe.customers.retrieve.mockResolvedValue({
          invoice_settings: { default_payment_method: null },
        });
      const ultimatePrice = () =>
        mockStripe.prices.list.mockResolvedValueOnce({
          data: [planPrice('price_ultimate_month', 7900)],
        });

      it('asks a trial without a card for one before a bigger plan', async () => {
        live(trial('STANDARD', cardless));
        noCard();
        ultimatePrice();

        expect(await subscribe('ULTIMATE', 'MONTHLY')).toEqual({
          needsPaymentMethod: true,
        });
        expect(mockStripe.subscriptions.update).not.toHaveBeenCalled();
      });

      it('moves a trial with a card to the bigger plan, keeping its end date', async () => {
        live(trial('STANDARD', cardless));
        mockStripe.customers.retrieve.mockResolvedValue({
          invoice_settings: { default_payment_method: 'pm_1' },
        });
        ultimatePrice();

        await subscribe('ULTIMATE', 'MONTHLY');

        const update = mockStripe.subscriptions.update.mock.calls[0][1];
        expect(update.items).toEqual([
          { id: 'si_plan', price: 'price_ultimate_month', quantity: 1 },
        ]);
        // the trial is neither ended nor extended, the first charge is the
        // new plan's price on the same day
        expect(update.trial_end).toBeUndefined();
        expect(update.trial_settings).toBeUndefined();
      });

      it('lets a trial without a card move to a smaller plan', async () => {
        live(trial('ULTIMATE', cardless));
        noCard();
        mockStripe.prices.list.mockResolvedValueOnce({
          data: [planPrice('price_starter_month', 1900)],
        });

        await subscribe('STANDARD', 'MONTHLY');

        expect(mockStripe.subscriptions.update.mock.calls[0][1].items).toEqual([
          { id: 'si_plan', price: 'price_starter_month', quantity: 1 },
        ]);
      });

      describe('price preview', () => {
        const prorate = (billing: string, period = 'MONTHLY') =>
          service.prorate('org_1', { billing, period } as any);

        // Stripe answers invoice-upcoming-none: the trial cancels at its end
        it('asks a trial without a card for one before a bigger plan, without an upcoming invoice', async () => {
          live(trial('STANDARD', cardless));
          noCard();
          ultimatePrice();

          expect(await prorate('ULTIMATE')).toEqual({
            price: 0,
            needsPaymentMethod: true,
          });
          expect(mockStripe.invoices.createPreview).not.toHaveBeenCalled();
        });

        it('shows the price at the end of the trial for a smaller plan', async () => {
          live(trial('ULTIMATE', cardless));
          noCard();
          mockStripe.prices.list.mockResolvedValueOnce({
            data: [planPrice('price_starter_year', 18000, 'year')],
          });

          expect(await prorate('STANDARD', 'YEARLY')).toEqual({
            price: 0,
            trialEndPrice: 180,
          });
          expect(mockStripe.invoices.createPreview).not.toHaveBeenCalled();
        });

        it('previews the invoice of a trial with a card', async () => {
          live(trial('STANDARD', cardless));
          mockStripe.customers.retrieve.mockResolvedValue({
            invoice_settings: { default_payment_method: 'pm_1' },
          });
          ultimatePrice();
          mockStripe.invoices.createPreview.mockResolvedValue({
            amount_due: 0,
          });

          expect(await prorate('ULTIMATE')).toEqual({ price: 0 });
          expect(mockStripe.invoices.createPreview).toHaveBeenCalled();
        });
      });

      it('lets a trial that came with a card from checkout move up', async () => {
        live(trial('STANDARD'));
        noCard();
        ultimatePrice();

        await subscribe('ULTIMATE', 'MONTHLY');

        expect(mockStripe.subscriptions.update).toHaveBeenCalled();
      });
    });

    it('leaves a subscription without extra channels as it was', async () => {
      live(stripeSubscription());
      mockStripe.prices.list.mockResolvedValueOnce({
        data: [planPrice('price_pro_month', 3900)],
      });

      await subscribe('PRO', 'MONTHLY');

      expect(mockStripe.subscriptions.update.mock.calls[0][1].items).toEqual([
        { id: 'si_plan', price: 'price_pro_month', quantity: 1 },
      ]);
    });
  });
});

describe('admin growth stats', () => {
  const DAY = 24 * 3600;
  // a fixed "now" and a range of the 30 days before it
  const now = Date.UTC(2026, 10, 5) / 1000;
  const from = new Date((now - 30 * DAY) * 1000);
  const to = new Date(now * 1000);

  const sub = (overrides: Record<string, any> = {}) =>
    ({
      id: 'sub_1',
      status: 'active',
      currency: 'usd',
      created: now - 60 * DAY,
      customer: { id: 'cus_1', invoice_settings: {} },
      default_payment_method: null,
      default_source: null,
      trial_start: null,
      trial_end: null,
      canceled_at: null,
      ended_at: null,
      discounts: [],
      metadata: { service: 'gitroom', billing: 'STANDARD', period: 'MONTHLY' },
      items: {
        data: [
          {
            id: 'si_plan',
            quantity: 1,
            price: {
              id: 'price_starter_month',
              unit_amount: 1900,
              recurring: { interval: 'month', interval_count: 1 },
            },
          },
        ],
      },
      ...overrides,
    } as any);

  const yearly = (unit_amount: number, overrides: Record<string, any> = {}) =>
    sub({
      metadata: { service: 'gitroom', billing: 'TEAM', period: 'YEARLY' },
      items: {
        data: [
          {
            id: 'si_plan',
            quantity: 1,
            price: {
              id: 'price_team_year',
              unit_amount,
              recurring: { interval: 'year', interval_count: 1 },
            },
          },
        ],
      },
      ...overrides,
    });

  const trialing = (overrides: Record<string, any> = {}) =>
    sub({
      status: 'trialing',
      trial_start: now - 2 * DAY,
      trial_end: now + 5 * DAY,
      ...overrides,
    });

  it('counts running trials and the ones with a card', () => {
    const stats = growthStatsOf(
      [
        trialing({ id: 'no_card' }),
        trialing({ id: 'sub_card', default_payment_method: 'pm_1' }),
        trialing({
          id: 'customer_card',
          customer: {
            id: 'cus_2',
            invoice_settings: { default_payment_method: 'pm_2' },
          },
        }),
        trialing({ id: 'deleted_customer', customer: { deleted: true } }),
      ],
      from,
      to,
      now
    );

    expect(stats.supported).toBe(true);
    expect(stats.trialsStarted).toBe(4);
    expect(stats.trialsRunning).toBe(4);
    expect(stats.trialsRunningWithCard).toBe(2);
    expect(stats.paying).toBe(0);
    expect(stats.mrr).toBe(0);
  });

  it('tells a converted trial from an expired one', () => {
    const stats = growthStatsOf(
      [
        // paid when the trial ended
        sub({
          id: 'converted',
          trial_start: now - 10 * DAY,
          trial_end: now - 3 * DAY,
        }),
        // Stripe canceled it at the end of a trial without a card
        sub({
          id: 'expired',
          status: 'canceled',
          trial_start: now - 10 * DAY,
          trial_end: now - 3 * DAY,
          canceled_at: now - 3 * DAY,
          ended_at: now - 3 * DAY + 5,
        }),
        // canceled in the middle of the trial
        sub({
          id: 'canceled_in_trial',
          status: 'canceled',
          trial_start: now - 10 * DAY,
          trial_end: now - 3 * DAY,
          canceled_at: now - 6 * DAY,
          ended_at: now - 6 * DAY,
        }),
        // converted before the range, so not this range's
        sub({
          id: 'old',
          trial_start: now - 50 * DAY,
          trial_end: now - 43 * DAY,
        }),
        // the card was declined when the trial ended: not paying yet
        sub({
          id: 'declined',
          status: 'past_due',
          trial_start: now - 10 * DAY,
          trial_end: now - 3 * DAY,
        }),
        sub({
          id: 'unpaid',
          status: 'unpaid',
          trial_start: now - 10 * DAY,
          trial_end: now - 3 * DAY,
        }),
      ],
      from,
      to,
      now
    );

    expect(stats.trialsStarted).toBe(5);
    expect(stats.trialsConverted).toBe(1);
    expect(stats.trialsExpired).toBe(2);
    expect(stats.paymentFailing).toBe(2);
    // ending trials are not cancellations of paying customers
    expect(stats.cancellations).toBe(0);
    expect(stats.paying).toBe(2);
    expect(stats.mrr).toBe(3800);
  });

  it('leaves out a duplicate the app canceled right away', () => {
    const stats = growthStatsOf(
      [
        trialing({
          id: 'duplicate',
          status: 'canceled',
          created: now - 2 * DAY,
          canceled_at: now - 2 * DAY + 3,
          ended_at: now - 2 * DAY + 3,
        }),
      ],
      from,
      to,
      now
    );

    expect(stats.trialsStarted).toBe(0);
    expect(stats.trialsExpired).toBe(0);
    expect(stats.cancellations).toBe(0);
  });

  it('counts a paid subscription that ended in the range', () => {
    const stats = growthStatsOf(
      [
        // still paying until the period end
        sub({
          id: 'at_period_end',
          canceled_at: now - 2 * DAY,
          cancel_at_period_end: true,
        }),
        sub({ id: 'cancel_at', cancel_at: now + 9 * DAY }),
        sub({
          id: 'ended',
          status: 'canceled',
          canceled_at: now - 4 * DAY,
          ended_at: now - 4 * DAY,
        }),
        // asked to cancel in the range, ended after it
        sub({
          id: 'ended_later',
          status: 'canceled',
          canceled_at: now - 4 * DAY,
          ended_at: now + DAY,
        }),
        // ended before the range
        sub({
          id: 'ended_before',
          status: 'canceled',
          canceled_at: now - 40 * DAY,
          ended_at: now - 40 * DAY,
        }),
        // abandoned checkout
        sub({
          id: 'incomplete',
          status: 'incomplete_expired',
          canceled_at: now - 4 * DAY,
        }),
      ],
      from,
      to,
      now
    );

    expect(stats.cancellations).toBe(1);
    expect(stats.cancelling).toBe(2);
    expect(stats.paying).toBe(2);
  });

  it('spreads a yearly plan over 12 months and groups paying per plan', () => {
    const stats = growthStatsOf(
      [yearly(27600), sub(), sub({ id: 'sub_2', status: 'past_due' })],
      from,
      to,
      now
    );

    // a failing payment is not revenue
    expect(stats.mrr).toBe(2300 + 1900);
    expect(stats.paying).toBe(2);
    expect(stats.paymentFailing).toBe(1);
    expect(stats.payingByPlan).toEqual([
      { tier: 'STANDARD', period: 'MONTHLY', count: 1, mrr: 1900 },
      { tier: 'TEAM', period: 'YEARLY', count: 1, mrr: 2300 },
    ]);
  });

  it('takes the discounts off the monthly revenue', () => {
    const coupon = (c: Record<string, any>, end: number | null = null) => ({
      id: 'di_1',
      end,
      source: { coupon: c },
    });

    expect(
      monthlyAmountOf(sub({ discounts: [coupon({ percent_off: 50 })] }), now)
    ).toBe(950);
    // an amount off a yearly invoice is spread over the year
    expect(
      monthlyAmountOf(
        yearly(27600, { discounts: [coupon({ amount_off: 2400 })] }),
        now
      )
    ).toBe(2100);
    // a discount that already ended is not taken off
    expect(
      monthlyAmountOf(
        sub({ discounts: [coupon({ percent_off: 50 }, now - DAY)] }),
        now
      )
    ).toBe(1900);
    // extra channels count as well, without the plan's discount
    expect(
      monthlyAmountOf(
        sub({
          discounts: [coupon({ percent_off: 50 })],
          items: {
            data: [
              sub().items.data[0],
              {
                id: 'si_extra',
                quantity: 3,
                price: {
                  id: 'price_extra',
                  lookup_key: 'postdelegate_extra_channel_month',
                  unit_amount: 300,
                  recurring: { interval: 'month', interval_count: 1 },
                },
              },
            ],
          },
        }),
        now
      )
    ).toBe(950 + 900);
  });

  describe('getGrowthStats', () => {
    const service = new StripeService(
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any
    );
    const key = process.env.STRIPE_PUBLISHABLE_KEY;

    beforeEach(() => {
      jest.resetAllMocks();
    jest.spyOn(StripeService.prototype, 'validatedPlan').mockImplementation(async sub => ({ ...sub.metadata, extraChannels: extraChannelsOf(sub) }) as any);
      (service as any)._growthSubscriptions = null;
      process.env.STRIPE_PUBLISHABLE_KEY = 'pk_test';
    });

    afterAll(() => {
      process.env.STRIPE_PUBLISHABLE_KEY = key;
    });

    it("pages through every subscription and keeps only this app's", async () => {
      mockStripe.subscriptions.list
        .mockResolvedValueOnce({
          has_more: true,
          data: [
            sub({ id: 'sub_a' }),
            sub({ id: 'sub_other', metadata: { service: 'other-app' } }),
          ],
        })
        .mockResolvedValueOnce({
          has_more: false,
          data: [sub({ id: 'sub_b' }), sub({ id: 'sub_none', metadata: {} })],
        });

      const stats = await service.getGrowthStats(from, to);

      expect(stats.paying).toBe(2);
      expect(mockStripe.subscriptions.list).toHaveBeenCalledTimes(2);
      expect(mockStripe.subscriptions.list.mock.calls[0][0]).toMatchObject({
        status: 'all',
        limit: 100,
      });
      expect(
        mockStripe.subscriptions.list.mock.calls[0][0].starting_after
      ).toBeUndefined();
      expect(
        mockStripe.subscriptions.list.mock.calls[1][0].starting_after
      ).toBe('sub_other');
    });

    it('pages through Stripe once for requests arriving together', async () => {
      mockStripe.subscriptions.list.mockResolvedValue({
        has_more: false,
        data: [sub()],
      });

      const [a, b] = await Promise.all([
        service.getGrowthStats(from, to),
        service.getGrowthStats(from, to),
      ]);

      expect(a.paying).toBe(1);
      expect(b.paying).toBe(1);
      expect(mockStripe.subscriptions.list).toHaveBeenCalledTimes(1);
    });

    it('loads again after a failed load', async () => {
      mockStripe.subscriptions.list
        .mockRejectedValueOnce(new Error('ECONNRESET'))
        .mockResolvedValueOnce({ has_more: false, data: [sub()] });

      await expect(service.getGrowthStats(from, to)).rejects.toThrow(
        'ECONNRESET'
      );
      expect((await service.getGrowthStats(from, to)).paying).toBe(1);
    });

    it('reads the subscriptions from memory on a reload', async () => {
      mockStripe.subscriptions.list.mockResolvedValue({
        has_more: false,
        data: [sub()],
      });

      await service.getGrowthStats(from, to);
      const stats = await service.getGrowthStats(from, to);

      expect(stats.paying).toBe(1);
      expect(mockStripe.subscriptions.list).toHaveBeenCalledTimes(1);
    });

    it('is not supported without Stripe', async () => {
      delete process.env.STRIPE_PUBLISHABLE_KEY;

      const stats = await service.getGrowthStats(from, to);

      expect(stats.supported).toBe(false);
      expect(mockStripe.subscriptions.list).not.toHaveBeenCalled();
    });
  });
});

// A renewal that fails was handled by nobody: Stripe was not subscribed to
// invoice.payment_failed and the switch had no case for it, so a customer whose
// card expired heard nothing until the subscription vanished.
describe('StripeService failed renewal', () => {
  const organizationService = { getOrgByCustomerId: jest.fn() };
  const notificationService = {
    inAppNotification: jest.fn(),
    sendEmailsToOrgAdmins: jest.fn(),
  };
  const service = new StripeService(
    {} as any,
    organizationService as any,
    {} as any,
    { track: jest.fn() } as any,
    {} as any,
    notificationService as any
  );

  const event = (over: any = {}) =>
    ({
      id: 'evt_1',
      type: 'invoice.payment_failed',
      data: { object: { id: 'in_1', ...over } },
    } as any);

  const invoice = (over: any = {}) => ({
    id: 'in_1',
    customer: 'cus_1',
    status: 'open',
    next_payment_attempt: 1793600000,
    ...over,
  });

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.FRONTEND_URL = 'https://app.example.com';
    organizationService.getOrgByCustomerId.mockResolvedValue({ id: 'org-1' });
    mockStripe.invoices.retrieve.mockResolvedValue(invoice());
  });

  it('tells the workspace and the admins, and says when the retry is', async () => {
    await expect(service.paymentFailed(event())).resolves.toEqual({ ok: true });

    expect(notificationService.inAppNotification).toHaveBeenCalledTimes(1);
    expect(notificationService.sendEmailsToOrgAdmins).toHaveBeenCalledTimes(1);
    const [orgId, subject, message] =
      notificationService.inAppNotification.mock.calls[0];
    expect(orgId).toBe('org-1');
    expect(subject).toMatch(/payment/i);
    expect(message).toMatch(/try again/i);
    // the retry date, so the message is actionable
    expect(message).toContain('2026');
  });

  it('dispatches a generated renewal invoice with nested subscription metadata', async () => {
    await expect(
      service.dispatchWebhook(event({
        metadata: {},
        parent: {
          type: 'subscription_details',
          subscription_details: {
            subscription: 'sub_1',
            metadata: { service: 'gitroom' },
          },
        },
      }))
    ).resolves.toEqual({ ok: true });

    expect(notificationService.inAppNotification).toHaveBeenCalledWith(
      'org-1', expect.stringMatching(/payment/i), expect.stringMatching(/try again/i)
    );
    expect(notificationService.sendEmailsToOrgAdmins).toHaveBeenCalledTimes(1);
  });

  it('says the plan will be cancelled when there is no further attempt', async () => {
    mockStripe.invoices.retrieve.mockResolvedValue(
      invoice({ next_payment_attempt: null })
    );

    await service.paymentFailed(event());

    const [, , message] = notificationService.inAppNotification.mock.calls[0];
    expect(message).toMatch(/cancel/i);
    expect(message).not.toMatch(/try again/i);
  });

  // a retried webhook can arrive days later, by which time the card may have
  // worked: alarming the customer then would be worse than silence
  it('stays quiet when the invoice has since been paid', async () => {
    mockStripe.invoices.retrieve.mockResolvedValue(invoice({ status: 'paid' }));

    await expect(service.paymentFailed(event())).resolves.toEqual({ ok: true });

    expect(notificationService.inAppNotification).not.toHaveBeenCalled();
    expect(notificationService.sendEmailsToOrgAdmins).not.toHaveBeenCalled();
  });

  it('stays quiet for an invoice with no organisation behind it', async () => {
    organizationService.getOrgByCustomerId.mockResolvedValue(null);

    await expect(service.paymentFailed(event())).resolves.toEqual({ ok: true });

    expect(notificationService.inAppNotification).not.toHaveBeenCalled();
  });

  it('never throws out of the webhook, whatever Stripe returns', async () => {
    mockStripe.invoices.retrieve.mockRejectedValue(new Error('stripe down'));
    const logged = jest.spyOn(console, 'error').mockImplementation(() => {});

    await expect(service.paymentFailed(event())).resolves.toEqual({ ok: true });

    expect(logged).toHaveBeenCalled();
    logged.mockRestore();
  });

  it('is wired into the webhook switch', () => {
    const source = require('fs').readFileSync(
      require('path').join(__dirname, 'stripe.service.ts'),
      'utf8'
    );
    expect(source).toContain("case 'invoice.payment_failed':");
  });
});

describe('Stripe webhook security boundaries', () => {
  const service = new StripeService({} as any, {} as any, {} as any, {} as any);
  const subscription = () => ({ metadata: { billing: 'STANDARD', period: 'MONTHLY', uniqueId: 'u1' },
    items: { data: [{ quantity: 1, price: { id: 'price_starter' } }] } }) as any;
  const price = { ...planPrice('price_starter', 1900), product: 'prod_starter' };
  beforeEach(() => {
    jest.restoreAllMocks();
    mockStripe.prices.list.mockReset().mockImplementation(async params => ({ data: params.lookup_keys?.[0] === 'postdelegate_starter_month' ? [price] : [] }));
    mockStripe.prices.retrieve.mockReset().mockResolvedValue(price);
    mockStripe.products.list.mockResolvedValue({ data: [] });
    (Sentry.captureMessage as jest.Mock).mockClear();
  });
  it('unlocks the paid plan from the hosted session even if referral tracking fails', async () => {
    const save = jest.fn();
    const writes = {
      getSubscription: jest.fn().mockResolvedValue(null),
      processPaymentEvent: jest.fn(async (_provider, _id, handle) => handle()),
      createOrUpdateSubscription: save,
    };
    const org = { id: 'org_1', paymentId: 'cus_1' };
    const svc = new StripeService(
      writes as any,
      { getOrgById: jest.fn().mockResolvedValue(org) } as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any
    );
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    mockStripe.customers.update.mockRejectedValueOnce(new Error('Unavailable'));
    mockStripe.subscriptions.list.mockResolvedValueOnce({ data: [] });
    mockStripe.checkout.sessions.create.mockClear().mockResolvedValueOnce({
      url: 'https://checkout.stripe.test/session',
    });

    await svc.subscribe(
      'visit_1',
      org.id,
      'user_1',
      { billing: 'STANDARD', period: 'MONTHLY', dub: 'referral' } as any,
      false
    );
    const [session] = mockStripe.checkout.sessions.create.mock.calls[0];
    expect(session.subscription_data).not.toHaveProperty('trial_period_days');
    expect(save).not.toHaveBeenCalled();

    const sub = {
      id: 'sub_1',
      status: 'active',
      cancel_at: null,
      customer: session.customer,
      metadata: session.subscription_data.metadata,
      items: {
        data: session.line_items.map(({ price, quantity }) => ({
          price: { id: price },
          quantity,
        })),
      },
    };
    mockStripe.subscriptions.list.mockResolvedValueOnce({ data: [sub] });
    mockStripe.subscriptions.retrieve.mockResolvedValueOnce(sub);
    await svc.processWebhook({
      id: 'evt_paid',
      type: 'customer.subscription.created',
      data: { object: sub },
    } as any);

    expect(save).toHaveBeenCalledWith(
      'stripe',
      false,
      sub.metadata.uniqueId,
      'cus_1',
      expect.any(Number),
      'STANDARD',
      'MONTHLY',
      null,
      undefined,
      undefined,
      expect.objectContaining({
        status: 'active',
        measurementSubscriptionId: 'sub_1',
      })
    );
  });

  it('accepts catalog-backed metadata', async () => {
    await expect(service.validatedPlan(subscription())).resolves.toMatchObject({ billing: 'STANDARD' });
  });
  it.each(['FREE', 'UNKNOWN', '__proto__'])('rejects invalid tier %s', async billing => {
    const sub = subscription(); sub.metadata.billing = billing;
    await expect(service.validatedPlan(sub)).rejects.toThrow();
  });
  it('rejects forged higher tier or period and unregistered prices', async () => {
    for (const change of [{ billing: 'PRO' }, { period: 'YEARLY' }, { period: 'invalid' }]) {
      const sub = subscription(); Object.assign(sub.metadata, change);
      await expect(service.validatedPlan(sub)).rejects.toThrow();
    }
    mockStripe.prices.list.mockResolvedValue({ data: [] });
    await expect(service.validatedPlan(subscription())).rejects.toThrow();
  });
  it('rejects forged add-on entitlements', async () => {
    const sub = subscription(); sub.items.data.push({ quantity: 100, price: { id: 'forged', lookup_key: 'postdelegate_extra_channel_month' } });
    await expect(service.validatedPlan(sub)).rejects.toThrow();
  });
  it('accepts an inactive historical price of the registered plan product', async () => {
    const sub = subscription(); sub.items.data[0].price.id = 'price_old';
    mockStripe.prices.retrieve.mockResolvedValue({ ...price, id: 'price_old', active: false, unit_amount: 1500 });
    await expect(service.validatedPlan(sub)).resolves.toMatchObject({ billing: 'STANDARD', period: 'MONTHLY' });
  });
  it('recognizes an archived named legacy product after its lookup key is removed', async () => {
    mockStripe.prices.list.mockResolvedValue({ data: [] });
    mockStripe.products.list.mockResolvedValue({ data: [{ id: 'prod_starter', name: 'STANDARD', active: false }] });
    mockStripe.prices.retrieve.mockResolvedValue({ ...price, active: false, unit_amount: 1500 });
    await expect(service.validatedPlan(subscription())).resolves.toMatchObject({ billing: 'STANDARD' });
  });
  it('counts historical add-ons without lookup keys even when the add-on is first', async () => {
    const base = { ...price, id: 'price_old_ultimate', product: 'prod_ultimate', active: false, unit_amount: 6900 };
    const extra = { ...price, id: 'price_old_extra', product: 'prod_extra', active: false, unit_amount: 80, lookup_key: null };
    mockStripe.prices.list.mockImplementation(async params => ({ data: params.lookup_keys[0].includes('extra_channel') ? [extra] : [base] }));
    mockStripe.prices.retrieve.mockImplementation(async id => id === extra.id ? extra : base);
    const sub = { ...subscription(), id: 'sub_old', customer: 'cus_1', status: 'active', metadata: { billing: 'ULTIMATE', period: 'MONTHLY', uniqueId: 'u1' },
      items: { data: [{ quantity: 7, price: extra }, { quantity: 1, price: base }] } } as any;
    const write = jest.fn();
    const svc = new StripeService({ createOrUpdateSubscription: write } as any, {} as any, {} as any, {} as any);
    jest.spyOn(svc, 'checkValidCard').mockResolvedValue(true);
    jest.spyOn(svc as any, 'liveSubscription').mockResolvedValue(sub);
    await svc.updateSubscription({ data: { object: sub } } as any);
    expect(write.mock.calls[0][4]).toBe(107);
  });
  it('does not claim or complete an event rejected by the service metadata filter', async () => {
    const processPaymentEvent = jest.fn(async (_provider, _id, handler) => handler());
    const svc = new StripeService({ processPaymentEvent } as any, {} as any, {} as any, {} as any);
    await expect(svc.processWebhook({ id: 'evt_filtered', type: 'customer.subscription.updated', data: { object: { metadata: {} } } } as any)).resolves.toMatchObject({ ok: true });
    expect(processPaymentEvent).not.toHaveBeenCalled();
  });
  it.each(['customer.subscription.updated', 'customer.subscription.deleted'])('acknowledges, logs and alerts a catalog mismatch on %s without writing entitlements', async type => {
    const processPaymentEvent = jest.fn(async (_provider, _id, handler) => handler());
    const write = jest.fn(); const remove = jest.fn();
    const svc = new StripeService({ processPaymentEvent, createOrUpdateSubscription: write, deleteSubscription: remove } as any, {} as any, {} as any, {} as any);
    const sub = { ...subscription(), id: 'sub_1', customer: 'cus_1', status: 'active', metadata: { service: 'gitroom', billing: 'ULTIMATE', period: 'MONTHLY', uniqueId: 'u1' } };
    jest.spyOn(svc, 'checkValidCard').mockResolvedValue(true);
    jest.spyOn(svc as any, 'liveSubscription').mockResolvedValue(sub);
    jest.spyOn(svc, 'getLiveSubscriptions').mockResolvedValue([sub]);
    const logged = jest.spyOn(console, 'error').mockImplementation(() => {});
    await expect(svc.processWebhook({ id: 'evt_mismatch', type, data: { object: { ...sub, id: type.endsWith('deleted') ? 'sub_deleted' : sub.id } } } as any)).resolves.toMatchObject({ ok: true });
    expect(logged).toHaveBeenCalledWith('stripe_catalog_mismatch', expect.objectContaining({ stripe_event_id: 'evt_mismatch' }));
    expect(Sentry.captureMessage).toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled(); expect(remove).not.toHaveBeenCalled();
  });
  it('deduplicates an event through the persistent ledger boundary', async () => {
    const done = new Set();
    const processPaymentEvent = jest.fn(async (provider, id, handle) => {
      if (done.has(id)) return { ok: true };
      const result = await handle(); done.add(id); return result;
    });
    const svc = new StripeService({ processPaymentEvent } as any, {} as any, {} as any, {} as any);
    const dispatch = jest.spyOn(svc, 'dispatchWebhook').mockResolvedValue({ ok: true });
    const event = { id: 'evt_duplicate', type: 'invoice.payment_succeeded' } as any;
    await svc.processWebhook(event); await svc.processWebhook(event);
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(processPaymentEvent).toHaveBeenCalledTimes(2);
  });
});
