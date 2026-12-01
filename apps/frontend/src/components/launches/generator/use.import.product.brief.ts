'use client';

import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import useSWRMutation from 'swr/mutation';

export function useImportProductBrief() {
  const fetch = useFetch();
  return useSWRMutation(
    '/posts/generator/product-brief',
    async (
      path: string,
      { arg }: { arg: { url: string; signal?: AbortSignal } }
    ) => {
      const response = await fetch(path, {
        method: 'POST',
        body: JSON.stringify({ url: arg.url }),
        signal: arg.signal,
      });
      if (!response.ok) {
        throw new Error('Unable to import product brief');
      }
      const { description } = await response.json();
      if (typeof description !== 'string' || !description.trim()) {
        throw new Error('Missing product description');
      }
      return { description: description.trim() };
    }
  );
}
