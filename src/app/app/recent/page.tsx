import { Suspense } from 'react';
import { FileExplorer } from '@/components/files/file-explorer';
import { PageLoader } from '@/components/ui/skeleton';

export const metadata = { title: 'Recent' };

export default function RecentPage() {
  return (
    <Suspense fallback={<PageLoader label="Loading recent files" />}>
      <FileExplorer mode="recent" />
    </Suspense>
  );
}
