import {
  StockFoundPhoto,
  StockOrientation,
  StockPhotoProvider,
  StockPhotoProviderAbstract,
} from '@gitroom/nestjs-libraries/studio/stock/stock.photo.interface';

const API = 'https://api.pexels.com/v1';
const IMAGES = 'images.pexels.com';
const NAME = 'Pexels';
const PER_PAGE = 24;
const TIMEOUT = 10 * 1000;
// wide enough to cover a 1080x1920 slide
const DOWNLOAD_WIDTH = 1440;

// https://www.pexels.com/api/documentation, with its guidelines: a link back
// to Pexels and credit to the photographer wherever a photo is used
@StockPhotoProvider({
  identifier: 'pexels',
  name: NAME,
  env: 'PEXELS_API_KEY',
  hourly: 200,
  hourlyEnv: 'PEXELS_HOURLY_LIMIT',
})
export class PexelsStockProvider extends StockPhotoProviderAbstract {
  private found(item: any): StockFoundPhoto {
    const author = String(item?.photographer || 'Unknown');
    const download = this.libraryUrl(item?.src?.original, IMAGES, NAME);
    download.search = new URLSearchParams({
      auto: 'compress',
      cs: 'tinysrgb',
      w: String(DOWNLOAD_WIDTH),
    }).toString();
    return {
      id: String(item.id),
      thumbnail: this.libraryUrl(item?.src?.medium, IMAGES, NAME).toString(),
      width: Number(item.width) || 0,
      height: Number(item.height) || 0,
      description: String(item.alt || ''),
      author,
      authorUrl: String(item?.photographer_url || 'https://www.pexels.com'),
      url: String(item?.url || 'https://www.pexels.com'),
      credit: `Photo by ${author} on Pexels`,
      download: download.toString(),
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
      ...(orientation ? { orientation } : {}),
    });
    const data = await this.read(
      await fetch(`${API}/search?${params}`, {
        headers: { Authorization: key },
        signal: AbortSignal.timeout(TIMEOUT),
      }),
      NAME
    );
    return {
      photos: (data?.photos || []).map((item: any) => this.found(item)),
      more: !!data?.next_page,
    };
  }

  async photo(key: string, id: string) {
    return this.found(
      await this.read(
        await fetch(`${API}/photos/${encodeURIComponent(id)}`, {
          headers: { Authorization: key },
          signal: AbortSignal.timeout(TIMEOUT),
        }),
        NAME
      )
    );
  }
}
