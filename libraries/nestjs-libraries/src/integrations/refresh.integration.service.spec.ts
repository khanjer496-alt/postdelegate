jest.mock('@gitroom/helpers/utils/timer', () => ({
  timer: jest.fn(async () => undefined),
}));

// the refresh service pulls in heavy modules that are not under test
jest.mock('@gitroom/nestjs-libraries/integrations/integration.manager', () => ({
  IntegrationManager: class {},
}));
jest.mock(
  '@gitroom/nestjs-libraries/database/prisma/integrations/integration.service',
  () => ({ IntegrationService: class {} })
);
jest.mock('nestjs-temporal-core', () => ({ TemporalService: class {} }));

import { RefreshIntegrationService } from '@gitroom/nestjs-libraries/integrations/refresh.integration.service';
import { RefreshTransient } from '@gitroom/nestjs-libraries/integrations/social.abstract';
import { timer } from '@gitroom/helpers/utils/timer';

const integration = {
  id: 'int-1',
  organizationId: 'org-A',
  providerIdentifier: 'network',
  token: 'old',
  refreshToken: 'refresh',
  internalId: 'internal',
  rootInternalId: 'internal',
} as any;

const make = (refreshToken: jest.Mock, provider = {}) => {
  const integrationService = {
    getActiveIntegrationById: jest.fn().mockResolvedValue({ token: 'old' }),
    // the concurrency wait loop reads the stored row back: the default is the
    // same unchanged row, so no other flow looks to have refreshed and the
    // loop falls through to flagging, which is what these tests are about
    getIntegrationById: jest.fn().mockResolvedValue({
      token: 'old',
      refreshToken: 'refresh',
      internalId: 'internal',
      providerIdentifier: 'network',
      refreshNeeded: false,
      inBetweenSteps: false,
      deletedAt: null,
      tokenExpiration: null,
    }),
    // the real one pins the write to the token we started from, so it writes
    // nothing once another flow has rotated it. A mock that always reports
    // count 1 would hide the bug this suite exists to catch
    persistRefreshedAuthorization: jest.fn(async (int: any) =>
      int.token === 'old' ? { count: 1 } : { count: 0 }
    ),
    refreshNeeded: jest.fn().mockResolvedValue({ count: 1 }),
    postponeRefresh: jest.fn().mockResolvedValue({ count: 1 }),
    informAboutRefreshError: jest.fn(),
  };
  const manager = {
    getSocialIntegration: jest.fn(() => ({ refreshToken, ...provider })),
  };
  return {
    service: new RefreshIntegrationService(
      manager as any,
      integrationService as any,
      {} as any
    ),
    integrationService,
  };
};

describe('RefreshIntegrationService soft refresh', () => {
  it.each([
    ['throws', jest.fn().mockRejectedValue(new Error('429'))],
    ['returns no token', jest.fn().mockResolvedValue({ accessToken: '' })],
  ])('when the provider %s: false, nothing flagged, notified or saved', async (_, refreshToken) => {
    const { service, integrationService } = make(refreshToken);

    expect(await service.refresh(integration, '', true)).toBe(false);
    expect(integrationService.refreshNeeded).not.toHaveBeenCalled();
    expect(integrationService.informAboutRefreshError).not.toHaveBeenCalled();
    expect(integrationService.persistRefreshedAuthorization).not.toHaveBeenCalled();
  });

  it('saves a successful soft refresh like any other', async () => {
    const { service, integrationService } = make(
      jest.fn().mockResolvedValue({ accessToken: 'new' })
    );

    expect(await service.refresh(integration, '', true)).toEqual({ accessToken: 'new' });
    expect(integrationService.persistRefreshedAuthorization).toHaveBeenCalled();
  });

  it('leaves the channel alone when the token could not be checked', async () => {
    const { service, integrationService } = make(
      jest.fn().mockRejectedValue(new RefreshTransient()),
      { refreshCron: true }
    );

    expect(await service.refresh(integration)).toBe(false);
    expect(integrationService.refreshNeeded).not.toHaveBeenCalled();
    expect(integrationService.informAboutRefreshError).not.toHaveBeenCalled();
    // the next check is a day away, so the refresh workflow keeps sleeping
    // instead of ending on an expired date
    const [org, id, token, until] = integrationService.postponeRefresh.mock.calls[0];
    expect([org, id, token]).toEqual(['org-A', 'int-1', 'old']);
    expect(Math.round((until.getTime() - Date.now()) / 3600000)).toBe(24);
  });

  // a post can ask for a refresh weeks early: the date it is still good until
  // must not come closer
  it('never brings the next check forward', async () => {
    const { service, integrationService } = make(
      jest.fn().mockRejectedValue(new RefreshTransient()),
      { refreshCron: true }
    );
    const tokenExpiration = new Date(Date.now() + 40 * 24 * 3600000);

    expect(await service.refresh({ ...integration, tokenExpiration })).toBe(false);
    expect(integrationService.postponeRefresh.mock.calls[0][3]).toEqual(tokenExpiration);
  });

  // such a channel is only renewed when it is used, once its date has passed:
  // moved a day ahead, nothing would renew it for that day
  it('keeps the date of a channel without a refresh workflow', async () => {
    const { service, integrationService } = make(
      jest.fn().mockRejectedValue(new RefreshTransient())
    );

    expect(await service.refresh(integration)).toBe(false);
    expect(integrationService.postponeRefresh).not.toHaveBeenCalled();
    expect(integrationService.refreshNeeded).not.toHaveBeenCalled();
    expect(integrationService.informAboutRefreshError).not.toHaveBeenCalled();
  });

  // without the new token a scheduled post fails, over a hiccup of a moment
  it.each([
    ['normal', false],
    ['soft', true],
  ])('asks once more on a %s refresh the platform could not answer', async (_, soft) => {
    const refreshToken = jest
      .fn()
      .mockRejectedValueOnce(new RefreshTransient())
      .mockResolvedValueOnce({ accessToken: 'new' });
    const { service, integrationService } = make(refreshToken, { refreshCron: true });

    expect(await service.refresh(integration, '', soft)).toEqual({ accessToken: 'new' });
    expect(refreshToken).toHaveBeenCalledTimes(2);
    expect(timer).toHaveBeenCalledWith(5000);
    expect(integrationService.persistRefreshedAuthorization).toHaveBeenCalled();
    expect(integrationService.postponeRefresh).not.toHaveBeenCalled();
  });

  // the workflows give a refresh ten minutes, and a request that never gets an
  // answer takes five: a second one would leave the post without an outcome
  it('does not ask again after a request that hung', async () => {
    jest.useFakeTimers();
    try {
      const refreshToken = jest.fn(async () => {
        jest.setSystemTime(Date.now() + 5 * 60_000);
        throw new RefreshTransient();
      });
      const { service, integrationService } = make(refreshToken as any);

      expect(await service.refresh(integration)).toBe(false);
      expect(refreshToken).toHaveBeenCalledTimes(1);
      expect(integrationService.refreshNeeded).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  it('flags the channel when the second answer is a refusal', async () => {
    const { service, integrationService } = make(
      jest
        .fn()
        .mockRejectedValueOnce(new RefreshTransient())
        .mockRejectedValueOnce(new Error('revoked'))
    );

    expect(await service.refresh(integration)).toBe(false);
    expect(integrationService.refreshNeeded).toHaveBeenCalledWith('org-A', 'int-1', 'old');
  });

  it('flags nothing on a soft refresh the platform could not answer either', async () => {
    const refreshToken = jest.fn().mockRejectedValue(new RefreshTransient());
    const { service, integrationService } = make(refreshToken, { refreshCron: true });
    expect(await service.refresh(integration, '', true)).toBe(false);
    expect(refreshToken).toHaveBeenCalledTimes(2);
    expect(integrationService.postponeRefresh).not.toHaveBeenCalled();
    expect(integrationService.refreshNeeded).not.toHaveBeenCalled();
    expect(integrationService.informAboutRefreshError).not.toHaveBeenCalled();
  });

  it('still flags the channel when a normal refresh fails', async () => {
    const refreshToken = jest.fn().mockRejectedValue(new Error('revoked'));
    const { service, integrationService } = make(refreshToken);

    expect(await service.refresh(integration)).toBe(false);
    // a refusal is final, only a missing answer is asked for again
    expect(refreshToken).toHaveBeenCalledTimes(1);
    expect(integrationService.refreshNeeded).toHaveBeenCalledWith('org-A', 'int-1', 'old');
    expect(integrationService.informAboutRefreshError).toHaveBeenCalled();
  });

  // the cause is read out in the notification and its email
  it.each([
    ['a workflow cause', 'Please re-authenticate your YouTube account', 'Please re-authenticate your YouTube account'],
    // the placeholder handleErrors leaves when it could not map the response
    ['the unmapped placeholder', 'Unknown Error', ''],
    ['no cause at all', '', ''],
  ])('notifies with %s', async (_, cause, expected) => {
    const { service, integrationService } = make(
      jest.fn().mockRejectedValue(new Error('revoked'))
    );

    expect(await service.refresh(integration, cause)).toBe(false);
    expect(integrationService.informAboutRefreshError).toHaveBeenCalledWith(
      'org-A',
      expect.anything(),
      expected
    );
  });

  it('does not notify again when the channel was already flagged', async () => {
    const { service, integrationService } = make(
      jest.fn().mockResolvedValue({ accessToken: '' })
    );
    integrationService.refreshNeeded.mockResolvedValue({ count: 0 });

    expect(await service.refresh(integration)).toBe(false);
    expect(integrationService.refreshNeeded).toHaveBeenCalled();
    expect(integrationService.informAboutRefreshError).not.toHaveBeenCalled();
  });
});

describe('RefreshIntegrationService concurrent refresh', () => {
  // Two flows can refresh the same channel at once. A provider that rotates
  // the refresh token rejects the second call while the first is still
  // storing its tokens, and flagging the channel on that is wrong: the
  // channel is fine, someone else just got there first.
  it.each([
    ['normal', 'refused', false, jest.fn(async () => false as const)],
    ['normal', 'not answered', false, jest.fn().mockRejectedValue(new RefreshTransient())],
    // two posts of an assistant that are due at the same minute
    ['soft', 'refused', true, jest.fn(async () => false as const)],
    ['soft', 'not answered', true, jest.fn().mockRejectedValue(new RefreshTransient())],
  ])('reuses the tokens the other flow stored when its own %s refresh is %s', async (_, __, soft, refreshToken) => {
    const { service, integrationService } = make(refreshToken, {
      refreshCron: true,
    });
    const inOneHour = new Date(Date.now() + 3600_000);
    integrationService.getIntegrationById.mockResolvedValue({
      token: 'new',
      refreshToken: 'rotated',
      internalId: 'internal',
      providerIdentifier: 'network',
      name: 'Channel',
      profile: 'handle',
      picture: 'pic',
      refreshNeeded: false,
      inBetweenSteps: false,
      deletedAt: null,
      tokenExpiration: inOneHour,
    });

    const result = await service.refresh(integration, '', soft);

    expect(result).toMatchObject({
      accessToken: 'new',
      refreshToken: 'rotated',
      id: 'internal',
    });
    // the other flow already stored them: writing again would be pinned to the
    // token we started from, write nothing, and turn a success into a failure
    expect(
      integrationService.persistRefreshedAuthorization
    ).not.toHaveBeenCalled();
    expect(integrationService.postponeRefresh).not.toHaveBeenCalled();
    expect(integrationService.refreshNeeded).not.toHaveBeenCalled();
    expect(integrationService.informAboutRefreshError).not.toHaveBeenCalled();
  });

  it('still flags when the stored row is the one we already tried', async () => {
    const { service, integrationService } = make(
      jest.fn(async () => false as const)
    );

    expect(await service.refresh(integration)).toBe(false);
    expect(integrationService.refreshNeeded).toHaveBeenCalled();
  });
});
