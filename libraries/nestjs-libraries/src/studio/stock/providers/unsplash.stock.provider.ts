import {
  StockFoundPhoto,
  StockOrientation,
  StockPhotoProvider,
  StockPhotoProviderAbstract,
} from '@gitroom/nestjs-libraries/studio/stock/stock.photo.interface';

const API = 'https://api.unsplash.com';
const API_HOST = 'api.unsplash.com';
const IMAGES = 'images.unsplash.com';
const NAME = 'Unsplash';
// the app name Unsplash asks for on every link back to it
const REFERRAL = 'utm_source=postdelegate&utm_medium=referral';
const PER_PAGE = 24;
const TIMEOUT = 10 * 1000;
// wide enough to cover a 1080x1920 slide
const DOWNLOAD_WIDTH = 1440;

const ORIENTATIONS: Record<StockOrientation, string> = {
  portrait: 'portrait',
  landscape: 'landscape',
  square: 'squarish',
};

const referral = (url: unknown, fallback: string) => {
  const link = String(url || fallback);
  return `${link}${link.includes('?') ? '&' : '?'}${REFERRAL}`;
};

// https://unsplash.com/documentation, with its guidelines: results are shown
// from Unsplash's own image addresses (hotlinked), a photo is downloaded only
// when it is used, and then counted with its download_location; the
// photographer and Unsplash are credited with links back. A new app is in
// demo mode, 50 calls an hour for the whole app
@StockPhotoProvider({
  identifier: 'unsplash',
  name: NAME,
  env: 'UNSPLASH_ACCESS_KEY',
  hourly: 50,
  hourlyEnv: 'UNSPLASH_HOURLY_LIMIT',
})
export class UnsplashStockProvider extends StockPhotoProviderAbstract {
  private headers(key: string) {
    return {
      Authorization: `Client-ID ${key}`,
      'Accept-Version': 'v1',
    };
  }

  private found(item: any): StockFoundPhoto {
    const author = String(item?.user?.name || 'Unknown');
    const download = this.libraryUrl(item?.urls?.raw, IMAGES, NAME);
    download.searchParams.set('w', String(DOWNLOAD_WIDTH));
    download.searchParams.set('fm', 'jpg');
    download.searchParams.set('q', '85');
    return {
      id: String(item.id),
      thumbnail: this.libraryUrl(item?.urls?.small, IMAGES, NAME).toString(),
      width: Number(item.width) || 0,
      height: Number(item.height) || 0,
      description: String(item.alt_description || item.description || ''),
      author,
      authorUrl: referral(item?.user?.links?.html, 'https://unsplash.com'),
      url: referral(item?.links?.html, 'https://unsplash.com'),
      credit: `Photo by ${author} on Unsplash`,
      download: download.toString(),
      track: this.libraryUrl(
        item?.links?.download_location,
        API_HOST,
        NAME
      ).toString(),
    };
  }

  async search(
    key: string,
    query: string,
    page: number,
    orientation?: StockOrientation
  ) {
    const params = new URLSearchParams({
      query,
      page: String(page),
      per_page: String(PER_PAGE),
      content_filter: 'high',
      ...(orientation ? { orientation: ORIENTATIONS[orientation] } : {}),
    });
    const data = await this.read(
      await fetch(`${API}/search/photos?${params}`, {
        headers: this.headers(key),
        signal: AbortSignal.timeout(TIMEOUT),
      }),
      NAME
    );
    return {
      photos: (data?.results || []).map((item: any) => this.found(item)),
      more: page < Number(data?.total_pages || 0),
    };
  }

  async photo(key: string, id: string) {
    return this.found(
      await this.read(
        await fetch(`${API}/photos/${encodeURIComponent(id)}`, {
          headers: this.headers(key),
          signal: AbortSignal.timeout(TIMEOUT),
        }),
        NAME
      )
    );
  }

  // the photo's download_location, which Unsplash counts its use with
  async used(key: string, photo: StockFoundPhoto) {
    if (!photo.track) {
      return;
    }
    await this.read(
      await fetch(this.libraryUrl(photo.track, API_HOST, NAME).toString(), {
        headers: this.headers(key),
        signal: AbortSignal.timeout(TIMEOUT),
      }),
      NAME
    );
  }
}
