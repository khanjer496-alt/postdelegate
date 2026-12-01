import { StudioComponent } from '@gitroom/frontend/components/studio/studio.component';
import { Metadata } from 'next';

export const metadata: Metadata = {
  title: `PostDelegate Studio`,
};

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ project?: string | string[] }>;
}) {
  const { project } = await searchParams;
  const projectId =
    typeof project === 'string' && /^[\w-]{1,100}$/.test(project)
      ? project
      : undefined;

  return <StudioComponent key={projectId} initialProjectId={projectId} />;
}
