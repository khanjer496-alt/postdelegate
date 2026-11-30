import { HttpException, Injectable } from '@nestjs/common';

// Free stock photo libraries the slide backgrounds of Studio come from. They
// are photos taken by people, never AI, and run on PostDelegate's own key:
// a provider whose key is not set is hidden, and Studio hides stock photos
// when no provider has one. Adding a library is adding a class with
// @StockPhotoProvider, listed in StudioModule

export interface StockPhotoProviderParams {
  identifier: string;
  // the name the editor shows ("Unsplash")
  name: string;
  // the env variable that holds the key
  env: string;
  // the calls the library allows the whole app per hour, and the env
  // variable that raises it once the library grants more
  hourly: number;
  hourlyEnv: string;
}

export type StockOrientation = 'portrait' | 'landscape' | 'square';

// One photo as the editor shows it and the media library keeps its credit
export interface StockPhoto {
  id: string;
  // a small picture for the results, hotlinked from the library
  thumbnail: string;
  width: number;
  height: number;
  description: string;
  author: string;
  authorUrl: string;
  // the page of the photo on the library
  url: string;
  // "Photo by X on Unsplash"
  credit: string;
}

// A photo as the server keeps it between the search and its use: where the
// full photo is downloaded from, and what the library counts a use with.
// Only ever read from the library, never sent by the browser
export interface StockFoundPhoto extends StockPhoto {
  download: string;
  track?: string;
}

export interface StockSearchResult<T extends StockPhoto = StockPhoto> {
  photos: T[];
  // another page of results exists
  more: boolean;
}

// A failure of the library, with a message written for the customer
export class StockPhotoError extends HttpException {
  constructor(message: string, status = 502) {
    super(message, status);
  }
}

// The library's limit is reached: what the customer reads, never its reply
export const STOCK_BUSY = 'Photo search is busy, try again in a bit.';

export function StockPhotoProvider(params: StockPhotoProviderParams) {
  return function (target: any) {
    Injectable()(target);

    const existingMetadata =
      Reflect.getMetadata('stock-photo-provider', StockPhotoProviderAbstract) ||
      [];
    existingMetadata.push({ target, ...params });
    Reflect.defineMetadata(
      'stock-photo-provider',
      existingMetadata,
      StockPhotoProviderAbstract
    );
  };
}

export abstract class StockPhotoProviderAbstract {
  // a page of the photos found for the words
  abstract search(
    key: string,
    query: string,
    page: number,
    orientation?: StockOrientation
  ): Promise<StockSearchResult<StockFoundPhoto>>;

  // one photo by its id, when the search that found it is no longer kept
  abstract photo(key: string, id: string): Promise<StockFoundPhoto>;

  // what the library asks for when a photo is used (Unsplash counts its
  // downloads), on the libraries that ask for it
  used?(key: string, photo: StockFoundPhoto): Promise<void>;

  // A JSON reply of the library, its limit and refused key in words
  protected async read(response: Response, name: string) {
    if (
      response.status === 429 ||
      (response.status === 403 &&
        response.headers.get('x-ratelimit-remaining') === '0')
    ) {
      throw new StockPhotoError(STOCK_BUSY, 429);
    }
    if (response.status === 404) {
      throw new StockPhotoError(`This photo is no longer on ${name}.`, 404);
    }
    if (!response.ok) {
      throw new StockPhotoError(
        `${name} did not answer. Try again in a bit.`
      );
    }
    return response.json();
  }

  // an address the library sent, only ever on its own host
  protected libraryUrl(url: unknown, host: string, name: string) {
    try {
      const parsed = new URL(String(url));
      if (parsed.protocol === 'https:' && parsed.hostname === host) {
        return parsed;
      }
    } catch (err) {
      // an address that does not parse is refused below
    }
    throw new StockPhotoError(`${name} sent a photo we cannot read.`);
  }
}
