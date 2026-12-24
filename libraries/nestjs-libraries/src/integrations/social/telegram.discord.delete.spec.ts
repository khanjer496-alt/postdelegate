jest.mock('node-telegram-bot-api', () => {
  const bot = { deleteMessage: jest.fn() };
  const TelegramBot = jest.fn(() => bot);
  (TelegramBot as any).bot = bot;
  return TelegramBot;
});
jest.mock('@gitroom/nestjs-libraries/dtos/webhooks/webhook.url.validator', () => ({
  isSafePublicHttpsUrl: jest.fn(async () => true),
}));

import 'reflect-metadata';
import TelegramBot from 'node-telegram-bot-api';
import { TelegramProvider } from '@gitroom/nestjs-libraries/integrations/social/telegram.provider';
import { DiscordProvider } from '@gitroom/nestjs-libraries/integrations/social/discord.provider';
import {
  BadBody,
  MissingPermission,
  PlatformLimit,
} from '@gitroom/nestjs-libraries/integrations/social.abstract';

const bot = (TelegramBot as any).bot as { deleteMessage: jest.Mock };
const telegramError = (code: number, description: string) =>
  Object.assign(new Error(`ETELEGRAM: ${code} ${description}`), {
    response: { statusCode: code, body: { ok: false, error_code: code, description } },
  });

afterEach(() => {
  jest.restoreAllMocks();
  bot.deleteMessage.mockReset();
});

describe('Telegram deletes a published message', () => {
  it('deletes the message in the channel chat with the bot', async () => {
    bot.deleteMessage.mockResolvedValue(true);
    await new TelegramProvider().deletePublishedPost('brand', '-100123', '42');
    expect(bot.deleteMessage).toHaveBeenCalledWith('-100123', 42);
  });

  it('refuses a thread up front when any message is over 47 hours old, so it is never half deleted', () => {
    const provider = new TelegramProvider();
    const hours = (h: number) => new Date(Date.now() - h * 3600 * 1000);
    const reply = { releaseId: '43', publishedMediaCount: 0, publishDate: hours(2) };
    const root = { releaseId: '42', publishedMediaCount: 0, publishDate: hours(49) };
    expect(provider.deletePublishedRefusal(reply)).toBeUndefined();
    expect(provider.deletePublishedRefusal(root)).toMatch(/48 hours/);
    expect(provider.deletePublishedRefusal({ releaseId: '42', publishedMediaCount: 0, publishDate: hours(46) })).toBeUndefined();
  });

  it('tells the dialog about the 48 hour limit', () => {
    expect(new TelegramProvider().deleteOnPlatformNotice).toMatch(/48 hours/);
  });

  it('refuses an album up front, it only knows the first message', () => {
    const provider = new TelegramProvider();
    expect(provider.deletePublishedRefusal({ releaseId: '42', publishedMediaCount: 2, image: '[{"path":"a"},{"path":"b"}]' })).toMatch(/album/);
    expect(provider.deletePublishedRefusal({ releaseId: '42', publishedMediaCount: 1, image: '[{"path":"a"}]' })).toBeUndefined();
    expect(provider.deletePublishedRefusal({ releaseId: '42', publishedMediaCount: 0, image: null })).toBeUndefined();
    expect(provider.deletePublishedRefusal({ releaseId: '42', publishedMediaCount: 2, image: '[]' })).toMatch(/album/);
    expect(provider.deletePublishedRefusal({ releaseId: '42', image: null })).toMatch(/unknown/);
  });

  it.each([
    [telegramError(400, "Bad Request: message can't be deleted"), MissingPermission, '48 hours'],
    [telegramError(429, 'Too Many Requests: retry after 5'), PlatformLimit, 'limiting'],
    [telegramError(403, 'Forbidden: bot was kicked from the channel chat'), MissingPermission, 'admin'],
    [telegramError(400, 'Bad Request: message to delete not found'), BadBody, 'could not find'],
  ])('never reports %s as deleted', async (error, type, message) => {
    bot.deleteMessage.mockRejectedValue(error);
    const result = new TelegramProvider().deletePublishedPost('brand', '-100123', '42');
    await expect(result).rejects.toBeInstanceOf(type);
    await expect(result).rejects.toThrow(message);
  });
});

describe('Discord deletes a published message', () => {
  const answers = (answer: (method: string) => number) => {
    const calls: string[][] = [];
    jest.spyOn(globalThis, 'fetch').mockImplementation(async (url: any, options: any = {}) => {
      calls.push([options.method, String(url)]);
      const status = answer(options.method);
      return { ok: status < 300, status, text: async () => '{}' } as any;
    });
    return calls;
  };
  const published = (url: string) => ({ releaseId: '333', releaseURL: url });
  const inChannel = published('https://discord.com/channels/900/111/333');

  it('deletes the message in the channel of its link (a thread for a comment)', async () => {
    const calls = answers(() => 204);
    await new DiscordProvider().deletePublishedPost('900', 'token', '333', {} as any, inChannel);
    expect(calls).toEqual([['DELETE', 'https://discord.com/api/channels/111/messages/333']]);
  });

  it("never deletes outside the channel's server or without its link", async () => {
    const calls = answers(() => 204);
    const provider = new DiscordProvider();
    await expect(
      provider.deletePublishedPost('900', 't', '333', {} as any, published('https://discord.com/channels/901/111/333'))
    ).rejects.toBeInstanceOf(BadBody);
    await expect(provider.deletePublishedPost('900', 't', '333', {} as any, published(''))).rejects.toBeInstanceOf(BadBody);
    expect(calls).toHaveLength(0);
  });

  it('counts a 404 as deleted only when the message reads 404 too', async () => {
    answers(() => 404);
    await expect(
      new DiscordProvider().deletePublishedPost('900', 't', '333', {} as any, inChannel)
    ).resolves.toBeUndefined();
    jest.restoreAllMocks();
    answers((method) => (method === 'DELETE' ? 404 : 200));
    await expect(
      new DiscordProvider().deletePublishedPost('900', 't', '333', {} as any, inChannel)
    ).rejects.toThrow('still there');
  });

  it.each([
    [429, PlatformLimit],
    [403, MissingPermission],
    [401, MissingPermission],
    [500, BadBody],
  ])('maps %s', async (status, type) => {
    answers(() => status);
    await expect(
      new DiscordProvider().deletePublishedPost('900', 't', '333', {} as any, inChannel)
    ).rejects.toBeInstanceOf(type);
  });
});
