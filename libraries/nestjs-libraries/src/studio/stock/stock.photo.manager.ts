import { Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import {
  StockPhotoProviderAbstract,
  StockPhotoProviderParams,
} from '@gitroom/nestjs-libraries/studio/stock/stock.photo.interface';

@Injectable()
export class StockPhotoManager {
  constructor(private _moduleRef: ModuleRef) {}

  getAllProviders(): (StockPhotoProviderParams & { target: any })[] {
    return (
      Reflect.getMetadata('stock-photo-provider', StockPhotoProviderAbstract) ||
      []
    );
  }

  // the libraries whose key is set on this server
  getConfigured() {
    return this.getAllProviders()
      .filter((provider) => !!process.env[provider.env])
      .map((provider) => ({
        identifier: provider.identifier,
        name: provider.name,
      }));
  }

  // a library whose key is set, with the key, undefined otherwise
  getProvider(identifier: string) {
    const provider = this.getAllProviders().find(
      (p) => p.identifier === identifier
    );
    const key = provider ? process.env[provider.env] : undefined;
    if (!provider || !key) {
      return undefined;
    }

    return {
      identifier: provider.identifier,
      name: provider.name,
      key,
      // the calls an hour the library allows the whole app
      hourly: Number(process.env[provider.hourlyEnv]) || provider.hourly,
      instance: this._moduleRef.get(provider.target, {
        strict: false,
      }) as StockPhotoProviderAbstract,
    };
  }
}
