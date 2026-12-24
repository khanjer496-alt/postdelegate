// the real service pulls in prisma, the spec only reads route metadata
jest.mock('@gitroom/nestjs-libraries/database/prisma/messages/messages.service', () => ({
  MessagesService: class {},
  MESSAGE_MAX_CHARS: 2000,
  messagesEnabled: () =>
    ['on', 'optin'].includes((process.env.PD_FF_MESSAGES || '').trim().toLowerCase()),
}));

import { NotFoundException } from '@nestjs/common';
import { CHECK_POLICIES_KEY } from '@gitroom/backend/services/auth/permissions/permissions.ability';
import { Sections } from '@gitroom/backend/services/auth/permissions/permission.exception.class';
import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { MessagesController, messagesControllers } from './messages.controller';
import { MESSAGE_MAX_CHARS } from '@gitroom/nestjs-libraries/database/prisma/messages/messages.service';

const routes = Object.getOwnPropertyNames(MessagesController.prototype).filter(
  (name) =>
    name !== 'constructor' &&
    name !== 'check' &&
    typeof (MessagesController.prototype as any)[name] === 'function'
);

describe('MessagesController', () => {
  it('has routes to check', () => {
    expect(routes.length).toBeGreaterThanOrEqual(4);
  });

  // direct messages are private conversations: reading them is admin-only too
  it.each(routes)('%s is admin-only', (name) => {
    const policies = Reflect.getMetadata(
      CHECK_POLICIES_KEY,
      (MessagesController.prototype as any)[name]
    );
    expect(policies).toHaveLength(1);
    expect(policies[0][1]).toBe(Sections.ADMIN);
  });

  it('answers 404 while the flag is off', () => {
    const env = process.env;
    process.env = { ...env, PD_FF_MESSAGES: '' };
    const controller = new MessagesController({ channels: jest.fn() } as any);
    expect(() => controller.channels({ id: 'org-1' } as any)).toThrow(NotFoundException);
    process.env = env;
  });

  it('is registered only while the flag is on', () => {
    const original = process.env.PD_FF_MESSAGES;
    try {
      for (const [flag, count] of [[undefined, 0], ['off', 0], ['on', 1], ['optin', 1]] as const) {
        if (flag === undefined) delete process.env.PD_FF_MESSAGES;
        else process.env.PD_FF_MESSAGES = flag;
        expect(messagesControllers()).toHaveLength(count);
      }
    } finally {
      if (original === undefined) delete process.env.PD_FF_MESSAGES;
      else process.env.PD_FF_MESSAGES = original;
    }
  });

  // the cap counts characters (code points), as the inbox and the platform
  // limits do: an emoji is one, never two
  it('accepts a message up to the largest platform limit in characters', async () => {
    const dto = Reflect.getMetadata('design:paramtypes', MessagesController.prototype, 'send')
      .find((type: any) => type?.name === 'MessageSendDto');
    const check = async (message: string) =>
      (await validate(plainToInstance(dto, { message }))).length;
    expect(await check('😀'.repeat(MESSAGE_MAX_CHARS))).toBe(0);
    expect(await check('a'.repeat(MESSAGE_MAX_CHARS))).toBe(0);
    expect(await check('a'.repeat(MESSAGE_MAX_CHARS + 1))).toBe(1);
  });
});
