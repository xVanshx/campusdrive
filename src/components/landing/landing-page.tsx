'use client';

import {
  ArrowRight,
  ArrowUpRight,
  Boxes,
  ChartColumn,
  Check,
  Cloud,
  CloudUpload,
  CopyCheck,
  Database,
  Eye,
  FileText,
  GitBranch,
  HardDrive,
  History,
  KeyRound,
  Layers,
  Lock,
  LockKeyhole,
  Menu,
  Moon,
  Server,
  Shield,
  ShieldCheck,
  Sparkles,
  Sun,
  Timer,
  Upload,
  Users,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useTheme } from 'next-themes';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Logo, LogoMark } from '@/components/brand';
import { FileTypeIcon } from '@/components/files/file-type-icon';
import { buttonClasses } from '@/components/ui/button';
import { cn } from '@/lib/utils';

const NAV_LINKS = [
  { href: '#features', label: 'Features' },
  { href: '#how-it-works', label: 'How it works' },
  { href: '#security', label: 'Security' },
  { href: '#infrastructure', label: 'Infrastructure' },
];

const STATS = [
  { value: '15 MB', label: 'private storage per workspace' },
  { value: '3', label: 'versions retained per file' },
  { value: '10 min', label: 'lifetime of every share link' },
  { value: '4', label: 'formats: PDF, PNG, JPG, DOCX' },
];

function LandingThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  return (
    <button
      type="button"
      aria-label="Toggle light or dark theme"
      onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
      className="inline-flex size-9 cursor-pointer items-center justify-center rounded-lg text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
    >
      <Sun className="hidden size-4 dark:block" aria-hidden="true" />
      <Moon className="block size-4 dark:hidden" aria-hidden="true" />
    </button>
  );
}

function LandingNav() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const query = window.matchMedia('(min-width: 768px)');
    const onChange = () => {
      if (query.matches) setOpen(false);
    };
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);

  return (
    <header className="sticky top-0 z-40 border-b border-border/70 bg-background/80 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
        <Logo />

        <nav className="hidden items-center gap-1 md:flex" aria-label="Landing">
          {NAV_LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className="rounded-lg px-3 py-2 text-sm text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              {link.label}
            </a>
          ))}
        </nav>

        <div className="flex items-center gap-1.5">
          <div className="hidden sm:block">
            <LandingThemeToggle />
          </div>
          <Link
            href="/login"
            className="hidden rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 sm:inline-flex"
          >
            Log in
          </Link>
          <Link href="/register" className={buttonClasses('default', 'md', 'h-9 px-3.5')}>
            Get Started
          </Link>
          <button
            type="button"
            className="inline-flex size-9 cursor-pointer items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground md:hidden"
            aria-label={open ? 'Close menu' : 'Open menu'}
            aria-expanded={open}
            onClick={() => setOpen((value) => !value)}
          >
            {open ? <X className="size-5" aria-hidden="true" /> : <Menu className="size-5" aria-hidden="true" />}
          </button>
        </div>
      </div>

      {open ? (
        <div className="border-t border-border bg-background px-4 py-3 md:hidden">
          <nav className="flex flex-col" aria-label="Mobile landing navigation">
            {NAV_LINKS.map((link) => (
              <a
                key={link.href}
                href={link.href}
                onClick={() => setOpen(false)}
                className="rounded-lg px-2 py-2.5 text-sm text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                {link.label}
              </a>
            ))}
            <div className="mt-2 flex items-center justify-between border-t border-border pt-3">
              <Link href="/login" className="rounded-lg px-2 py-2 text-sm font-medium text-foreground">
                Log in
              </Link>
              <LandingThemeToggle />
            </div>
          </nav>
        </div>
      ) : null}
    </header>
  );
}

// ---------------------------------------------------------------------------
// Hero + product preview
// ---------------------------------------------------------------------------
const MINI_NAV = [
  { label: 'Overview', Icon: Boxes, active: true },
  { label: 'All Files', Icon: CloudUpload },
  { label: 'Shared Links', Icon: KeyRound },
  { label: 'Activity', Icon: History },
  { label: 'Analytics', Icon: ChartColumn },
  { label: 'Members', Icon: Users },
  { label: 'Settings', Icon: Lock },
];

const PREVIEW_FILES = [
  { name: 'Robotics-Brochure.pdf', type: 'pdf' as const, meta: '2.4 MB · v3' },
  { name: 'Team-Photo.jpg', type: 'jpg' as const, meta: '1.1 MB · v1' },
  { name: 'Sponsorship-Deck.pdf', type: 'pdf' as const, meta: '3.2 MB · v2' },
  { name: 'Event-Schedule.docx', type: 'docx' as const, meta: '640 KB · v1' },
];

function HeroChart() {
  return (
    <div className="relative h-[130px] w-full sm:h-[150px]">
      <svg viewBox="0 0 360 110" preserveAspectRatio="none" className="h-full w-full" aria-hidden="true">
        <defs>
          <linearGradient id="heroChartFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#6366f1" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#6366f1" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[18, 44, 70, 96].map((y) => (
          <line key={y} x1="0" x2="360" y1={y} y2={y} stroke="currentColor" strokeOpacity="0.1" strokeDasharray="3 3" />
        ))}
        <path
          d="M0,96 C28,94 44,82 68,84 C92,86 108,72 134,68 C160,64 174,76 198,66 C222,56 238,46 262,42 C286,38 302,28 326,22 C340,19 350,16 360,15 L360,110 L0,110 Z"
          fill="url(#heroChartFill)"
        />
        <path
          d="M0,96 C28,94 44,82 68,84 C92,86 108,72 134,68 C160,64 174,76 198,66 C222,56 238,46 262,42 C286,38 302,28 326,22 C340,19 350,16 360,15"
          fill="none"
          stroke="#6366f1"
          strokeWidth="2.4"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <div className="mt-1.5 flex justify-between text-[10px] text-muted-foreground">
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((day) => (
          <span key={day}>{day}</span>
        ))}
      </div>
    </div>
  );
}

function DashboardPreview() {
  return (
    <div className="relative mx-auto mt-14 max-w-5xl px-1 sm:px-0">
      <div className="absolute -inset-x-6 -top-4 bottom-8 -z-10 rounded-[2.5rem] bg-primary/10 blur-3xl" aria-hidden="true" />
      <div className="relative overflow-hidden rounded-2xl border border-border bg-card shadow-[0_36px_90px_-36px_rgba(49,46,129,0.4)]">
        {/* Browser chrome */}
        <div className="flex items-center gap-3 border-b border-border bg-muted/40 px-4 py-2.5">
          <div className="flex gap-1.5" aria-hidden="true">
            <span className="size-2.5 rounded-full bg-zinc-300 dark:bg-zinc-700" />
            <span className="size-2.5 rounded-full bg-zinc-300 dark:bg-zinc-700" />
            <span className="size-2.5 rounded-full bg-zinc-300 dark:bg-zinc-700" />
          </div>
          <div className="mx-auto flex items-center gap-1.5 rounded-md border border-border bg-card px-3 py-1 text-[11px] text-muted-foreground">
            <Lock className="size-3" aria-hidden="true" />
            app.campusdrive.in/app
          </div>
          <span className="w-12" aria-hidden="true" />
        </div>

        <div className="flex bg-background/60 text-left">
          {/* Mini sidebar */}
          <aside className="hidden w-44 shrink-0 flex-col border-r border-border bg-card/70 p-3.5 lg:flex">
            <div className="flex items-center gap-2 px-1">
              <LogoMark className="size-6 rounded-lg" />
              <span className="text-xs font-semibold tracking-[-0.01em]">CampusDrive</span>
            </div>
            <div className="mt-3 flex items-center gap-2 rounded-lg border border-border bg-background px-2 py-1.5">
              <span className="flex size-5 items-center justify-center rounded-md bg-primary text-[9px] font-semibold text-primary-foreground">R</span>
              <span className="min-w-0">
                <span className="block truncate text-[11px] font-medium">Robotics Club</span>
                <span className="block text-[9px] text-muted-foreground">Club workspace</span>
              </span>
            </div>
            <ul className="mt-4 space-y-0.5">
              {MINI_NAV.map(({ label, Icon, active }) => (
                <li key={label} className={cn('flex items-center gap-2 rounded-md px-2 py-1.5 text-[11px]', active ? 'bg-primary/10 font-medium text-primary' : 'text-muted-foreground')}>
                  <Icon className="size-3.5" aria-hidden="true" />
                  {label}
                </li>
              ))}
            </ul>
            <div className="mt-auto rounded-lg border border-border bg-background p-2.5">
              <div className="flex items-center justify-between text-[10px]">
                <span className="font-medium">Storage</span>
                <span className="text-muted-foreground tabular-nums">56%</span>
              </div>
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted">
                <div className="h-full w-[56%] rounded-full bg-primary" />
              </div>
              <p className="mt-1.5 text-[9px] text-muted-foreground">8.4 MB of 15 MB used</p>
            </div>
          </aside>

          {/* Mini main */}
          <div className="min-w-0 flex-1 p-4 sm:p-6">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <p className="text-[10px] text-muted-foreground">Friday, 26 December</p>
                <p className="mt-0.5 text-base font-semibold tracking-[-0.02em] sm:text-lg">Good morning, Vansh</p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">Robotics Club · Club workspace · Signed in as owner</p>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-2.5 py-1.5 text-[11px] font-medium text-primary-foreground">
                <Upload className="size-3" aria-hidden="true" />
                Upload files
              </span>
            </div>

            <div className="mt-4 grid grid-cols-3 gap-2.5">
              <div className="rounded-xl border border-border bg-card p-3">
                <p className="text-[10px] text-muted-foreground">Storage used</p>
                <p className="mt-1 text-base font-semibold tabular-nums">8.4 MB</p>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
                  <div className="h-full w-[56%] rounded-full bg-primary" />
                </div>
              </div>
              <div className="rounded-xl border border-border bg-card p-3">
                <p className="text-[10px] text-muted-foreground">Files</p>
                <p className="mt-1 text-base font-semibold tabular-nums">24</p>
                <p className="mt-2 text-[10px] text-muted-foreground">41 versions kept</p>
              </div>
              <div className="rounded-xl border border-border bg-card p-3">
                <p className="text-[10px] text-muted-foreground">Members</p>
                <p className="mt-1 text-base font-semibold tabular-nums">12</p>
                <p className="mt-2 text-[10px] text-muted-foreground">1 owner · 11 members</p>
              </div>
            </div>

            <div className="mt-3 grid gap-3 lg:grid-cols-5">
              <div className="rounded-xl border border-border bg-card p-3.5 lg:col-span-3">
                <div className="flex items-center justify-between">
                  <p className="text-[11px] font-medium">Storage usage</p>
                  <span className="text-[10px] text-muted-foreground">Last 7 days</span>
                </div>
                <div className="mt-2 text-muted-foreground">
                  <HeroChart />
                </div>
              </div>
              <div className="rounded-xl border border-border bg-card p-3.5 lg:col-span-2">
                <div className="flex items-center justify-between">
                  <p className="text-[11px] font-medium">Recent uploads</p>
                  <span className="text-[10px] text-primary">View all</span>
                </div>
                <ul className="mt-2.5 space-y-2">
                  {PREVIEW_FILES.map((file) => (
                    <li key={file.name} className="flex items-center gap-2">
                      <FileTypeIcon type={file.type} size="sm" className="!size-7 !rounded-lg" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[11px] font-medium">{file.name}</span>
                        <span className="block text-[10px] text-muted-foreground">{file.meta}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function Hero() {
  return (
    <section className="relative overflow-hidden">
      <div className="bg-dot-grid pointer-events-none absolute inset-x-0 top-0 h-[520px] text-primary opacity-45 [mask-image:linear-gradient(to_bottom,black,transparent)]" aria-hidden="true" />
      <div className="pointer-events-none absolute left-1/2 top-[-10rem] -z-0 size-[34rem] -translate-x-1/2 rounded-full bg-primary/10 blur-3xl" aria-hidden="true" />

      <div className="relative mx-auto max-w-6xl px-4 pb-10 pt-16 sm:px-6 sm:pt-24">
        <div className="mx-auto max-w-4xl text-center">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/15 bg-primary/[0.06] px-3 py-1 text-xs font-medium text-primary">
            <Sparkles className="size-3.5" aria-hidden="true" />
            Built for ABES Engineering College · Cloud Hackathon 2026
          </span>
          <h1 className="mt-6 text-[2.6rem] font-semibold leading-[1.03] tracking-[-0.045em] text-foreground sm:text-6xl lg:text-[4.3rem]">
            Your campus. Your files.
            <br />
            <span className="text-primary">Your cloud.</span>
          </h1>
          <p className="mx-auto mt-6 max-w-2xl text-base leading-relaxed text-muted-foreground sm:text-lg">
            A secure cloud workspace for every club, department and community at ABES. Private storage, version history and
            expiring share links — one workspace per team, isolated from everyone else.
          </p>
          <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Link href="/register" className={buttonClasses('default', 'lg', 'h-11 w-full px-6 text-[15px] sm:w-auto')}>
              Get Started
              <ArrowRight aria-hidden="true" />
            </Link>
            <a href="#features" className={buttonClasses('outline', 'lg', 'h-11 w-full px-6 text-[15px] sm:w-auto')}>
              Explore Features
            </a>
          </div>
          <ul className="mt-6 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs text-muted-foreground">
            {['Free for every ABES club', '15 MB private storage per workspace', 'No credit card required'].map((item) => (
              <li key={item} className="inline-flex items-center gap-1.5">
                <Check className="size-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                {item}
              </li>
            ))}
          </ul>
        </div>

        <DashboardPreview />
      </div>
    </section>
  );
}

function StatsStrip() {
  return (
    <section className="border-y border-border bg-card/40">
      <div className="mx-auto grid max-w-6xl grid-cols-2 gap-y-8 px-4 py-10 sm:px-6 lg:grid-cols-4">
        {STATS.map((stat) => (
          <div key={stat.label} className="text-center">
            <p className="text-2xl font-semibold tracking-[-0.03em] text-foreground sm:text-3xl">{stat.value}</p>
            <p className="mx-auto mt-1 max-w-[11rem] text-xs leading-relaxed text-muted-foreground">{stat.label}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Features
// ---------------------------------------------------------------------------
const FEATURES: { Icon: LucideIcon; title: string; text: string }[] = [
  { Icon: CloudUpload, title: 'Private cloud storage', text: 'Files live in a private Supabase Storage bucket. Nothing is public; downloads only happen through short-lived signed URLs.' },
  { Icon: Timer, title: 'Share links that expire', text: 'Create a public link that stops working after exactly 10 minutes. Revoke it any time — only a SHA-256 hash of the token is stored.' },
  { Icon: CopyCheck, title: 'Deduplicated by content', text: 'Identical content inside a workspace is stored once and counted once toward your quota. Identical files across workspaces never share an object.' },
  { Icon: ChartColumn, title: 'Storage analytics', text: 'Real snapshots recorded after every upload, restore and delete. See usage trends, upload activity and storage by file type over 7 days, 30 days or all time.' },
  { Icon: Eye, title: 'Browser previews', text: 'Read PDFs in a built-in viewer, zoom into PNG and JPG images, and see DOCX details before downloading. Previewing respects workspace permissions.' },
  { Icon: LockKeyhole, title: 'Roles that mean something', text: 'Owners manage invites, members and deletion. Members upload, download, restore versions and create share links. Every rule is enforced on the server and in the database.' },
];

const SECURITY_POINTS: { Icon: LucideIcon; title: string; text: string }[] = [
  { Icon: Database, title: 'Row-level security', text: 'Every table is protected by PostgreSQL RLS: a user only ever sees rows of workspaces they belong to.' },
  { Icon: Shield, title: 'Server-side authorization', text: 'Each API request verifies the Supabase session and workspace membership before touching data.' },
  { Icon: LockKeyhole, title: 'Private storage + signed URLs', text: 'The bucket stays private. Downloads use signed URLs that expire after 60 seconds.' },
  { Icon: KeyRound, title: 'Hashed secrets', text: 'Share tokens and invite codes are stored as SHA-256 hashes and shown to their creator only once.' },
  { Icon: FileText, title: 'Real file validation', text: 'Magic-byte signatures, DOCX structure checks, MIME and extension checks — renamed executables are rejected.' },
  { Icon: ShieldCheck, title: 'Rate limits in PostgreSQL', text: 'Share creation, invite redemption and uploads are rate-limited with counters shared across serverless instances.' },
];

function Features() {
  return (
    <section id="features" className="mx-auto max-w-6xl px-4 py-20 sm:px-6 sm:py-24">
      <div className="mx-auto max-w-2xl text-center">
        <p className="text-xs font-semibold uppercase tracking-[0.1em] text-primary">Features</p>
        <h2 className="mt-3 text-3xl font-semibold tracking-[-0.03em] text-foreground sm:text-4xl">
          Everything a campus workspace needs
        </h2>
        <p className="mt-4 text-[15px] leading-relaxed text-muted-foreground">
          Built like a real SaaS product, not a demo: real authentication, real object storage, real versioning and real
          isolation — with the hackathon rules baked in.
        </p>
      </div>

      <div className="mt-12 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {/* Highlight card with version visual */}
        <article className="relative overflow-hidden rounded-2xl border border-border bg-card p-6 shadow-xs md:col-span-2">
          <span className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <History className="size-5" aria-hidden="true" />
          </span>
          <h3 className="mt-4 text-lg font-semibold tracking-[-0.015em] text-foreground">Version history that never surprises you</h3>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted-foreground">
            Upload a file with the same name and it becomes a new version. CampusDrive keeps the three most recent versions,
            automatically removes the oldest, and lets you restore any retained version by cloning it into a fresh version —
            history is never rewritten.
          </p>
          <div className="mt-6 flex flex-col gap-3 rounded-xl border border-border bg-background/70 p-4 sm:flex-row sm:items-center">
            <div className="flex flex-wrap items-center gap-2">
              {['v1', 'v2', 'v3'].map((version, index) => (
                <span
                  key={version}
                  className={cn(
                    'inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 font-mono text-xs font-medium',
                    index === 2 ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground',
                  )}
                >
                  {version}
                  {index === 2 ? <span className="font-sans text-[10px] font-normal opacity-80">current</span> : null}
                </span>
              ))}
              <ArrowRight className="size-4 text-muted-foreground" aria-hidden="true" />
              <span className="inline-flex h-8 items-center rounded-lg border border-dashed border-border px-2.5 font-mono text-xs text-muted-foreground">
                v4 upload → v1 removed
              </span>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground sm:ml-auto sm:max-w-[13rem]">
              If nothing else references v1&apos;s content, its stored object is deleted and the space is freed.
            </p>
          </div>
        </article>

        {FEATURES.map(({ Icon, title, text }) => (
          <article key={title} className="rounded-2xl border border-border bg-card p-6 shadow-xs transition-[border-color,box-shadow] hover:border-primary/25 hover:shadow-md hover:shadow-zinc-950/[0.035]">
            <span className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <Icon className="size-5" aria-hidden="true" />
            </span>
            <h3 className="mt-4 text-[15px] font-semibold tracking-[-0.01em] text-foreground">{title}</h3>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{text}</p>
          </article>
        ))}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// How it works
// ---------------------------------------------------------------------------
const STEPS: { Icon: LucideIcon; step: string; title: string; text: string }[] = [
  { Icon: Sparkles, step: '01', title: 'Create your workspace', text: 'Sign up, name your workspace and pick its type — club, department, society or other. You become its owner instantly.' },
  { Icon: Upload, step: '02', title: 'Upload & organize', text: 'Add PDFs, PNGs, JPGs and DOCX files up to 15 MB total. Same filename? It becomes the next version automatically.' },
  { Icon: KeyRound, step: '03', title: 'Invite your team', text: 'Owners generate invite codes with an expiry and usage limit. Members join with the code and see only your workspace.' },
  { Icon: Timer, step: '04', title: 'Share & track', text: 'Send a link that expires in 10 minutes, then follow real downloads, uploads and storage trends in analytics.' },
];

function HowItWorks() {
  return (
    <section id="how-it-works" className="border-y border-border bg-card/40">
      <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6 sm:py-24">
        <div className="mx-auto max-w-2xl text-center">
          <p className="text-xs font-semibold uppercase tracking-[0.1em] text-primary">How it works</p>
          <h2 className="mt-3 text-3xl font-semibold tracking-[-0.03em] text-foreground sm:text-4xl">From zero to a private cloud in minutes</h2>
          <p className="mt-4 text-[15px] leading-relaxed text-muted-foreground">No setup, no servers to manage, no credit card. Just a workspace that belongs to your team.</p>
        </div>

        <ol className="mt-12 grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          {STEPS.map(({ Icon, step, title, text }) => (
            <li key={step} className="relative rounded-2xl border border-border bg-background p-5">
              <div className="flex items-center justify-between">
                <span className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <Icon className="size-5" aria-hidden="true" />
                </span>
                <span className="font-mono text-xs font-medium text-muted-foreground/70">{step}</span>
              </div>
              <h3 className="mt-4 text-[15px] font-semibold tracking-[-0.01em] text-foreground">{title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{text}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Security
// ---------------------------------------------------------------------------
function SecuritySection() {
  return (
    <section id="security" className="mx-auto max-w-6xl px-4 py-20 sm:px-6 sm:py-24">
      <div className="relative overflow-hidden rounded-3xl bg-[#1b1842] px-6 py-10 text-indigo-50 sm:px-10 sm:py-14 lg:px-14">
        <div className="bg-dot-grid absolute inset-0 text-indigo-200 opacity-30" aria-hidden="true" />
        <div className="absolute -right-24 -top-24 size-80 rounded-full bg-indigo-500/25 blur-3xl" aria-hidden="true" />
        <div className="absolute -bottom-32 -left-20 size-80 rounded-full bg-blue-500/15 blur-3xl" aria-hidden="true" />

        <div className="relative grid gap-10 lg:grid-cols-[0.9fr_1.1fr] lg:gap-14">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs font-medium text-indigo-100">
              <ShieldCheck className="size-3.5" aria-hidden="true" />
              Security &amp; privacy
            </span>
            <h2 className="mt-5 text-3xl font-semibold leading-[1.12] tracking-[-0.03em] text-white sm:text-4xl">
              Isolated by design.
              <br />
              Private by default.
            </h2>
            <p className="mt-4 max-w-md text-[15px] leading-relaxed text-indigo-200/85">
              Tenant isolation isn&apos;t a filter in the interface — it&apos;s enforced in PostgreSQL and checked again on every
              API request. Your club&apos;s files are never one guessed ID away from another workspace.
            </p>
            <div className="mt-7 rounded-2xl border border-white/10 bg-white/[0.05] p-4">
              <p className="text-xs font-semibold uppercase tracking-[0.08em] text-indigo-300/80">Defense in depth</p>
              <p className="mt-1.5 text-sm leading-relaxed text-indigo-100/90">
                Every user-scoped query runs as a non-privileged role whose JWT claims PostgreSQL checks against row-level
                security policies — even if application code had a bug, another tenant&apos;s rows stay invisible.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                {['Authenticated API', 'RLS-scoped DB role', 'Private bucket', 'Hashed tokens'].map((tag) => (
                  <span key={tag} className="rounded-md border border-white/10 bg-white/[0.06] px-2 py-1 text-[11px] font-medium text-indigo-100">
                    {tag}
                  </span>
                ))}
              </div>
            </div>
          </div>

          <ul className="grid gap-x-6 gap-y-6 sm:grid-cols-2">
            {SECURITY_POINTS.map(({ Icon, title, text }) => (
              <li key={title} className="flex gap-3.5">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/[0.07] text-indigo-100">
                  <Icon className="size-[18px]" aria-hidden="true" />
                </span>
                <div>
                  <h3 className="text-sm font-medium text-white">{title}</h3>
                  <p className="mt-1 text-[13px] leading-relaxed text-indigo-200/75">{text}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Cloud infrastructure
// ---------------------------------------------------------------------------
const LAYERS: { label: string; title: string; Icon: LucideIcon; model: string; points: string[] }[] = [
  {
    label: 'Layer 1 · Client',
    title: 'Your browser',
    Icon: Eye,
    model: 'Next.js App Router · React · Tailwind · Recharts',
    points: ['Session cookies are HTTP-only via Supabase SSR', 'Large files upload straight to private storage', 'Every action calls a REST API — no client-side trust'],
  },
  {
    label: 'Layer 2 · Hosting & API',
    title: 'Vercel',
    Icon: Server,
    model: 'PaaS · Serverless Functions + Edge Middleware',
    points: ['Next.js pages and 20+ REST route handlers', 'Stateless functions: state lives in Postgres & Storage', 'Automatic deploys from GitHub on every push'],
  },
  {
    label: 'Layer 3 · Data & identity',
    title: 'Supabase',
    Icon: Database,
    model: 'Managed PostgreSQL · Auth · Object Storage',
    points: ['Auth: email + password sessions with JWTs', 'PostgreSQL 16 with row-level security on every table', 'Private S3-compatible bucket with signed URLs'],
  },
];

function Infrastructure() {
  return (
    <section id="infrastructure" className="border-y border-border bg-card/40">
      <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6 sm:py-24">
        <div className="mx-auto max-w-2xl text-center">
          <p className="text-xs font-semibold uppercase tracking-[0.1em] text-primary">Cloud infrastructure</p>
          <h2 className="mt-3 text-3xl font-semibold tracking-[-0.03em] text-foreground sm:text-4xl">One serverless app, three managed layers</h2>
          <p className="mt-4 text-[15px] leading-relaxed text-muted-foreground">
            CampusDrive is stateless by design. Any function instance can serve any request, which is what makes redeploys and
            scaling safe.
          </p>
        </div>

        <div className="mt-12 grid items-stretch gap-3 lg:grid-cols-[1fr_auto_1fr_auto_1fr]">
          {LAYERS.map((layer, index) => (
            <div key={layer.title} className="contents">
              <article className="flex flex-col rounded-2xl border border-border bg-background p-5">
                <div className="flex items-center justify-between">
                  <span className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
                    <layer.Icon className="size-5" aria-hidden="true" />
                  </span>
                  <span className="text-[11px] font-medium text-muted-foreground">{layer.label}</span>
                </div>
                <h3 className="mt-4 text-lg font-semibold tracking-[-0.015em] text-foreground">{layer.title}</h3>
                <p className="mt-1 text-xs font-medium text-primary">{layer.model}</p>
                <ul className="mt-4 space-y-2">
                  {layer.points.map((point) => (
                    <li key={point} className="flex items-start gap-2 text-[13px] leading-relaxed text-muted-foreground">
                      <Check className="mt-0.5 size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                      {point}
                    </li>
                  ))}
                </ul>
              </article>
              {index < LAYERS.length - 1 ? (
                <div className="flex items-center justify-center py-1 lg:py-0" aria-hidden="true">
                  <span className="flex size-8 items-center justify-center rounded-full border border-border bg-card text-muted-foreground">
                    <ArrowRight className="size-4 rotate-90 lg:rotate-0" />
                  </span>
                </div>
              ) : null}
            </div>
          ))}
        </div>

        <div className="mt-8 grid gap-3 sm:grid-cols-3">
          {[
            { Icon: HardDrive, title: 'Zero-cost stack', text: 'Vercel Hobby · Supabase Free · GitHub. No paid tiers, no credit card.' },
            { Icon: Cloud, title: 'Stateless serverless', text: 'Functions hold no data locally, so every redeploy keeps files, versions and logs intact.' },
            { Icon: GitBranch, title: 'Deploy with Git', text: 'Every push to GitHub builds and ships through Vercel; Supabase holds durable state.' },
          ].map(({ Icon, title, text }) => (
            <div key={title} className="flex gap-3 rounded-xl border border-border bg-background p-4">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                <Icon className="size-4" aria-hidden="true" />
              </span>
              <div>
                <p className="text-sm font-medium text-foreground">{title}</p>
                <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{text}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// CTA + footer
// ---------------------------------------------------------------------------
function CtaSection() {
  return (
    <section className="mx-auto max-w-6xl px-4 py-20 sm:px-6 sm:py-24">
      <div className="relative overflow-hidden rounded-3xl border border-border bg-card px-6 py-12 text-center shadow-xs sm:px-12 sm:py-16">
        <div className="bg-dot-grid pointer-events-none absolute inset-0 text-primary opacity-30 [mask-image:radial-gradient(ellipse_at_center,black,transparent_75%)]" aria-hidden="true" />
        <div className="relative mx-auto max-w-2xl">
          <LogoMark className="mx-auto size-11 rounded-xl" />
          <h2 className="mt-5 text-3xl font-semibold tracking-[-0.03em] text-foreground sm:text-4xl">Ready to give your club its own cloud?</h2>
          <p className="mt-4 text-[15px] leading-relaxed text-muted-foreground">
            Create a workspace in under a minute. Invite your team, upload your first file and share it with a link that
            expires in 10 minutes.
          </p>
          <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Link href="/register" className={buttonClasses('default', 'lg', 'h-11 w-full px-6 text-[15px] sm:w-auto')}>
              Get Started
              <ArrowRight aria-hidden="true" />
            </Link>
            <Link href="/login" className={buttonClasses('outline', 'lg', 'h-11 w-full px-6 text-[15px] sm:w-auto')}>
              Sign in to your workspace
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}

function LandingFooter() {
  return (
    <footer className="border-t border-border bg-card/40">
      <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
        <div className="grid gap-10 md:grid-cols-[1.4fr_1fr_1fr_1fr]">
          <div>
            <Logo />
            <p className="mt-3 max-w-xs text-sm leading-relaxed text-muted-foreground">
              One cloud. Every club. Private spaces. A multi-tenant file vault for ABES Engineering College.
            </p>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">Product</p>
            <ul className="mt-3 space-y-2 text-sm">
              <li><a href="#features" className="text-muted-foreground transition-colors hover:text-foreground">Features</a></li>
              <li><a href="#how-it-works" className="text-muted-foreground transition-colors hover:text-foreground">How it works</a></li>
              <li><a href="#security" className="text-muted-foreground transition-colors hover:text-foreground">Security</a></li>
              <li><a href="#infrastructure" className="text-muted-foreground transition-colors hover:text-foreground">Infrastructure</a></li>
            </ul>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">Get started</p>
            <ul className="mt-3 space-y-2 text-sm">
              <li><Link href="/register" className="text-muted-foreground transition-colors hover:text-foreground">Create an account</Link></li>
              <li><Link href="/login" className="text-muted-foreground transition-colors hover:text-foreground">Log in</Link></li>
              <li><Link href="/onboarding" className="text-muted-foreground transition-colors hover:text-foreground">Workspace setup</Link></li>
              <li><Link href="/health" className="inline-flex items-center gap-1 text-muted-foreground transition-colors hover:text-foreground">System health <ArrowUpRight className="size-3" aria-hidden="true" /></Link></li>
            </ul>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">Built for</p>
            <ul className="mt-3 space-y-2 text-sm text-muted-foreground">
              <li>ABES Engineering College</li>
              <li>Cloud Hackathon 2026</li>
              <li>Problem Statement 3 — CampusDrive</li>
            </ul>
          </div>
        </div>
        <div className="mt-10 flex flex-col gap-2 border-t border-border pt-6 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          <p>© 2026 CampusDrive. Built for ABES Engineering College.</p>
          <p>Free tier only · Vercel Hobby · Supabase Free · GitHub</p>
        </div>
      </div>
    </footer>
  );
}

export function LandingPage() {
  return (
    <div className="min-h-dvh bg-background">
      <LandingNav />
      <main>
        <Hero />
        <StatsStrip />
        <Features />
        <HowItWorks />
        <SecuritySection />
        <Infrastructure />
        <CtaSection />
      </main>
      <LandingFooter />
    </div>
  );
}
