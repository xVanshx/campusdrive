'use client';

import { ThemeProvider } from 'next-themes';
import type { ReactNode } from 'react';
import { Toaster } from 'sonner';
import { TooltipProvider } from '@/components/ui/tooltip';

export function Providers({ children }: { children: ReactNode }) {
  return (
    <ThemeProvider attribute="class" defaultTheme="light" enableSystem={false} storageKey="campusdrive-theme" disableTransitionOnChange>
      <TooltipProvider delayDuration={200} skipDelayDuration={300}>
        {children}
        <Toaster
          position="bottom-right"
          closeButton
          toastOptions={{
            classNames: {
              toast:
                'group rounded-xl border border-border bg-card text-card-foreground shadow-lg shadow-zinc-950/5 text-sm',
              title: 'font-medium',
              description: 'text-muted-foreground',
              actionButton: 'bg-primary text-primary-foreground rounded-md',
              cancelButton: 'bg-muted text-muted-foreground rounded-md',
              closeButton: 'bg-card text-muted-foreground border-border hover:bg-accent',
            },
          }}
        />
      </TooltipProvider>
    </ThemeProvider>
  );
}
