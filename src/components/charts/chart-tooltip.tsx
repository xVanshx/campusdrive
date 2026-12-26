'use client';

import { useTheme } from 'next-themes';
import type { ReactNode } from 'react';

/** Theme-aware colors for Recharts (SVG needs concrete color values). */
export function useChartTheme() {
  const { resolvedTheme } = useTheme();
  const dark = resolvedTheme === 'dark';
  return {
    dark,
    grid: dark ? '#27272a' : '#e4e4e7',
    axis: dark ? '#a1a1aa' : '#71717a',
    primary: dark ? '#818cf8' : '#4f46e5',
    series: {
      indigo: dark ? '#818cf8' : '#4f46e5',
      sky: dark ? '#38bdf8' : '#0284c7',
      emerald: dark ? '#34d399' : '#059669',
      amber: dark ? '#fbbf24' : '#d97706',
      violet: dark ? '#a78bfa' : '#7c3aed',
      rose: dark ? '#fb7185' : '#e11d48',
    },
  };
}

export function ChartTooltipFrame({ label, children }: { label?: ReactNode; children: ReactNode }) {
  return (
    <div className="min-w-[11rem] rounded-xl border border-border bg-popover px-3 py-2.5 text-xs text-popover-foreground shadow-lg shadow-zinc-950/10">
      {label ? <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.05em] text-muted-foreground">{label}</p> : null}
      <div className="space-y-1.5">{children}</div>
    </div>
  );
}

export function TooltipRow({ color, name, value }: { color: string; name: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-5">
      <span className="flex items-center gap-1.5 text-muted-foreground">
        <span className="size-2 shrink-0 rounded-full" style={{ background: color }} aria-hidden="true" />
        {name}
      </span>
      <span className="font-medium tabular-nums text-foreground">{value}</span>
    </div>
  );
}

export function formatDayLabel(date: string, options: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' }): string {
  const parsed = new Date(`${date}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return date;
  return parsed.toLocaleDateString('en-US', options);
}
