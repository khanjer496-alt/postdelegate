// No contact with Apple, payment providers, Redis or a real account.
jest.mock('@gitroom/backend/services/auth/providers/apple.provider', () => ({
  revokeAppleGrant: jest.fn(),
}));
jest.mock('@gitroom/backend/services/auth/auth.service', () => ({
  AuthService: class {},
}));
jest.mock(
  '@gitroom/backend/services/auth/permissions/permissions.service',
  () => ({ PermissionsService: class {} })
);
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
jest.mock(
  '@gitroom/nestjs-libraries/database/prisma/ai-credentials/ai.credential.service',
  () => ({ AiCredentialService: class {} })
);
jest.mock('@gitroom/nestjs-libraries/services/payment/payment.service', () => ({
  PaymentService: class {},
}));
jest.mock('@gitroom/nestjs-libraries/track/track.service', () => ({
  TrackService: class {},
}));

import { UsersController } from './users.controller';
import { revokeAppleGrant } from '@gitroom/backend/services/auth/providers/apple.provider';

describe('Account deletion and Apple access', () => {
  const user = {
    id: 'id',
    providerName: 'APPLE',
    providerId: 'subject',
  } as any;
  const request = { cookies: {}, headers: {} } as any;
  const response = {
    header: jest.fn(),
    cookie: jest.fn(),
    status: jest.fn().mockReturnThis(),
    send: jest.fn(),
  } as any;
  const users = {
    getIosDeleteAccountInfo: jest.fn(),
    requestIosErasure: jest.fn(),
    assertCanDeleteAccount: jest.fn(),
    getOrgsToDeleteForAccount: jest
      .fn()
      .mockResolvedValue([{ id: 'workspace' }]),
    deleteAccount: jest.fn(),
  };
  const payments = { cancelAllSubscriptions: jest.fn() };
  const controller = new UsersController(
    null,
    payments as any,
    null,
    null,
    users as any,
    null,
    null,
    null
  );

  beforeEach(() => jest.clearAllMocks());

  const ios = {
    cookies: {},
    headers: {
      auth: 'session',
      showorg: 'org',
      'x-postdelegate-client': 'ios-native',
    },
  } as any;
  const org = { id: 'org' } as any;
  const consent = {
    expectedAccountId: 'id',
    expectedWorkspaceId: 'org',
    confirm: 'DELETE',
  };

  it('uses the authenticated iPhone scope and acknowledges only the committed request', async () => {
    await controller.getDeleteAccountInfo(user, org, ios);
    expect(users.getIosDeleteAccountInfo).toHaveBeenCalledWith('id', 'org');
    users.requestIosErasure.mockImplementationOnce((_user, _org, cancel) =>
      cancel('private')
    );
    await controller.deleteIosAccount(user, org, ios, response, consent);
    expect(users.requestIosErasure).toHaveBeenCalledWith(
      user,
      'org',
      expect.any(Function),
      false
    );
    expect(payments.cancelAllSubscriptions).toHaveBeenCalledWith('private');
    expect(users.deleteAccount).not.toHaveBeenCalled();
    expect(response.header).toHaveBeenCalledWith(
      'X-PostDelegate-Erasure',
      'requested'
    );
    expect(response.header).toHaveBeenCalledWith('logout', 'true');
    expect(revokeAppleGrant).toHaveBeenCalledWith('subject');
  });

  it('acknowledges pending review without logout, cookies, billing or Apple revocation', async () => {
    users.requestIosErasure.mockResolvedValueOnce('pending-review');
    await controller.deleteIosAccount(user, org, ios, response, {
      ...consent,
      manualReviewConfirmed: true,
    });
    expect(users.requestIosErasure).toHaveBeenCalledWith(
      user,
      'org',
      expect.any(Function),
      true
    );
    expect(response.status).toHaveBeenCalledWith(202);
    expect(response.header.mock.calls).toEqual([
      ['X-PostDelegate-Erasure', 'pending-review'],
    ]);
    expect(response.cookie).not.toHaveBeenCalled();
    expect(payments.cancelAllSubscriptions).not.toHaveBeenCalled();
    expect(revokeAppleGrant).not.toHaveBeenCalled();
  });

  it.each([
    [{ ...consent, manualReviewConfirmed: 'true' }, ios, 400],
    [{ ...consent, confirm: true }, ios, 400],
    [{ ...consent, expectedAccountId: 'other' }, ios, 409],
    [{ ...consent, expectedWorkspaceId: 'other' }, ios, 409],
    [consent, { ...ios, headers: { ...ios.headers, showorg: undefined } }, 409],
    [consent, { ...ios, headers: { ...ios.headers, auth: undefined } }, 403],
    [consent, { ...ios, cookies: { impersonate: 'someone' } }, 403],
    [consent, request, 403],
  ])(
    'rejects missing consent, stale targets and unsupported sessions %#',
    async (body, req, status) => {
      await expect(
        controller.deleteIosAccount(user, org, req, response, body)
      ).rejects.toMatchObject({ status });
      expect(users.requestIosErasure).not.toHaveBeenCalled();
      expect(payments.cancelAllSubscriptions).not.toHaveBeenCalled();
      expect(response.header).not.toHaveBeenCalled();
    }
  );

  it('never acknowledges, revokes or logs out if request persistence fails', async () => {
    users.requestIosErasure.mockRejectedValueOnce(
      new Error('queue unavailable')
    );
    await expect(
      controller.deleteIosAccount(user, org, ios, response, consent)
    ).rejects.toThrow('queue unavailable');
    expect(revokeAppleGrant).not.toHaveBeenCalled();
    expect(response.header).not.toHaveBeenCalled();
  });

  it.each(['manual', 'complete'])(
    'commits deletion before giving the app a %s result',
    async (status) => {
      (revokeAppleGrant as jest.Mock).mockResolvedValueOnce(status);
      await controller.deleteAccount(user, request, response);
      expect(revokeAppleGrant).toHaveBeenCalledWith('subject');
      expect(users.deleteAccount.mock.invocationCallOrder[0]).toBeLessThan(
        (revokeAppleGrant as jest.Mock).mock.invocationCallOrder[0]
      );
      expect(response.header).toHaveBeenCalledWith(
        'X-PostDelegate-Apple-Revocation',
        status
      );
      expect(response.header).toHaveBeenCalledWith('logout', 'true');
    }
  );

  it('keeps Apple authorization if shared workspaces prevent deletion', async () => {
    users.assertCanDeleteAccount.mockRejectedValueOnce(
      new Error('shared workspace')
    );
    await expect(
      controller.deleteAccount(user, request, response)
    ).rejects.toThrow('shared workspace');
    expect(payments.cancelAllSubscriptions).not.toHaveBeenCalled();
    expect(users.deleteAccount).not.toHaveBeenCalled();
    expect(revokeAppleGrant).not.toHaveBeenCalled();
  });

  it('never revokes a non-Apple account or when impersonating', async () => {
    await controller.deleteAccount(
      { ...user, providerName: 'GOOGLE' },
      request,
      response
    );
    await expect(
      controller.deleteAccount(
        user,
        { ...request, cookies: { impersonate: 'id' } },
        response
      )
    ).rejects.toThrow('impersonating');
    expect(revokeAppleGrant).not.toHaveBeenCalled();
    expect(users.deleteAccount).toHaveBeenCalledTimes(1);
  });
});
