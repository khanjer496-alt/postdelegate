import '../../../../../test/dom';
import React, { act } from 'react';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { languages } from '@gitroom/react/translation/i18n.config';
import { plainToInstance } from 'class-transformer';
import { BillingSubscribeDto } from '@gitroom/nestjs-libraries/dtos/billing/billing.subscribe.dto';
import {
  billingChoice,
  pricing,
} from '@gitroom/nestjs-libraries/database/prisma/subscriptions/pricing';
import { authHref } from '../../../../../site/src/data/site';
import { EmbeddedBilling } from './embedded.billing';
import { FirstBillingComponent } from './first.billing.component';
import { MainBillingComponent } from './main.billing.component';
import { TrialCountdown } from './trial.banner';
import { TrialPillV2 } from '../new-layout/v2/topbar.v2';

const mockFetch = jest.fn();
const mockConfirm = jest.fn();
const mockLoadStripe = jest.fn(async () => ({}));
const mockToast = jest.fn();
const mockUser = {
  id: 'example-user',
  orgId: 'example-workspace',
  isTrailing: true,
  isLifetime: false,
  role: 'ADMIN',
  tier: pricing.FREE,
  allowTrial: true,
};
jest.mock('@gitroom/helpers/utils/custom.fetch', () => ({
  useFetch: () => mockFetch,
}));
jest.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT:
    () =>
    (_key: string, text: string, options: any = {}) =>
      text.replace(/{{(\w+)}}/g, (_, key) => options[key]),
}));
jest.mock('@gitroom/react/helpers/variable.context', () => ({
  useVariables: () => ({ isGeneral: true, language: 'en', billingEnabled: true }),
}));
jest.mock('@gitroom/react/helpers/delete.dialog', () => ({
  deleteDialog: (...args: any[]) => mockConfirm(...args),
}));
jest.mock('@gitroom/react/toaster/toaster', () => ({
  useToaster: () => ({ show: mockToast }),
}));
jest.mock('@gitroom/frontend/components/layout/user.context', () => ({
  useUser: () => mockUser,
}));
jest.mock('@gitroom/frontend/components/layout/android.twa', () => ({
  useAndroidTwa: () => false,
}));
const mockStripeConfirm = jest.fn();
const mockApply = jest.fn();
let mockState: 'loading' | 'error' | 'success';
let mockElement: 'loading' | 'error' | 'ready';
let mockAmount: string;

jest.mock('@stripe/react-stripe-js/checkout', () => ({
  CheckoutProvider: ({ children }: any) => children,
  PaymentElement: ({ onReady, onLoadError }: any) => {
    React.useEffect(() => {
      if (mockElement === 'ready') onReady();
      if (mockElement === 'error') onLoadError();
    }, [onLoadError, onReady]);
    return null;
  },
  useCheckout: () => ({
    type: mockState,
    checkout: {
      confirm: mockStripeConfirm,
      applyPromotionCode: mockApply,
      total: { total: { amount: mockAmount } },
      recurring: { interval: 'month' },
      lineItems: [{ name: 'Team', unitAmount: { amount: '$29.00' } }],
    },
  }),
}));
jest.mock('@gitroom/frontend/components/layout/mode.component', () => ({
  modeEmitter: { on: jest.fn(), removeListener: jest.fn() },
}));
jest.mock('next/dynamic', () => () => (props: any) =>
  props.secret ? React.createElement(EmbeddedBilling, props) : null
);
jest.mock('next/navigation', () => ({
  useRouter: () => ({ replace: jest.fn() }),
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
jest.mock('@stripe/stripe-js/pure', () => ({ loadStripe: () => mockLoadStripe() }));
jest.mock('react-use-cookie', () => () => ['']);
jest.mock('@gitroom/frontend/components/layout/organization.selector', () => ({
  OrganizationSelector: () => null,
}));
jest.mock('@gitroom/frontend/components/layout/language.component', () => ({
  LanguageComponent: () => null,
}));
jest.mock(
  '@gitroom/frontend/components/new-layout/sentry.feedback.component',
  () => ({ AttachToFeedbackIcon: () => null })
);
jest.mock('@gitroom/frontend/components/ui/logo-text.component', () => ({
  LogoTextComponent: () => null,
}));
jest.mock('@gitroom/frontend/components/layout/loading', () => ({
  __esModule: true,
  default: () => null,
  LoadingComponent: () => null,
}));
jest.mock('@gitroom/frontend/components/layout/logout.component', () => ({
  LogoutComponent: () => null,
}));
jest.mock('@gitroom/frontend/components/layout/invoices.component', () => ({
  InvoicesComponent: () => null,
}));
jest.mock('@gitroom/frontend/components/layout/dubAnalytics', () => ({
  useDubClickId: () => null,
}));
jest.mock(
  '@gitroom/frontend/components/developer/developer.icon.component',
  () => ({ DeveloperIconComponent: () => null })
);
jest.mock('@gitroom/frontend/components/billing/faq.component', () => ({
  FAQComponent: () => null,
}));
jest.mock('@gitroom/helpers/utils/utm.saver', () => ({
  usePulseVisitor: () => null,
  useUtmUrl: () => null,
}));
jest.mock(
  '@gitroom/frontend/components/billing/billing.history.component',
  () => ({})
);
jest.mock(
  '@gitroom/frontend/components/billing/extra.channels.component',
  () => ({})
);
jest.mock('@gitroom/frontend/components/billing/finish.trial', () => ({}));
jest.mock('@gitroom/frontend/components/billing/use.payment.action', () => ({
  usePaymentAction: () => jest.fn(),
}));
jest.mock('@gitroom/frontend/components/layout/new-modal', () => ({
  useModals: () => ({}),
}));
jest.mock('@gitroom/frontend/components/layout/set.timezone', () => ({}));
jest.mock('@gitroom/react/form/textarea', () => ({}));
jest.mock('@gitroom/helpers/utils/use.fire.events', () => ({
  useFireEvents: () => jest.fn(),
}));
jest.mock('@gitroom/react/helpers/use.track', () => ({
  useTrack: () => jest.fn(),
}));

const display = (element: React.ReactElement) =>
  render(
    React.createElement(
      SWRConfig,
      {
        value: {
          provider: () => new Map(),
          dedupingInterval: 0,
          loadingTimeout: 0,
        },
      },
      element
    )
  );

beforeEach(() => {
  mockState = 'success';
  mockElement = 'ready';
  mockAmount = '$29.00';
});

afterEach(() => {
  cleanup();
  mockStripeConfirm.mockReset();
  mockApply.mockReset();
  mockFetch.mockReset();
  mockConfirm.mockReset();
  mockLoadStripe.mockClear();
  mockToast.mockReset();
  mockUser.allowTrial = true;
  mockUser.isLifetime = false;
  window.history.replaceState({}, '', '/');
});

const matrix = ['STANDARD', 'TEAM', 'PRO', 'ULTIMATE'].flatMap((tier) =>
  (['monthly', 'yearly'] as const).flatMap((period) =>
    (['trial', 'pay'] as const).map((intent) => ({ tier, period, intent }))
  )
);

it.each(matrix)(
  'reviews $tier $period $intent without starting anything automatically',
  async ({ tier, period, intent }) => {
    const url = new URL(authHref('ar', intent, pricing[tier].slug, period));
    expect(url.searchParams.get('lang')).toBe('ar');
    const target = url.searchParams.get('returnUrl')!;
    expect(billingChoice(target)?.tier).toBe(tier);
    window.history.replaceState({}, '', target);
    mockFetch.mockImplementation(async () =>
      Response.json({ client_secret: 'example' })
    );
    const ui = display(React.createElement(FirstBillingComponent));
    const yearly = period === 'yearly';
    const amount = yearly
      ? pricing[tier].year_price
      : pricing[tier].month_price;
    const expected = `${pricing[tier].label} · $${amount} / ${
      yearly ? 'year' : 'month'
    }`;
    expect(ui.container.querySelector('bdi')?.textContent).toBe(expected);
    expect(mockFetch).not.toHaveBeenCalled();
    const pay = intent === 'pay';
    const button = ui.getByRole('button', {
      name: pay ? 'Continue to checkout' : 'Start free trial',
    });
    await act(async () => {
      fireEvent.click(button);
    });
    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [path, init] = mockFetch.mock.calls[0];
    expect(path).toBe(pay ? '/billing/embedded' : '/billing/start-trial');
    expect(JSON.parse(init.body)).toEqual({
      billing: tier,
      period: period.toUpperCase(),
      ...(pay ? { skipTrial: true } : {}),
    });
  }
);

it.each(['blocked', 'missing'])('reports a %s Stripe SDK only after the visitor requests checkout', async (problem) => {
  window.history.replaceState({}, '', '/billing?intent=pay&plan=team&period=monthly');
  mockFetch.mockResolvedValueOnce(Response.json({ client_secret: 'example' }));
  if (problem === 'blocked') mockLoadStripe.mockRejectedValueOnce(new Error('blocked'));
  else mockLoadStripe.mockResolvedValueOnce(null);
  const ui = display(React.createElement(FirstBillingComponent));
  expect(mockLoadStripe).not.toHaveBeenCalled();
  fireEvent.click(ui.getByRole('button', { name: 'Continue to checkout' }));
  expect((await ui.findByRole('alert')).textContent).toContain('could not be loaded');
  expect(mockLoadStripe).toHaveBeenCalledTimes(1);
  expect(mockFetch).not.toHaveBeenCalled();
});

const displayCheckout = async (autoApplyCoupon?: string) => {
  window.history.replaceState({}, '', '/billing?intent=pay&plan=team&period=monthly');
  mockFetch.mockResolvedValueOnce(Response.json({
    client_secret: 'example',
    auto_apply_coupon: autoApplyCoupon,
  }));
  const ui = display(React.createElement(FirstBillingComponent));
  await act(async () => {
    fireEvent.click(ui.getByRole('button', { name: 'Continue to checkout' }));
  });
  return ui;
};

it('keeps trial and paid checkout mutually exclusive while the trial is starting', async () => {
  let reject: (error: Error) => void;
  mockFetch.mockReturnValueOnce(new Promise((_, fail) => { reject = fail; }));
  const ui = display(React.createElement(FirstBillingComponent));
  const trial = ui.getByRole('button', { name: 'Start free trial' }) as HTMLButtonElement;
  const skip = ui.getByRole('checkbox') as HTMLInputElement;
  const yearly = ui.getByRole('button', { name: /Yearly/ }) as HTMLButtonElement;
  fireEvent.click(trial);
  expect(trial.disabled && skip.disabled && yearly.disabled).toBe(true);
  fireEvent.click(skip);
  fireEvent.click(yearly);
  expect(ui.queryByText('Continue to checkout')).toBeNull();
  expect(mockFetch).toHaveBeenCalledTimes(1);
  await act(async () => { reject!(new Error('offline')); });
  expect(ui.getByRole('alert').textContent).toContain('could not start');
  expect(trial.disabled || skip.disabled || yearly.disabled).toBe(false);
});

it.each(['session', 'element'])(
  'waits for the payment %s and reports a failure',
  async (stage) => {
    if (stage === 'session') mockState = 'loading';
    else mockElement = 'loading';
    const loading = await displayCheckout();
    expect(loading.getByRole('status').textContent).toBe('Loading');
    expect(loading.queryByRole('button', { name: /Pay Now/ })).toBeNull();
    loading.unmount();
    if (stage === 'session') mockState = 'error';
    else mockElement = 'error';
    const failed = await displayCheckout();
    expect(failed.getByRole('alert').textContent).toContain(
      'could not be loaded'
    );
    expect(failed.queryByRole('button', { name: /Pay Now/ })).toBeNull();
    expect(mockStripeConfirm).not.toHaveBeenCalled();
  }
);

it('shows Stripe’s total, locks duplicate confirmation and allows a deliberate retry after an error', async () => {
  let reject: (error: Error) => void;
  mockStripeConfirm
    .mockReturnValueOnce(
      new Promise((_, fail) => {
        reject = fail;
      })
    )
    .mockResolvedValueOnce({
      type: 'error',
      error: { message: 'Check the card number' },
    })
    .mockResolvedValueOnce({ type: 'success' });
  const ui = await displayCheckout();
  const pay = ui.getByRole('button', {
    name: /Pay Now.*\$29.00/,
  }) as HTMLButtonElement;
  expect(ui.container.textContent).not.toContain('never be charged');
  expect(mockStripeConfirm).not.toHaveBeenCalled();
  const controls = [
    ui.getByRole('button', { name: /Yearly/ }),
    ui.getByRole('button', { name: /Pro/ }),
    ui.getByRole('checkbox'),
    ui.getByRole('button', { name: 'Have a discount coupon?' }),
  ] as HTMLButtonElement[];
  fireEvent.click(pay);
  for (const control of controls) {
    expect(control.disabled).toBe(true);
    fireEvent.click(control);
  }
  expect(ui.getByText('Team · $29 / month')).toBeTruthy();
  expect(ui.queryByText('Start free trial')).toBeNull();
  expect(mockFetch).toHaveBeenCalledTimes(1);
  expect(pay.isConnected).toBe(true);
  fireEvent.submit(pay.form!);
  expect(mockStripeConfirm).toHaveBeenCalledTimes(1);
  expect(pay.disabled).toBe(true);
  await act(async () => {
    reject!(new Error('private error details'));
  });
  expect(ui.getByRole('alert').textContent).toBe(
    'An error occurred. Please try again.'
  );
  expect(pay.disabled).toBe(false);
  expect(controls.every((control) => !control.disabled)).toBe(true);
  await act(async () => {
    fireEvent.click(pay);
  });
  expect(ui.getByRole('alert').textContent).toBe('Check the card number');
  await act(async () => {
    fireEvent.click(pay);
  });
  expect(ui.queryByRole('alert')).toBeNull();
  expect(pay.disabled).toBe(true);
  expect(mockStripeConfirm).toHaveBeenCalledTimes(3);
  expect(controls.every((control) => control.disabled)).toBe(true);
});

it('waits for the automatic discount and shows the updated total before enabling payment', async () => {
  let finish: (result: { type: string }) => void;
  mockApply.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    })
  );
  const ui = await displayCheckout('EXAMPLE');
  expect(mockApply).toHaveBeenCalledWith('EXAMPLE');
  const submit = ui.container.querySelector<HTMLButtonElement>(
    'button[type="submit"]'
  )!;
  expect(submit.disabled).toBe(true);
  fireEvent.submit(submit.form!);
  expect(mockStripeConfirm).not.toHaveBeenCalled();
  await act(async () => {
    mockAmount = '$20.30';
    finish!({ type: 'success' });
  });
  expect(ui.getByRole('button', { name: /Pay Now.*\$20.30/ })).toBe(submit);
  expect(submit.disabled).toBe(false);
  expect(mockStripeConfirm).not.toHaveBeenCalled();
});

it('puts the first post, price and card terms before the trial action and plan grid', () => {
  const now = jest.spyOn(Date, 'now').mockReturnValue(
    new Date('2026-12-12T12:00:00').getTime()
  );
  try {
    const ui = display(React.createElement(FirstBillingComponent));
    const start = ui.getByRole('button', { name: 'Start free trial' });
    const change = ui.getByRole('link', { name: 'Change plan' });
    const grid = ui.container.querySelector(change.getAttribute('href')!)!;
    const following = window.Node.DOCUMENT_POSITION_FOLLOWING;
    for (const detail of [
      ui.getByRole('heading', { name: 'Start your 7-day free trial' }),
      ui.getByText('Next, connect a channel and schedule your first post.'),
      ui.getByText('Starter · $19 / month'),
      ui.getByText(/No card needed.*workspace pauses/),
      ui.getByText('First payment on Dec 19, 2026 only if you add a card.'),
      change,
    ]) {
      expect(detail.compareDocumentPosition(start) & following).toBeTruthy();
    }
    expect(start.compareDocumentPosition(grid) & following).toBeTruthy();
    expect(grid.contains(ui.getByText('Choose a Plan'))).toBe(true);
    expect(grid.parentElement?.classList.contains('tablet:flex-col')).toBe(true);
    expect(grid.parentElement?.classList.contains('tablet:flex-col-reverse')).toBe(false);
    expect(mockFetch).not.toHaveBeenCalled();
  } finally {
    now.mockRestore();
  }
});

it('keeps the chosen tier and period through opt-out and back without submitting', async () => {
  const ui = display(React.createElement(FirstBillingComponent));
  fireEvent.click(ui.getByText('Yearly'));
  fireEvent.click(ui.getByText('Pro'));
  expect(ui.getByText('Pro · $372 / year')).toBeTruthy();
  fireEvent.click(ui.getByRole('checkbox'));
  expect(ui.queryByText('Start free trial')).toBeNull();
  expect(ui.getByText('Continue to checkout')).toBeTruthy();
  expect(ui.getByText(/First payment today/)).toBeTruthy();
  fireEvent.click(ui.getByRole('checkbox'));
  expect(ui.getByText('Pro · $372 / year')).toBeTruthy();
  expect(ui.queryByText('Continue to checkout')).toBeNull();
  expect(mockFetch).not.toHaveBeenCalled();

  mockFetch.mockImplementationOnce(async () => Response.json({ trialUsed: true }));
  await act(async () => {
    fireEvent.click(ui.getByRole('button', { name: 'Start free trial' }));
  });
  expect(mockFetch).toHaveBeenCalledTimes(1);
  const [url, init] = mockFetch.mock.calls[0];
  expect(url).toBe('/billing/start-trial');
  expect(JSON.parse(init.body)).toEqual({ billing: 'PRO', period: 'YEARLY' });
});

it.each(languages)('supplies the first trial and checkout copy in %s', (language) => {
  const copy = require('../../../../../libraries/react-shared-libraries/src/translation/locales/' +
    language + '/translation.json');
  for (const key of [
    'billing_start_free_trial_title', 'billing_trial_next_step', 'billing_change_plan',
    'billing_trial_card_terms', 'billing_start_free_trial', 'billing_skip_trial',
    'billing_first_payment', 'billing_continue_checkout',
  ]) expect(copy[key]?.trim()).toBeTruthy();
  expect(copy.billing_trial_first_payment).toContain('{{date}}');
});

it('does not grant a second trial and asks for a fresh confirmation after switching tiers', async () => {
  mockUser.allowTrial = false;
  window.history.replaceState(
    {},
    '',
    '/billing?intent=trial&plan=pro&period=yearly'
  );
  mockFetch.mockImplementation(async () =>
    Response.json({ client_secret: 'example' })
  );
  const ui = display(React.createElement(FirstBillingComponent));
  expect(ui.queryByRole('checkbox')).toBeNull();
  expect(ui.queryByText('Start free trial')).toBeNull();
  await act(async () => {
    fireEvent.click(ui.getByText('Continue to checkout'));
  });
  expect(mockFetch).toHaveBeenCalledTimes(1);
  fireEvent.click(ui.getByText('Starter'));
  expect(mockFetch).toHaveBeenCalledTimes(1);
  expect(ui.getByText('Continue to checkout')).toBeTruthy();
});

it('respects the opt-out on alternate billing and cancels without creating a session', async () => {
  window.history.replaceState(
    {},
    '',
    '/billing?intent=trial&plan=pro&period=yearly'
  );
  mockFetch.mockImplementation(async () => Response.json({ error: 'mock' }));
  mockConfirm.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  const ui = display(React.createElement(MainBillingComponent, {}));
  fireEvent.click(ui.getByRole('checkbox'));
  const purchase = ui.getAllByRole('button', { name: 'Purchase' })[2];
  await act(async () => {
    fireEvent.click(purchase);
  });
  expect(mockConfirm.mock.calls[0][0]).toContain('Pro at $372 / year');
  expect(
    mockFetch.mock.calls.some(([_, options]) => options?.method === 'POST')
  ).toBe(false);
  await act(async () => {
    fireEvent.click(purchase);
  });
  const sends = mockFetch.mock.calls.filter(
    ([_, options]) => options?.method === 'POST'
  );
  expect(sends).toHaveLength(1);
  expect(sends[0][0]).toBe('/billing/subscribe');
  expect(JSON.parse(sends[0][1].body)).toMatchObject({
    billing: 'PRO',
    period: 'YEARLY',
    skipTrial: true,
  });
});

it('does not copy the trial opt-out flag into Stripe metadata', () => {
  const body = plainToInstance(BillingSubscribeDto, {
    billing: 'PRO',
    period: 'YEARLY',
    skipTrial: true,
  });
  expect({ ...body }).not.toHaveProperty('skipTrial');
  expect(body.billing).toBe('PRO');
});

it('skips renewal in the top bar and billing page for a lifetime grant', () => {
  mockUser.isLifetime = true;
  const ui = display(
    React.createElement(
      React.Fragment,
      null,
      React.createElement(TrialPillV2),
      React.createElement(MainBillingComponent, {})
    )
  );
  expect(mockFetch).not.toHaveBeenCalled();
  expect(ui.container.textContent).toBe('');
});

it('still loads the trial reminder for an ordinary workspace', async () => {
  mockFetch.mockResolvedValueOnce(
    Response.json({ trialing: true, renewsAt: 1900000000, needsPaymentMethod: true })
  );
  const ui = display(React.createElement(TrialPillV2));
  expect(await ui.findByRole('link')).toBeTruthy();
  expect(mockFetch).toHaveBeenCalledWith('/billing/renewal');
});

it('re-enables Add card after a portal error and after an unusable response', async () => {
  mockFetch
    .mockResolvedValueOnce(
      Response.json({
        trialing: true,
        renewsAt: 1900000000,
        needsPaymentMethod: true,
      })
    )
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(Response.json({}))
    .mockResolvedValueOnce(Response.json({ portal: '#portal' }));
  const ui = display(React.createElement(TrialCountdown));
  const add = (await ui.findByRole('button', {
    name: /Add card/,
  })) as HTMLButtonElement;
  for (let i = 0; i < 3; i++) {
    fireEvent.click(add);
    await waitFor(() => expect(add.disabled).toBe(false));
  }
  expect(mockToast).toHaveBeenCalledTimes(2);
  expect(window.location.hash).toBe('#portal');
});
