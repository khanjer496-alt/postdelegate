import { BadRequestException, HttpException, Injectable } from '@nestjs/common';
import { createHash } from 'crypto';
import { MediaService } from '@gitroom/nestjs-libraries/database/prisma/media/media.service';
import { StockPhotoManager } from '@gitroom/nestjs-libraries/studio/stock/stock.photo.manager';
import {
  STOCK_BUSY,
  StockFoundPhoto,
  StockPhoto,
  StockSearchResult,
} from '@gitroom/nestjs-libraries/studio/stock/stock.photo.interface';
import { SaveMediaInformationDto } from '@gitroom/nestjs-libraries/dtos/media/save.media.information.dto';
import {
  STOCK_MAX_PAGE,
  StudioStockImportDto,
  StudioStockSearchDto,
} from '@gitroom/nestjs-libraries/dtos/studio/studio.stock.dto';
import {
  ioRedis,
  reserveRedisCounter,
} from '@gitroom/nestjs-libraries/redis/redis.service';

const HOUR = 60 * 60;
// The libraries limit the calls of the whole app per hour (a new Unsplash
// app: 50 for every customer together), so a search and the photos it found
// are kept a day, searches stop at 70% of the hour's calls to leave the rest
// for counting the photos used, and one workspace spends a share only
const CACHE_SECONDS = 24 * HOUR;
const SEARCH_SHARE = 0.7;
const SEARCHES_PER_HOUR = 20;
const IMPORTS_PER_HOUR = 30;
// after the library says its limit is reached, nothing is asked for a while
const BUSY_SECONDS = 15 * 60;

type Provider = NonNullable<ReturnType<StockPhotoManager['getProvider']>>;

// Stock photos for the slides of Studio: a search of a library on
// PostDelegate's key, and a photo saved to the workspace's media library
// with its credit
@Injectable()
export class StudioStockService {
  constructor(
    private _stockPhotoManager: StockPhotoManager,
    private _mediaService: MediaService
  ) {}

  // the libraries the editor offers, none when no key is set
  getProviders() {
    return { providers: this._stockPhotoManager.getConfigured() };
  }

  private provider(identifier: string) {
    const provider = this._stockPhotoManager.getProvider(identifier);
    if (!provider) {
      throw new BadRequestException('This photo library is not available');
    }
    return provider;
  }

  private hour() {
    return Math.floor(Date.now() / (HOUR * 1000));
  }

  // one more of an hourly count, refused past the limit
  private async count(key: string, limit: number, message: string) {
    const count = await ioRedis.incr(key);
    if (count === 1) {
      await ioRedis.expire(key, 2 * HOUR);
    }
    if (count > limit) {
      throw new HttpException(message, 429);
    }
  }

  // A call to the library, within what the app may spend of its limit; a
  // limit the library reports holds every call back for a while
  private async call<T>(
    provider: Provider,
    kind: 'search' | 'use',
    run: () => Promise<T>
  ): Promise<T> {
    const busy = `studioStockBusy:${provider.identifier}`;
    if (await ioRedis.get(busy)) {
      throw new HttpException(STOCK_BUSY, 429);
    }
    if (
      !(await reserveRedisCounter(
        `studioStockCalls:${provider.identifier}:${this.hour()}`,
        kind === 'search'
          ? Math.floor(provider.hourly * SEARCH_SHARE)
          : provider.hourly,
        2 * HOUR
      ))
    ) {
      throw new HttpException(STOCK_BUSY, 429);
    }
    try {
      return await run();
    } catch (err) {
      if ((err as HttpException)?.getStatus?.() === 429) {
        await ioRedis.set(busy, '1', 'EX', BUSY_SECONDS);
      }
      throw err;
    }
  }

  private photoKey(provider: string, id: string) {
    return `studioStockPhoto:${provider}:${id}`;
  }

  // what the browser gets of a photo: never where it is downloaded from
  private shown(photo: StockFoundPhoto): StockPhoto {
    return {
      id: photo.id,
      thumbnail: photo.thumbnail,
      width: photo.width,
      height: photo.height,
      description: photo.description,
      author: photo.author,
      authorUrl: photo.authorUrl,
      url: photo.url,
      credit: photo.credit,
    };
  }

  async search(org: string, body: StudioStockSearchDto) {
    const provider = this.provider(body.provider);
    const query = body.query.trim().replace(/\s+/g, ' ').toLowerCase();
    if (query.length < 2) {
      throw new BadRequestException('Type what the photo shows');
    }
    const page = body.page || 1;

    const cache = `studioStockSearch:${provider.identifier}:${createHash(
      'sha256'
    )
      .update(JSON.stringify([query, page, body.orientation || '']))
      .digest('hex')
      .slice(0, 32)}`;
    const cached = await ioRedis.get(cache);
    if (cached) {
      try {
        return JSON.parse(cached) as StockSearchResult;
      } catch (err) {
        // searched again below
      }
    }

    await this.count(
      `studioStock:search:${org}:${this.hour()}`,
      SEARCHES_PER_HOUR,
      'You searched for many photos this hour. Try again in a bit.'
    );
    const found = await this.call(provider, 'search', () =>
      provider.instance.search(provider.key, query, page, body.orientation)
    );

    // the photos found are kept so using one needs no call to find it again
    for (const photo of found.photos) {
      await ioRedis.set(
        this.photoKey(provider.identifier, photo.id),
        JSON.stringify(photo),
        'EX',
        CACHE_SECONDS
      );
    }
    const result: StockSearchResult = {
      photos: found.photos.map((photo) => this.shown(photo)),
      // the last page a search may ask for has no next one
      more: found.more && page < STOCK_MAX_PAGE,
    };
    await ioRedis.set(cache, JSON.stringify(result), 'EX', CACHE_SECONDS);
    return result;
  }

  private async found(provider: Provider, id: string) {
    const cached = await ioRedis.get(this.photoKey(provider.identifier, id));
    if (cached) {
      try {
        return JSON.parse(cached) as StockFoundPhoto;
      } catch (err) {
        // read from the library below
      }
    }
    return this.call(provider, 'use', () =>
      provider.instance.photo(provider.key, id)
    );
  }

  // Counts the use where the library asks for it (Unsplash's
  // download_location) and only then downloads the photo into the media
  // library, named after its credit: a use that cannot be counted (the
  // library is busy) is refused, never saved uncounted
  async import(org: string, body: StudioStockImportDto) {
    const provider = this.provider(body.provider);
    await this.count(
      `studioStock:import:${org}:${this.hour()}`,
      IMPORTS_PER_HOUR,
      'You added many photos this hour. Try again in a bit.'
    );

    const photo = await this.found(provider, body.id);
    const used = provider.instance.used?.bind(provider.instance);
    if (used) {
      await this.call(provider, 'use', () => used(provider.key, photo));
    }

    const media = await this._mediaService.uploadFromUrl(
      org,
      photo.download,
      false,
      photo.credit
    );
    await this._mediaService.saveMediaInformation(org, {
      id: media.id,
      alt: [photo.credit, photo.description]
        .filter(Boolean)
        .join(': ')
        .slice(0, 500),
    } as SaveMediaInformationDto);

    return {
      id: media.id,
      path: media.path,
      credit: photo.credit,
      author: photo.author,
      authorUrl: photo.authorUrl,
      url: photo.url,
    };
  }
}
