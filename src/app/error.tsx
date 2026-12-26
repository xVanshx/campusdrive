'use client';

import { CircleAlert, RotateCcw } from 'lucide-react';
import { useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { LogoMark } from '@/components/brand';

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error('[app] unexpected render error:', error.message);
  }, [error]);

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-background px-6 text-center">
      <LogoMark className="size-11 rounded-xl" />
      <span className="mt-6 flex size-12 items-center justify-center rounded-xl bg-destructive/10 text-destructive">
        <CircleAlert className="size-6" aria-hidden="true" />
      </span>
      <h1 className="mt-5 text-2xl font-semibold tracking-[-0.025em] text-foreground">Something went wrong</h1>
      <p className="mt-2 max-w-md text-sm leading-relaxed text-muted-foreground">
        An unexpected error interrupted this page. Nothing was lost — your workspaces and files are stored safely in the cloud.
      </p>
      <div className="mt-7 flex items-center gap-2">
        <Button onClick={() => reset()}>
          <RotateCcw aria-hidden="true" />
          Try again
        </Button>
        <a href="/app" className="inline-flex h-9 items-center rounded-lg px-4 text-sm font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground">
          Go to workspace
        </a>
      </div>
    </div>
  );
}
