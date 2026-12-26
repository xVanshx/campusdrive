import type * as React from 'react';
import { cn } from '@/lib/utils';

type BadgeVariant = 'default' | 'neutral' | 'outline' | 'success' | 'warning' | 'danger' | 'info';

const BADGE_CLASSES: Record<BadgeVariant, string> = {
  default: 'border-primary/15 bg-primary/10 text-primary',
  neutral: 'border-border bg-muted text-muted-foreground',
  outline: 'border-border bg-transparent text-foreground',
  success: 'border-emerald-500/20 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  warning: 'border-amber-500/25 bg-amber-500/10 text-amber-700 dark:text-amber-300',
  danger: 'border-destructive/20 bg-destructive/10 text-destructive',
  info: 'border-sky-500/20 bg-sky-500/10 text-sky-700 dark:text-sky-300',
};

export function Badge({
  className,
  variant = 'neutral',
  ...props
}: React.ComponentProps<'span'> & { variant?: BadgeVariant }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-1.5 py-0.5 text-[11px] font-medium leading-none [&_svg]:size-3',
        BADGE_CLASSES[variant],
        className,
      )}
      {...props}
    />
  );
}
