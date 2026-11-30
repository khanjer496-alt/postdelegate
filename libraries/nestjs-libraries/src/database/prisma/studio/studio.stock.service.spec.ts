// Redis and the media library are stubbed before anything imports them
const store = new Map<string, string>();
jest.mock('@gitroom/nestjs-libraries/redis/redis.service', () => ({
  reserveRedisCounter: jest.fn(async (key: string, limit: number) => {
    const count = Number(store.get(key) || 0);
    if (count >= limit) {
      return false;
    }
    store.set(key, String(count + 1));
    return true;
  }),
  ioRedis: {
    get: jest.fn(async (key: string) => store.get(key) ?? null),
    set: jest.fn(async (key: string, value: string) => {
      store.set(key, value);
      return 'OK';
    }),
    incr: jest.fn(async (key: string) => {
      const next = Number(store.get(key) || 0) + 1;
      store.set(key, String(next));
      return next;
    }),
    expire: jest.fn(async () => 1),
  },
}));
jest.mock(
  '@gitroom/nestjs-libraries/database/prisma/media/media.service',
  () => ({ MediaService: class {} })
);

import 'reflect-metadata';
import { StudioStockService } from '@gitroom/nestjs-libraries/database/prisma/studio/studio.stock.service';
import { StockPhotoManager } from '@gitroom/nestjs-libraries/studio/stock/stock.photo.manager';
import { STOCK_BUSY } from '@gitroom/nestjs-libraries/studio/stock/stock.photo.interface';
import { UnsplashStockProvider } from '@gitroom/nestjs-libraries/studio/stock/providers/unsplash.stock.provider';
import { PexelsStockProvider } from '@gitroom/nestjs-libraries/studio/stock/providers/pexels.stock.provider';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { reserveRedisCounter } from '@gitroom/nestjs-libraries/redis/redis.service';
import {
  StudioStockImportDto,
  StudioStockSearchDto,
} from '@gitroom/nestjs-libraries/dtos/studio/studio.stock.dto';

const errors = async (dto: any, body: any) =>
  (await validate(plainToInstance(dto, body))).flatMap((error) =>
    Object.values(error.constraints || {})
  );

describe('stock photo DTOs', () => {
  it('takes a search of words, a page from the query string and an orientation', async () => {
    expect(
      await errors(StudioStockSearchDto, {
        provider: 'unsplash',
        query: 'coffee',
        page: '2',
        orientation: 'portrait',
      })
    ).toEqual([]);
    expect(
      await errors(StudioStockSearchDto, {
        provider: 'Unsplash!',
        query: 'x',
        page: '21',
        orientation: 'round',
      })
    ).toEqual([
      'Pick one of the photo libraries',
      'Search with 2 to 100 characters',
      'Pick a page from 1 to 20',
      'Pick portrait, landscape or square photos',
    ]);
  });

  it('takes a photo by its id only, never an address', async () => {
    expect(
      await errors(StudioStockImportDto, { provider: 'unsplash', id: 'a1-B_2' })
    ).toEqual([]);
    expect(
      await errors(StudioStockImportDto, {
        provider: 'unsplash',
        id: 'https://evil.example/x.jpg',
      })
    ).toEqual(['Pick the photo again']);
  });
});

const unsplashPhoto = (id: string, raw = `https://images.unsplash.com/photo-${id}?ixid=abc`) => ({
  id,
  width: 3000,
  height: 4500,
  alt_description: 'a runner at sunrise',
  urls: { raw, small: `https://images.unsplash.com/photo-${id}?w=400` },
  links: {
    html: `https://unsplash.com/photos/${id}`,
    download_location: `https://api.unsplash.com/photos/${id}/download?ixid=abc`,
  },
  user: { name: 'Ana Lopez', links: { html: 'https://unsplash.com/@ana' } },
});

const reply = (body: any, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });

describe('stock provider counter in the Redis fallback', () => {
  it('preserves the first admission expiry across refusals and keeps keys separate', async () => {
    const redisUrl = process.env.REDIS_URL;
    delete process.env.REDIS_URL;
    const clock = jest.spyOn(Date, 'now').mockReturnValue(1_000);
    try {
      const { reserveRedisCounter: reserve, ioRedis } = jest.requireActual(
        '@gitroom/nestjs-libraries/redis/redis.service'
      );
      expect(await reserve('provider-a', 0, 2)).toBe(false);
      expect(await ioRedis.get('provider-a')).toBeUndefined();
      expect(await reserve('provider-a', 1, 2)).toBe(true);
      clock.mockReturnValue(2_999);
      expect(await reserve('provider-a', 1, 2)).toBe(false);
      expect(await reserve('provider-b', 1, 2)).toBe(true);
      clock.mockReturnValue(3_000);
      expect(await reserve('provider-a', 1, 2)).toBe(true);
      expect(await reserve('provider-b', 1, 2)).toBe(false);
    } finally {
      clock.mockRestore();
      if (redisUrl !== undefined) {
        process.env.REDIS_URL = redisUrl;
      }
    }
  });
});

describe('StudioStockService', () => {
  let fetchMock: jest.SpyInstance;
  let clock: jest.SpyInstance;
  let media: { uploadFromUrl: jest.Mock; saveMediaInformation: jest.Mock };
  let service: StudioStockService;

  beforeEach(() => {
    store.clear();
    clock = jest.spyOn(Date, 'now').mockReturnValue(42 * 60 * 60 * 1000);
    process.env.UNSPLASH_ACCESS_KEY = 'unsplash-key';
    delete process.env.PEXELS_API_KEY;
    delete process.env.UNSPLASH_HOURLY_LIMIT;
    fetchMock = jest.spyOn(global, 'fetch');
    media = {
      uploadFromUrl: jest
        .fn()
        .mockResolvedValue({ id: 'media-1', path: 'https://cdn/media-1.jpg' }),
      saveMediaInformation: jest.fn().mockResolvedValue({}),
    };
    const providers = new Map<any, any>([
      [UnsplashStockProvider, new UnsplashStockProvider()],
      [PexelsStockProvider, new PexelsStockProvider()],
    ]);
    service = new StudioStockService(
      new StockPhotoManager({
        get: (target: any) => providers.get(target),
      } as any),
      media as any
    );
  });

  afterEach(() => {
    fetchMock.mockRestore();
    clock.mockRestore();
    delete process.env.UNSPLASH_ACCESS_KEY;
  });

  it('offers only the libraries whose key is set, none without a key', () => {
    expect(service.getProviders()).toEqual({
      providers: [{ identifier: 'unsplash', name: 'Unsplash' }],
    });
    delete process.env.UNSPLASH_ACCESS_KEY;
    expect(service.getProviders()).toEqual({ providers: [] });
  });

  it('refuses a library that has no key', async () => {
    await expect(
      service.search('org-1', { provider: 'pexels', query: 'coffee' })
    ).rejects.toMatchObject({ status: 400 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('searches Unsplash on its key and keeps the same search a day', async () => {
    fetchMock.mockResolvedValue(
      reply({ total_pages: 3, results: [unsplashPhoto('a1'), unsplashPhoto('b2')] })
    );

    const result = await service.search('org-1', {
      provider: 'unsplash',
      query: '  Morning   Run ',
      orientation: 'portrait',
    });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toContain('https://api.unsplash.com/search/photos?');
    expect(url).toContain('query=morning+run');
    expect(url).toContain('orientation=portrait');
    expect(url).toContain('content_filter=high');
    expect(init.headers.Authorization).toBe('Client-ID unsplash-key');
    expect(result.more).toBe(true);
    expect(result.photos[0]).toEqual({
      id: 'a1',
      thumbnail: 'https://images.unsplash.com/photo-a1?w=400',
      width: 3000,
      height: 4500,
      description: 'a runner at sunrise',
      author: 'Ana Lopez',
      authorUrl:
        'https://unsplash.com/@ana?utm_source=postdelegate&utm_medium=referral',
      url: 'https://unsplash.com/photos/a1?utm_source=postdelegate&utm_medium=referral',
      credit: 'Photo by Ana Lopez on Unsplash',
    });
    // where it downloads from never reaches the browser
    expect(result.photos[0]).not.toHaveProperty('download');
    expect(result.photos[0]).not.toHaveProperty('track');

    // the same words, written another way, are not asked again
    await service.search('org-2', {
      provider: 'unsplash',
      query: 'morning run',
      orientation: 'portrait',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('lets a workspace search 20 times an hour', async () => {
    fetchMock.mockImplementation(async () => reply({ total_pages: 1, results: [] }));
    for (let i = 0; i < 20; i++) {
      await service.search('org-1', { provider: 'unsplash', query: `run ${i}` });
    }
    await expect(
      service.search('org-1', { provider: 'unsplash', query: 'run again' })
    ).rejects.toMatchObject({ status: 429 });
    // another workspace still can
    await expect(
      service.search('org-2', { provider: 'unsplash', query: 'run again' })
    ).resolves.toBeTruthy();
  });

  it('preserves the import share after concurrent searches reach their cutoff', async () => {
    process.env.UNSPLASH_HOURLY_LIMIT = '10';
    fetchMock.mockImplementation(async (url) =>
      String(url).includes('/download')
        ? reply({})
        : reply({ total_pages: 1, results: [unsplashPhoto('a1')] })
    );

    const searches = await Promise.allSettled(
      Array.from({ length: 12 }, (_, i) =>
        service.search(`org-${i}`, { provider: 'unsplash', query: `run ${i}` })
      )
    );
    const rejected = searches.filter((result) => result.status === 'rejected');
    expect(rejected).toHaveLength(5);
    for (const result of rejected) {
      expect(result.reason).toMatchObject({ status: 429, message: STOCK_BUSY });
    }
    expect(fetchMock).toHaveBeenCalledTimes(7);

    const addPhoto = () =>
      service.import('org-import', { provider: 'unsplash', id: 'a1' });
    for (let i = 0; i < 3; i++) {
      await expect(addPhoto()).resolves.toMatchObject({ id: 'media-1' });
    }
    await expect(addPhoto()).rejects.toMatchObject({
      status: 429,
      message: STOCK_BUSY,
    });
    expect(fetchMock).toHaveBeenCalledTimes(10);
    expect(media.uploadFromUrl).toHaveBeenCalledTimes(3);
    const key = 'studioStockCalls:unsplash:42';
    expect(reserveRedisCounter).toHaveBeenCalledWith(key, 7, 7200);
    expect(reserveRedisCounter).toHaveBeenCalledWith(key, 10, 7200);
  });

  it('says photo search is busy when Unsplash hits its limit, and waits before asking again', async () => {
    fetchMock.mockResolvedValueOnce(
      reply({ errors: ['Rate Limit Exceeded'] }, 403, {
        'x-ratelimit-remaining': '0',
      })
    );
    await expect(
      service.search('org-1', { provider: 'unsplash', query: 'coffee' })
    ).rejects.toMatchObject({ status: 429, message: STOCK_BUSY });

    await expect(
      service.search('org-1', { provider: 'unsplash', query: 'tea' })
    ).rejects.toMatchObject({ status: 429, message: STOCK_BUSY });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('counts the use with download_location first, then saves the photo with its credit', async () => {
    fetchMock.mockResolvedValueOnce(
      reply({ total_pages: 1, results: [unsplashPhoto('a1')] })
    );
    await service.search('org-1', { provider: 'unsplash', query: 'coffee' });
    fetchMock.mockResolvedValueOnce(reply({ url: 'https://images.unsplash.com/x' }));

    const saved = await service.import('org-1', { provider: 'unsplash', id: 'a1' });

    // found in the kept search: only the download is counted, no lookup
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [track, init] = fetchMock.mock.calls[1];
    expect(track).toBe('https://api.unsplash.com/photos/a1/download?ixid=abc');
    expect(init.headers.Authorization).toBe('Client-ID unsplash-key');
    expect(fetchMock.mock.invocationCallOrder[1]).toBeLessThan(
      media.uploadFromUrl.mock.invocationCallOrder[0]
    );
    expect(media.uploadFromUrl).toHaveBeenCalledWith(
      'org-1',
      'https://images.unsplash.com/photo-a1?ixid=abc&w=1440&fm=jpg&q=85',
      false,
      'Photo by Ana Lopez on Unsplash'
    );
    expect(media.saveMediaInformation).toHaveBeenCalledWith('org-1', {
      id: 'media-1',
      alt: 'Photo by Ana Lopez on Unsplash: a runner at sunrise',
    });
    expect(saved).toMatchObject({
      id: 'media-1',
      path: 'https://cdn/media-1.jpg',
      credit: 'Photo by Ana Lopez on Unsplash',
    });
  });

  it('looks a photo up by its id when its search is no longer kept', async () => {
    fetchMock
      .mockResolvedValueOnce(reply(unsplashPhoto('z9')))
      .mockResolvedValueOnce(reply({}));
    await service.import('org-1', { provider: 'unsplash', id: 'z9' });
    expect(fetchMock.mock.calls[0][0]).toBe('https://api.unsplash.com/photos/z9');
    expect(fetchMock.mock.calls[1][0]).toContain('/photos/z9/download');
    expect(media.uploadFromUrl).toHaveBeenCalled();
  });

  it('never saves a photo whose use could not be counted', async () => {
    fetchMock
      .mockResolvedValueOnce(reply(unsplashPhoto('z9')))
      .mockResolvedValueOnce(reply({}, 429));
    await expect(
      service.import('org-1', { provider: 'unsplash', id: 'z9' })
    ).rejects.toMatchObject({ status: 429, message: STOCK_BUSY });
    expect(media.uploadFromUrl).not.toHaveBeenCalled();
  });

  it('refuses a photo that is not on the library\'s own image host', async () => {
    fetchMock.mockResolvedValueOnce(
      reply(unsplashPhoto('z9', 'https://evil.example/photo.jpg'))
    );
    await expect(
      service.import('org-1', { provider: 'unsplash', id: 'z9' })
    ).rejects.toMatchObject({ status: 502 });
    expect(media.uploadFromUrl).not.toHaveBeenCalled();
  });

  it('searches Pexels with its key and credits the photographer', async () => {
    process.env.PEXELS_API_KEY = 'pexels-key';
    fetchMock.mockResolvedValueOnce(
      reply({
        next_page: 'https://api.pexels.com/v1/search?page=2',
        photos: [
          {
            id: 42,
            width: 2000,
            height: 3000,
            alt: 'coffee cup',
            url: 'https://www.pexels.com/photo/42/',
            photographer: 'Sam Lee',
            photographer_url: 'https://www.pexels.com/@sam',
            src: {
              original: 'https://images.pexels.com/photos/42/a.jpeg',
              medium: 'https://images.pexels.com/photos/42/a.jpeg?h=350',
            },
          },
        ],
      })
    );
    const result = await service.search('org-1', {
      provider: 'pexels',
      query: 'coffee',
      orientation: 'portrait',
    });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toContain('https://api.pexels.com/v1/search?');
    expect(init.headers.Authorization).toBe('pexels-key');
    expect(result).toMatchObject({
      more: true,
      photos: [{ id: '42', credit: 'Photo by Sam Lee on Pexels' }],
    });
    delete process.env.PEXELS_API_KEY;
  });
});
