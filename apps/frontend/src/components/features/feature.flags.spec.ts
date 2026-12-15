import {
  nextFeatureCookie,
  normalizeFeatureMode,
  parseFeatureCookie,
  resolveFeatureFlags,
} from './feature.flags';

describe('parity feature flags', () => {
  it('defaults every flag to off', () => {
    const flags = resolveFeatureFlags({});
    expect(Object.values(flags).every((on) => on === false)).toBe(true);
  });
  it('reads off, on and optin', () => {
    expect(normalizeFeatureMode(undefined)).toBe('off');
    expect(normalizeFeatureMode('nope')).toBe('off');
    expect(normalizeFeatureMode(' ON ')).toBe('on');
    expect(normalizeFeatureMode('true')).toBe('on');
    expect(normalizeFeatureMode('opt-in')).toBe('optin');
  });
  it('turns a flag on from its own env var only', () => {
    const flags = resolveFeatureFlags({ PD_FF_BEST_TIMES: 'on' });
    expect(flags.best_times).toBe(true);
    expect(flags.analytics_v2).toBe(false);
    expect(flags.free_plan).toBe(false);
  });
  it.each(['1', 'true', 'opt-in'])('does not show server-gated tools with unsupported mode %s', mode => {
    const flags = resolveFeatureFlags({
      PD_FF_ENGAGEMENT: mode, PD_FF_ADS: mode, PD_FF_MESSAGES: mode, PD_FF_COMMENTS: mode,
    }, 'engagement,ads,messages,comments');
    expect(flags).toMatchObject({ engagement: false, ads: false, messages: false, comments: false });
  });

  it('reads the comments flag from PD_FF_COMMENTS', () => {
    expect(resolveFeatureFlags({}).comments).toBe(false);
    expect(resolveFeatureFlags({ PD_FF_COMMENTS: 'on' }).comments).toBe(true);
    expect(
      resolveFeatureFlags({ PD_FF_COMMENTS: 'optin' }, 'comments').comments
    ).toBe(true);
  });
  it('reads the ads flag from PD_FF_ADS, off by default', () => {
    expect(resolveFeatureFlags({}).ads).toBe(false);
    expect(resolveFeatureFlags({ PD_FF_COMMENTS: 'on' }).ads).toBe(false);
    expect(resolveFeatureFlags({ PD_FF_ADS: 'on' }).ads).toBe(true);
    expect(resolveFeatureFlags({ PD_FF_ADS: 'optin' }).ads).toBe(false);
    expect(resolveFeatureFlags({ PD_FF_ADS: 'optin' }, 'ads').ads).toBe(true);
  });
  it('reads the engagement flag from PD_FF_ENGAGEMENT, separate from comments', () => {
    expect(resolveFeatureFlags({}).engagement).toBe(false);
    expect(resolveFeatureFlags({ PD_FF_COMMENTS: 'on' }).engagement).toBe(false);
    expect(resolveFeatureFlags({ PD_FF_ENGAGEMENT: 'on' }).engagement).toBe(true);
    expect(
      resolveFeatureFlags({ PD_FF_ENGAGEMENT: 'optin' }, 'engagement').engagement
    ).toBe(true);
  });
  it('reads the messages flag from PD_FF_MESSAGES', () => {
    expect(resolveFeatureFlags({}).messages).toBe(false);
    expect(resolveFeatureFlags({ PD_FF_COMMENTS: 'on' }).messages).toBe(false);
    expect(resolveFeatureFlags({ PD_FF_MESSAGES: 'on' }).messages).toBe(true);
    expect(
      resolveFeatureFlags({ PD_FF_MESSAGES: 'optin' }, 'messages').messages
    ).toBe(true);
  });
  it('optin needs the key in the cookie', () => {
    const env = { PD_FF_BEST_TIMES: 'optin', PD_FF_CAMPAIGNS: 'optin' };
    expect(resolveFeatureFlags(env).best_times).toBe(false);
    const flags = resolveFeatureFlags(env, 'best_times, unknown');
    expect(flags.best_times).toBe(true);
    expect(flags.campaigns).toBe(false);
  });
  it('ignores unknown cookie keys', () => {
    expect([...parseFeatureCookie('x,best_times,,y')]).toEqual(['best_times']);
  });
  it('adds link keys to the cookie and clears it with off', () => {
    expect(nextFeatureCookie(undefined, 'best_times')).toBe('best_times');
    expect(nextFeatureCookie('best_times', 'campaigns,bogus')).toBe(
      'best_times,campaigns'
    );
    expect(nextFeatureCookie('best_times', 'off')).toBe('');
  });
});
