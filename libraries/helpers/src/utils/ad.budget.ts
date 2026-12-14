// Ad budgets travel in the minor unit of the ad account's currency, like the
// Meta Marketing API counts them: cents for USD, but whole units for the
// currencies Meta lists with an offset of 1. Shared by the Ads view and the
// server, so the amount a customer confirms is the amount that is sent.
const WHOLE_UNIT_CURRENCIES = [
  'CLP', 'COP', 'CRC', 'HUF', 'ISK', 'IDR', 'JPY', 'KRW', 'PYG', 'TWD', 'VND',
];

export const minorUnitFactor = (currency: string) =>
  WHOLE_UNIT_CURRENCIES.includes((currency || '').toUpperCase()) ? 1 : 100;

// "12.50" or "12,50" USD -> 1250; NaN when it is not a plain amount, so
// "1,000" is refused rather than read as 1.00
export const toMinorUnits = (amount: string | number, currency: string) => {
  const text = String(amount).trim();
  if (!/^\d+([.,]\d+)?$/.test(text)) return NaN;
  return Math.round(Number(text.replace(',', '.')) * minorUnitFactor(currency));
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
