import { ArrowLeft, Database, History, LockKeyhole, ShieldCheck, Timer } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Logo } from '@/components/brand';

const PANEL_FEATURES = [
  {
    Icon: Database,
    title: 'Isolated at the database layer',
    description: 'Every workspace is protected by PostgreSQL row-level security, not just frontend checks.',
  },
  {
    Icon: LockKeyhole,
    title: 'Private cloud storage',
    description: 'Files live in a private bucket and download only through short-lived signed URLs.',
  },
  {
    Icon: History,
    title: 'Version history that lasts',
    description: 'Keep the three most recent versions, upload new ones, and restore older ones safely.',
  },
  {
    Icon: Timer,
    title: 'Share links that expire',
    description: 'Send anyone a link that stops working after 10 minutes — and revoke it sooner if you need to.',
  },
];

export function AuthShell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh bg-background">
      <div className="flex w-full flex-col lg:w-[54%] xl:w-[52%]">
        <header className="flex items-center justify-between px-5 py-5 sm:px-8">
          <Logo />
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-md text-sm text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60"
          >
            <ArrowLeft className="size-3.5" aria-hidden="true" />
            Back to home
          </Link>
        </header>
        <main className="flex flex-1 items-center justify-center px-5 pb-14 pt-2 sm:px-8">
          <div className="w-full max-w-[400px]">{children}</div>
        </main>
        <footer className="px-5 pb-6 text-center text-xs text-muted-foreground sm:px-8">
          © 2026 CampusDrive · Built for ABES Engineering College
        </footer>
      </div>

      <aside className="relative hidden overflow-hidden bg-[#1b1842] text-indigo-50 lg:flex lg:w-[46%] xl:w-[48%]">
        <div className="bg-dot-grid absolute inset-0 text-indigo-200 opacity-35" aria-hidden="true" />
        <div className="absolute -right-24 -top-28 size-[22rem] rounded-full bg-indigo-500/25 blur-3xl" aria-hidden="true" />
        <div className="absolute -bottom-36 -left-20 size-[24rem] rounded-full bg-blue-500/15 blur-3xl" aria-hidden="true" />
        <div className="relative z-10 flex w-full flex-col justify-between gap-10 p-12 xl:p-16">
          <div>
            <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs font-medium text-indigo-100">
              <ShieldCheck className="size-3.5" aria-hidden="true" />
              Multi-tenant by design
            </span>
            <h2 className="mt-7 max-w-md text-[2rem] font-semibold leading-[1.12] tracking-[-0.03em] text-white xl:text-[2.4rem]">
              One cloud. Every club.
              <br />
              Private spaces.
            </h2>
            <p className="mt-4 max-w-md text-[15px] leading-relaxed text-indigo-200/85">
              CampusDrive gives every club, department and society at ABES its own secure file vault — with its own
              members, its own 15 MB of storage and its own audit trail.
            </p>
          </div>

          <ul className="space-y-5">
            {PANEL_FEATURES.map(({ Icon, title, description }) => (
              <li key={title} className="flex gap-3.5">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/[0.07] text-indigo-100">
                  <Icon className="size-[18px]" aria-hidden="true" />
                </span>
                <div>
                  <p className="text-sm font-medium text-white">{title}</p>
                  <p className="mt-0.5 max-w-sm text-[13px] leading-relaxed text-indigo-200/75">{description}</p>
                </div>
              </li>
            ))}
          </ul>

          <p className="text-xs text-indigo-300/70">ABES Engineering College · Cloud Hackathon 2026 · Problem Statement 3</p>
        </div>
      </aside>
    </div>
  );
}
