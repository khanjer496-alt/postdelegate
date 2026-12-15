export const dynamic = 'force-dynamic';
import { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { AdsV2 } from '@gitroom/frontend/components/features/ads/ads.v2';
import { isUiV2Request } from '@gitroom/frontend/components/new-layout/v2/ui.flag.server';
import { readFeatureFlags } from '@gitroom/frontend/components/features/feature.flags.server';

export const metadata: Metadata = {
  title: 'PostDelegate Ads',
};

// boost published posts with the customer's own ad account and follow what
// the ads did (PD_FF_ADS, v2 layout only)
export default async function Page() {
  if (!(await isUiV2Request()) || !(await readFeatureFlags()).ads) {
    notFound();
  }
  return <AdsV2 />;
}
