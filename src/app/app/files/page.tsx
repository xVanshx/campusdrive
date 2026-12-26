import { Suspense } from 'react';
import { FileExplorer } from '@/components/files/file-explorer';
import { PageLoader } from '@/components/ui/skeleton';

export const metadata = { title: 'All Files' };

export default function FilesPage() {
  return (
    <Suspense fallback={<PageLoader label="Opening your files" />}>
      <FileExplorer mode="all" />
    </Suspense>
  );
}
