export const dynamic = 'force-dynamic';
import { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { MessagesV2 } from '@gitroom/frontend/components/features/messages/messages.v2';
import { isUiV2Request } from '@gitroom/frontend/components/new-layout/v2/ui.flag.server';
import { readFeatureFlags } from '@gitroom/frontend/components/features/feature.flags.server';

export const metadata: Metadata = {
  title: 'PostDelegate Messages',
};

// direct messages of a channel and replies to them
// (PD_FF_MESSAGES, v2 layout only)
export default async function Page() {
  if (!(await isUiV2Request()) || !(await readFeatureFlags()).messages) {
    notFound();
  }
  return <MessagesV2 />;
}
