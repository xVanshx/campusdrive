import Link from 'next/link';
import { cn } from '@/lib/utils';

export function LogoMark({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex size-8 shrink-0 items-center justify-center rounded-[9px] bg-primary text-primary-foreground shadow-sm shadow-indigo-950/20',
        className,
      )}
    >
      <svg viewBox="0 0 24 24" className="size-[18px]" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
        <path d="M17.5 18H9a6.5 6.5 0 1 1 6.2-8.5h2.3a4.25 4.25 0 0 1 0 8.5Z" />
        <path d="m9.5 13.6 2 2 3.6-3.8" strokeWidth="2" className="text-indigo-200" />
      </svg>
    </span>
  );
}

export function Wordmark({ className }: { className?: string }) {
  return <span className={cn('text-[15px] font-semibold tracking-[-0.015em] text-foreground', className)}>CampusDrive</span>;
}

export function Logo({ href = '/', className, compact = false }: { href?: string; className?: string; compact?: boolean }) {
  return (
    <Link
      href={href}
      className={cn('inline-flex items-center gap-2.5 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring/60', className)}
      aria-label="CampusDrive home"
    >
      <LogoMark />
      {!compact && <Wordmark />}
    </Link>
  );
}
