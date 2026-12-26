'use client';

import {
  Activity,
  Bell,
  ChartColumn,
  Check,
  ChevronDown,
  ChevronsUpDown,
  Clock,
  FolderOpen,
  HardDrive,
  LayoutDashboard,
  Link2,
  LogOut,
  Menu,
  Moon,
  Plus,
  Search,
  Settings,
  Sun,
  Users,
  CircleAlert,
  type LucideIcon,
} from 'lucide-react';
import { useTheme } from 'next-themes';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { ActivityRow } from '@/components/activity/activity-row';
import { Logo, LogoMark } from '@/components/brand';
import {
  WorkspaceProvider,
  useWorkspace,
  type SessionUser,
} from '@/components/app/workspace-context';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Progress } from '@/components/ui/progress';
import { SimpleTooltip } from '@/components/ui/tooltip';
import { TENANT_TYPE_LABEL } from '@/config/app-config';
import { apiFetch, clientErrorMessage } from '@/lib/client/api';
import type { ActivityItem, TenantSummary } from '@/lib/client/types';
import { formatBytes } from '@/lib/format';
import { createClient } from '@/lib/supabase/client';
import { cn } from '@/lib/utils';

type NavItem = { href: string; label: string; Icon: LucideIcon; exact?: boolean };

const NAV_GROUPS: { label: string; items: NavItem[] }[] = [
  {
    label: 'Workspace',
    items: [
      { href: '/app', label: 'Overview', Icon: LayoutDashboard, exact: true },
      { href: '/app/files', label: 'All Files', Icon: FolderOpen },
      { href: '/app/recent', label: 'Recent', Icon: Clock },
      { href: '/app/links', label: 'Shared Links', Icon: Link2 },
    ],
  },
  {
    label: 'Insights',
    items: [
      { href: '/app/activity', label: 'Activity', Icon: Activity },
      { href: '/app/analytics', label: 'Analytics', Icon: ChartColumn },
    ],
  },
  {
    label: 'Manage',
    items: [
      { href: '/app/members', label: 'Members', Icon: Users },
      { href: '/app/settings', label: 'Settings', Icon: Settings },
    ],
  },
];

const PAGE_TITLES: Record<string, string> = {
  '/app': 'Overview',
  '/app/files': 'All Files',
  '/app/recent': 'Recent',
  '/app/links': 'Shared Links',
  '/app/activity': 'Activity',
  '/app/analytics': 'Analytics',
  '/app/members': 'Members',
  '/app/settings': 'Settings',
};

function usageBarClass(percent: number): string {
  if (percent >= 90) return 'bg-destructive';
  if (percent >= 70) return 'bg-amber-500';
  return 'bg-primary';
}

// ---------------------------------------------------------------------------
// Sidebar
// ---------------------------------------------------------------------------
function WorkspaceSwitcher({ onNavigate }: { onNavigate?: () => void }) {
  const { tenant, tenants, switchTenant } = useWorkspace();
  const router = useRouter();
  if (!tenant) return null;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label="Switch workspace"
          data-testid="workspace-switcher"
          className="flex w-full cursor-pointer items-center gap-2.5 rounded-xl border border-border bg-card px-2.5 py-2 text-left shadow-xs outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-primary text-xs font-semibold uppercase text-primary-foreground">
            {tenant.name.slice(0, 1)}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium leading-tight text-foreground">{tenant.name}</span>
            <span className="mt-0.5 block truncate text-[11px] leading-tight text-muted-foreground">
              {TENANT_TYPE_LABEL[tenant.type]} workspace
            </span>
          </span>
          <ChevronsUpDown className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-[262px]">
        <DropdownMenuLabel>Your workspaces</DropdownMenuLabel>
        {tenants.map((item) => (
          <DropdownMenuItem
            key={item.id}
            onSelect={() => {
              switchTenant(item.id);
              onNavigate?.();
            }}
            className="gap-2.5"
          >
            <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-xs font-semibold uppercase text-primary">
              {item.name.slice(0, 1)}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium text-foreground">{item.name}</span>
              <span className="block text-[11px] text-muted-foreground">
                {TENANT_TYPE_LABEL[item.type]} · {item.role === 'owner' ? 'Owner' : 'Member'}
              </span>
            </span>
            {item.id === tenant.id ? <Check className="size-4 !text-primary" aria-hidden="true" /> : null}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={() => {
            onNavigate?.();
            router.push('/onboarding');
          }}
        >
          <Plus aria-hidden="true" />
          Create or join a workspace
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function StorageWidget({ tenant, onNavigate }: { tenant: TenantSummary; onNavigate?: () => void }) {
  return (
    <div className="border-t border-sidebar-border p-3">
      <Link
        href={`/app/analytics?w=${tenant.id}`}
        onClick={onNavigate}
        className="block rounded-xl border border-border bg-card p-3 outline-none transition-colors hover:border-primary/30 focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-foreground">
            <HardDrive className="size-3.5 text-muted-foreground" aria-hidden="true" />
            Storage
          </span>
          <span className="text-xs tabular-nums text-muted-foreground">{tenant.usagePercent}%</span>
        </div>
        <Progress value={tenant.usagePercent} className="mt-2.5 h-1.5" indicatorClassName={usageBarClass(tenant.usagePercent)} label="Workspace storage usage" />
        <p className="mt-2 text-xs text-muted-foreground">
          <span className="font-medium text-foreground">{formatBytes(tenant.usedBytes)}</span> of {formatBytes(tenant.quotaBytes)} used
        </p>
        <p className="mt-0.5 text-[11px] text-muted-foreground/85">{formatBytes(tenant.remainingBytes)} available</p>
      </Link>
    </div>
  );
}

function SidebarContent({ onNavigate }: { onNavigate?: () => void }) {
  const { tenant } = useWorkspace();
  const pathname = usePathname();

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-14 shrink-0 items-center px-4">
        <Logo href={tenant ? `/app?w=${tenant.id}` : '/app'} />
      </div>
      <div className="px-3 pb-3">
        <WorkspaceSwitcher onNavigate={onNavigate} />
      </div>
      <nav aria-label="Workspace navigation" className="scrollbar-slim flex-1 space-y-5 overflow-y-auto px-3 py-2">
        {NAV_GROUPS.map((group) => (
          <div key={group.label}>
            <p className="px-2.5 pb-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground/75">{group.label}</p>
            <ul className="space-y-0.5">
              {group.items.map(({ href, label, Icon, exact }) => {
                const active = exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
                return (
                  <li key={href}>
                    <Link
                      href={tenant ? `${href}?w=${tenant.id}` : href}
                      onClick={onNavigate}
                      aria-current={active ? 'page' : undefined}
                      className={cn(
                        'group flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50',
                        active ? 'bg-primary/10 font-medium text-primary' : 'text-muted-foreground hover:bg-accent hover:text-foreground',
                      )}
                    >
                      <Icon
                        className={cn('size-4 shrink-0', active ? 'text-primary' : 'text-muted-foreground/80 group-hover:text-foreground')}
                        strokeWidth={2}
                        aria-hidden="true"
                      />
                      {label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
      {tenant ? <StorageWidget tenant={tenant} onNavigate={onNavigate} /> : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Topbar
// ---------------------------------------------------------------------------
function NotificationsMenu({ tenant }: { tenant: TenantSummary }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<ActivityItem[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setItems(null);
    setError(null);
  }, [tenant.id]);

  const handleOpenChange = async (next: boolean) => {
    setOpen(next);
    if (!next) return;
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<{ items: ActivityItem[] }>(`/api/tenants/${tenant.id}/activity?limit=5`);
      setItems(data.items);
    } catch (caught) {
      setError(clientErrorMessage(caught, 'Could not load recent activity.'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <DropdownMenu open={open} onOpenChange={handleOpenChange}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="Notifications" data-testid="notifications-button">
          <Bell aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-[340px] p-0">
        <div className="flex items-center justify-between px-4 pb-2 pt-3.5">
          <div>
            <p className="text-sm font-semibold text-foreground">Notifications</p>
            <p className="text-xs text-muted-foreground">Latest activity in {tenant.name}</p>
          </div>
          {items && items.length > 0 ? <Badge variant="neutral">{items.length}</Badge> : null}
        </div>
        <div className="max-h-[340px] overflow-y-auto border-t border-border px-2 py-1">
          {loading ? (
            <div className="space-y-2 p-2">
              {[0, 1, 2].map((row) => (
                <div key={row} className="flex items-center gap-3">
                  <div className="size-8 animate-pulse rounded-lg bg-muted" />
                  <div className="flex-1 space-y-1.5">
                    <div className="h-3 w-4/5 animate-pulse rounded bg-muted" />
                    <div className="h-2.5 w-16 animate-pulse rounded bg-muted" />
                  </div>
                </div>
              ))}
            </div>
          ) : error ? (
            <p className="px-3 py-5 text-sm text-muted-foreground">{error}</p>
          ) : items && items.length > 0 ? (
            <ul className="divide-y divide-border/70">
              {items.map((item) => (
                <ActivityRow key={item.id} item={item} timestamp="relative" className="px-2 py-3" />
              ))}
            </ul>
          ) : (
            <p className="px-3 py-5 text-sm text-muted-foreground">No activity yet. Upload a file to get started.</p>
          )}
        </div>
        <div className="border-t border-border p-1">
          <DropdownMenuItem onSelect={() => router.push(`/app/activity?w=${tenant.id}`)} className="justify-center text-xs font-medium text-primary focus:text-primary">
            View all activity
          </DropdownMenuItem>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  return (
    <SimpleTooltip label="Toggle light / dark theme">
      <Button
        variant="ghost"
        size="icon"
        aria-label="Toggle light or dark theme"
        data-testid="theme-toggle"
        onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
      >
        <Sun className="hidden dark:block" aria-hidden="true" />
        <Moon className="block dark:hidden" aria-hidden="true" />
      </Button>
    </SimpleTooltip>
  );
}

function Topbar({ onOpenMobile }: { onOpenMobile: () => void }) {
  const { tenant, user } = useWorkspace();
  const router = useRouter();
  const pathname = usePathname();
  const [search, setSearch] = useState('');
  const [profileName, setProfileName] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    let active = true;
    apiFetch<{ profile: { fullName: string; email: string } }>('/api/me')
      .then((data) => {
        if (active) setProfileName(data.profile.fullName || data.profile.email || null);
      })
      .catch(() => {
        // The menu falls back to the auth email.
      });
    return () => {
      active = false;
    };
  }, []);

  const displayName = profileName || user.email || 'Your account';

  const submitSearch = (event: React.FormEvent) => {
    event.preventDefault();
    if (!tenant) return;
    const query = search.trim();
    router.push(`/app/files?w=${tenant.id}${query ? `&search=${encodeURIComponent(query)}` : ''}`);
  };

  const signOut = async () => {
    setSigningOut(true);
    try {
      await createClient().auth.signOut();
      router.replace('/login');
      router.refresh();
    } catch {
      toast.error('We could not sign you out. Please try again.');
      setSigningOut(false);
    }
  };

  if (!tenant) return null;
  const pageTitle = PAGE_TITLES[pathname] ?? 'Workspace';

  return (
    <header className="sticky top-0 z-20 flex h-14 items-center gap-2 border-b border-border bg-background/85 px-4 backdrop-blur-md sm:px-6 lg:px-8">
      <Button variant="ghost" size="icon" className="lg:hidden" onClick={onOpenMobile} aria-label="Open navigation">
        <Menu aria-hidden="true" />
      </Button>

      <div className="min-w-0 flex-1">
        <p className="truncate text-sm text-muted-foreground">
          <span className="font-medium text-foreground">{pageTitle}</span>
          <span className="mx-1.5 hidden text-muted-foreground/50 sm:inline">/</span>
          <span className="hidden sm:inline">{tenant.name}</span>
        </p>
      </div>

      <form onSubmit={submitSearch} className="hidden md:block" role="search">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search files…"
            aria-label="Search files in this workspace"
            className="h-9 w-56 rounded-lg border border-input bg-card pl-8 pr-3 text-sm text-foreground shadow-xs outline-none transition-[width,border-color,box-shadow] placeholder:text-muted-foreground/70 focus:w-72 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25 lg:w-64"
          />
        </div>
      </form>

      <SimpleTooltip label="Search files">
        <Button
          variant="ghost"
          size="icon"
          className="md:hidden"
          aria-label="Search files"
          onClick={() => router.push(`/app/files?w=${tenant.id}&focus=search`)}
        >
          <Search aria-hidden="true" />
        </Button>
      </SimpleTooltip>

      <NotificationsMenu tenant={tenant} />
      <ThemeToggle />

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label="Account menu"
            data-testid="account-menu"
            className="ml-0.5 inline-flex cursor-pointer items-center gap-1.5 rounded-lg p-0.5 outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            <Avatar name={displayName} size="md" />
            <ChevronDown className="size-3.5 text-muted-foreground" aria-hidden="true" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          <div className="flex items-center gap-3 px-2.5 py-2">
            <Avatar name={displayName} size="md" />
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-foreground">{displayName}</p>
              <p className="truncate text-xs text-muted-foreground">{user.email ?? 'Signed in'}</p>
            </div>
          </div>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => router.push(`/app/settings?w=${tenant.id}&tab=profile`)}>
            <Users aria-hidden="true" />
            Profile settings
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => router.push(`/app/settings?w=${tenant.id}&tab=workspace`)}>
            <Settings aria-hidden="true" />
            Workspace settings
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem destructive disabled={signingOut} onSelect={(event) => { event.preventDefault(); void signOut(); }}>
            <LogOut aria-hidden="true" />
            {signingOut ? 'Signing out…' : 'Sign out'}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </header>
  );
}

// ---------------------------------------------------------------------------
// Loading / error states + shell
// ---------------------------------------------------------------------------
function FullScreenMessage({ children }: { children: ReactNode }) {
  return <div className="flex min-h-dvh flex-col items-center justify-center gap-4 px-6 text-center">{children}</div>;
}

function Shell({ children }: { children: ReactNode }) {
  const { loading, error, tenants, tenant, retry } = useWorkspace();
  const router = useRouter();
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  const redirected = useRef(false);

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!loading && !error && tenants.length === 0 && !redirected.current) {
      redirected.current = true;
      router.replace('/onboarding');
    }
  }, [loading, error, tenants.length, router]);

  useEffect(() => {
    if (error) redirected.current = false;
  }, [error]);

  if (loading) {
    return (
      <FullScreenMessage>
        <LogoMark className="size-10 rounded-xl" />
        <div className="flex items-center gap-2.5 text-sm text-muted-foreground">
          <span className="size-4 animate-spin rounded-full border-2 border-muted border-t-primary" aria-hidden="true" />
          Loading your workspaces…
        </div>
      </FullScreenMessage>
    );
  }

  if (error) {
    return (
      <FullScreenMessage>
        <span className="flex size-12 items-center justify-center rounded-xl bg-destructive/10 text-destructive">
          <CircleAlert className="size-6" aria-hidden="true" />
        </span>
        <div>
          <p className="text-base font-semibold text-foreground">We couldn&apos;t load your workspaces</p>
          <p className="mt-1 max-w-sm text-sm text-muted-foreground">{error}</p>
        </div>
        <Button onClick={() => void retry()}>Try again</Button>
      </FullScreenMessage>
    );
  }

  if (!tenant) {
    return (
      <FullScreenMessage>
        <LogoMark className="size-10 rounded-xl" />
        <p className="text-sm text-muted-foreground">Setting up your onboarding…</p>
      </FullScreenMessage>
    );
  }

  return (
    <div className="min-h-dvh bg-background">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[264px] flex-col border-r border-sidebar-border bg-sidebar lg:flex">
        <SidebarContent />
      </aside>

      <Dialog open={mobileOpen} onOpenChange={setMobileOpen}>
        <DialogContent variant="drawer-left" hideClose className="p-0">
          <DialogTitle className="sr-only">Navigation</DialogTitle>
          <DialogDescription className="sr-only">Workspace navigation and storage usage</DialogDescription>
          <SidebarContent onNavigate={() => setMobileOpen(false)} />
        </DialogContent>
      </Dialog>

      <div className="lg:pl-[264px]">
        <Topbar onOpenMobile={() => setMobileOpen(true)} />
        <main className="mx-auto w-full max-w-[1280px] px-4 pb-20 pt-6 sm:px-6 lg:px-8 lg:pt-8">{children}</main>
      </div>
    </div>
  );
}

export function AppShell({ user, children }: { user: SessionUser; children: ReactNode }) {
  return (
    <Suspense
      fallback={
        <FullScreenMessage>
          <LogoMark className="size-10 rounded-xl" />
          <p className="text-sm text-muted-foreground">Loading your workspaces…</p>
        </FullScreenMessage>
      }
    >
      <WorkspaceProvider user={user}>
        <Shell>{children}</Shell>
      </WorkspaceProvider>
    </Suspense>
  );
}
