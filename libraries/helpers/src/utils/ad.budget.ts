// Ad budgets travel in the minor unit of the ad account's currency, like the
// Meta Marketing API counts them: cents for USD, but whole units for the
// currencies Meta lists with an offset of 1. Shared by the Ads view and the
// server, so the amount a customer confirms is the amount that is sent.
const WHOLE_UNIT_CURRENCIES = [
  'CLP', 'COP', 'CRC', 'HUF', 'ISK', 'IDR', 'JPY', 'KRW', 'PYG', 'TWD', 'VND',
];

export const minorUnitFactor = (currency: string) =>
  WHOLE_UNIT_CURRENCIES.includes((currency || '').toUpperCase()) ? 1 : 100;

// "12.50" USD -> 1250; NaN when it is not an amount
export const toMinorUnits = (amount: string | number, currency: string) => {
  const value = Number(String(amount).replace(',', '.'));
  return Number.isFinite(value) && value >= 0
    ? Math.round(value * minorUnitFactor(currency))
    : NaN;
};

export const formatMinor = (amount: number, currency: string, locale?: string) => {
  const value = amount / minorUnitFactor(currency);
  try {
    return new Intl.NumberFormat(locale || 'en-US', {
      style: 'currency',
      currency,
    }).format(value);
  } catch (err) {
    return `${value} ${currency}`;
  }
};
