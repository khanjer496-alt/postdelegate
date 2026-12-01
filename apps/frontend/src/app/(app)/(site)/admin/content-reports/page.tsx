import { Metadata } from 'next';
import { AdminContentReportsComponent } from '@gitroom/frontend/components/admin/admin-content-reports.component';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'PostDelegate Content Reports' };

export default function Page() {
  return (
    <div className="flex min-w-0 flex-1 flex-col bg-newBgColorInner p-3 sm:p-5">
      <AdminContentReportsComponent />
    </div>
  );
}
