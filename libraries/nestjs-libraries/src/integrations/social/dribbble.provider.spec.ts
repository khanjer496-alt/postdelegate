import { DribbbleProvider } from './dribbble.provider';

describe('Dribbble connection recovery', () => {
  afterEach(() => jest.restoreAllMocks());

  it('requires a new sign-in instead of forwarding credentials on refresh', async () => {
    const provider = new DribbbleProvider();
    const request = jest.spyOn(provider as any, 'fetch').mockRejectedValue(new Error('unexpected network call'));
    const result = await provider.refreshToken('stale-local-fixture');
    expect(request).not.toHaveBeenCalled();
    expect(result).toMatchObject({ accessToken: '', refreshToken: '', expiresIn: 0 });
  });
});
