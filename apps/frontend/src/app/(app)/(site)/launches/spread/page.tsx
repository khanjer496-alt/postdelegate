import type { Metadata } from 'next';
import { DraftSpreadConfirmation } from '@gitroom/frontend/components/launches/draft.spread.confirmation';
import { DRAFT_SPREAD_LIMIT } from '@gitroom/nestjs-libraries/dtos/posts/draft.spread.dto';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Confirm weekly draft scheduling' };

export default async function SpreadDraftsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const draftIds = typeof params.draft === 'string'
    ? [params.draft]
    : params.draft || [];
  const workspaceKey = typeof params.workspace === 'string' ? params.workspace : '';
  const valid =
    /^[a-f0-9]{64}$/.test(workspaceKey) &&
    draftIds.length > 0 && draftIds.length <= DRAFT_SPREAD_LIMIT &&
    new Set(draftIds).size === draftIds.length &&
    draftIds.every((id) => id.length > 0 && id.length <= 100);

  return <DraftSpreadConfirmation workspaceKey={workspaceKey} postIds={valid ? draftIds : []} />;
}
