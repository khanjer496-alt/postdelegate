import '../../../../../test/dom';
import React, { act } from 'react';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { plainToInstance } from 'class-transformer';
import { BillingSubscribeDto } from '@gitroom/nestjs-libraries/dtos/billing/billing.subscribe.dto';
import {
  billingChoice,
  pricing,
} from '@gitroom/nestjs-libraries/database/prisma/subscriptions/pricing';
import { authHref } from '../../../../../site/src/data/site';
import { FirstBillingComponent } from './first.billing.component';
import { MainBillingComponent } from './main.billing.component';
import { TrialCountdown } from './trial.banner';
import { TrialPillV2 } from '../new-layout/v2/topbar.v2';

const mockFetch = jest.fn();
const mockConfirm = jest.fn();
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
jest.mock('next/dynamic', () => () => () => null);
jest.mock('next/navigation', () => ({
  useRouter: () => ({ replace: jest.fn() }),
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
jest.mock('@stripe/stripe-js/pure', () => ({ loadStripe: async () => ({}) }));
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

afterEach(() => {
  cleanup();
  mockFetch.mockReset();
  mockConfirm.mockReset();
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
