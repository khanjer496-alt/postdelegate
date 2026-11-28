// the real service pulls in every social provider, the spec only needs the shape
jest.mock('@gitroom/nestjs-libraries/database/prisma/waitlist/waitlist.service', () => ({ WaitlistService: class {} }));

import { UnsupportedMediaTypeException } from '@nestjs/common';
import { PublicWaitlistController } from '@gitroom/backend/api/routes/public.waitlist.controller';

describe('PublicWaitlistController', () => {
  const body = {
    email: 'someone@example.com',
    network: 'instagram',
    consent: true as const,
  };

  it('takes JSON only, so another site cannot post it without a preflight', () => {
    const service = { join: jest.fn(async () => ({ ok: true })) };
    const controller = new PublicWaitlistController(service as any);

    for (const type of [undefined, 'text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data']) {
      expect(() => controller.join(type, body)).toThrow(
        UnsupportedMediaTypeException
      );
    }
    expect(service.join).not.toHaveBeenCalled();
  });

  it('hands a JSON body to the service', async () => {
    const service = { join: jest.fn(async () => ({ ok: true })) };
    const controller = new PublicWaitlistController(service as any);

    await expect(
      controller.join('application/json; charset=utf-8', body)
    ).resolves.toEqual({ ok: true });
    expect(service.join).toHaveBeenCalledWith(body);
  });
});
