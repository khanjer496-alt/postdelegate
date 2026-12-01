import type { Metadata } from 'next';
import { SlideshowImport } from '@gitroom/frontend/components/slideshow-maker/slideshow-import';

export const metadata: Metadata = {
  title: 'Import slideshow | PostDelegate',
};

export default function Page() {
  return <SlideshowImport />;
}
