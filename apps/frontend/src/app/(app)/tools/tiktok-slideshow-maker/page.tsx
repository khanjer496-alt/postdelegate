import type { Metadata } from 'next';
import ModeComponent from '@gitroom/frontend/components/layout/mode.component';
import { SlideshowMaker } from '@gitroom/frontend/components/slideshow-maker/slideshow-maker';
import { LogoTextComponent } from '@gitroom/frontend/components/ui/logo-text.component';

export const metadata: Metadata = {
  title: 'Free TikTok Slideshow Maker | PostDelegate',
  description:
    'Arrange your own photos and write a TikTok slideshow with a live portrait preview.',
  alternates: {
    canonical: 'https://postdelegate.com/tools/tiktok-slideshow-maker',
  },
};

export default function TikTokSlideshowMakerPage() {
  return (
    <>
      <header className="border-b border-newBorder">
        <div className="mx-auto flex max-w-[1160px] items-center justify-between gap-3 px-4 py-2.5 sm:px-8">
          <a
            href="https://postdelegate.com"
            className="flex min-h-11 items-center"
          >
            <LogoTextComponent />
          </a>
          <ModeComponent />
        </div>
      </header>
      <SlideshowMaker />
    </>
  );
}
