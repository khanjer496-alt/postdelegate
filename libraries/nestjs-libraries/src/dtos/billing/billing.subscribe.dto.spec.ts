import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { BillingSubscribeDto } from '@gitroom/nestjs-libraries/dtos/billing/billing.subscribe.dto';

describe('BillingSubscribeDto', () => {
  it('keeps only the checkout fields that belong in subscription metadata', () => {
    const dto = plainToInstance(BillingSubscribeDto, {
      billing: 'TEAM',
      period: 'YEARLY',
      from: 'slideshow-maker',
      service: 'other',
      userId: 'other-user',
      skipTrial: true,
      trial_period_days: 90,
      unexpected: { value: 'ignored' },
      utm: 'a'.repeat(500),
      datafast_session_id: 'session_1',
      fbp: 'fb.1.2',
    });

    expect({ ...dto }).toEqual({
      billing: 'TEAM',
      period: 'YEARLY',
      from: 'slideshow-maker',
      utm: 'a'.repeat(500),
      datafast_session_id: 'session_1',
      fbp: 'fb.1.2',
    });
  });

  it.each([
    'utm',
    'dub',
    'datafast_session_id',
    'datafast_visitor_id',
    'fbc',
    'fbp',
  ])('drops malformed %s attribution before calling Stripe', (key) => {
    for (const value of [
      false,
      10,
      {},
      ['invalid'],
      'x'.repeat(501),
      '\uD800',
    ]) {
      const dto = plainToInstance(BillingSubscribeDto, { [key]: value });
      expect(dto[key]).toBeUndefined();
    }
  });

  const pulseVisitor = (pulse_vid: unknown) =>
    plainToInstance(BillingSubscribeDto, {
      billing: 'STANDARD',
      period: 'MONTHLY',
      pulse_vid,
    }).pulse_vid;

  it('keeps a Pulse visitor id', () => {
    expect(pulseVisitor('0123456789abcdef0123456789abcdef')).toBe(
      '0123456789abcdef0123456789abcdef'
    );
  });

  it.each([
    '0123456789ABCDEF0123456789ABCDEF',
    '0123456789abcdef',
    '0123456789abcdef0123456789abcdef0',
    'x123456789abcdef0123456789abcdef',
    '<script>',
    12,
    ['0123456789abcdef0123456789abcdef'],
    undefined,
  ])('drops %p', (value) => {
    expect(pulseVisitor(value)).toBeUndefined();
  });
});
