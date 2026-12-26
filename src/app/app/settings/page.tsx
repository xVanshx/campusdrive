'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  Building2,
  Check,
  Copy,
  Crown,
  Database,
  HardDrive,
  History,
  KeyRound,
  Layers,
  Lock,
  LogOut,
  Mail,
  ShieldCheck,
  UserRound,
} from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { FormAlert } from '@/components/auth/form-alert';
import { useWorkspace } from '@/components/app/workspace-context';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ErrorCard, Skeleton } from '@/components/ui/skeleton';
import { FieldError, Input, Label } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { Select } from '@/components/ui/select';
import { APP_CONFIG, TENANT_TYPE_LABEL } from '@/config/app-config';
import { apiFetch, clientErrorMessage } from '@/lib/client/api';
import type { UsageSummary } from '@/lib/client/types';
import { formatBytes, formatDateTime, formatPercent } from '@/lib/format';
import { createClient } from '@/lib/supabase/client';
import { cn } from '@/lib/utils';

type Tab = 'workspace' | 'storage' | 'profile';

const TABS: { value: Tab; label: string; Icon: typeof Building2 }[] = [
  { value: 'workspace', label: 'Workspace', Icon: Building2 },
  { value: 'storage', label: 'Storage', Icon: HardDrive },
  { value: 'profile', label: 'Profile', Icon: UserRound },
];

const TYPE_VALUES = [...APP_CONFIG.tenantTypes] as [string, ...string[]];

const workspaceSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Workspace name must be at least 2 characters.')
    .max(APP_CONFIG.tenant.maxNameLength, `Workspace name must be at most ${APP_CONFIG.tenant.maxNameLength} characters.`),
  type: z.enum(TYPE_VALUES as [string, ...string[]]),
});
type WorkspaceValues = z.infer<typeof workspaceSchema>;

const profileSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, 'Name must be at least 2 characters.')
    .max(APP_CONFIG.profile.maxNameLength, `Name must be at most ${APP_CONFIG.profile.maxNameLength} characters.`),
});
type ProfileValues = z.infer<typeof profileSchema>;

type ProfileData = { id: string; email: string; fullName: string; createdAt: string };

const STORAGE_RULES = [
  { Icon: HardDrive, title: '15 MB per workspace, always', text: 'The quota is fixed and enforced by the database — it cannot be changed from the app.' },
  { Icon: History, title: 'Three versions, then rotation', text: 'Uploading a 4th version of a file removes the oldest one. If nothing else uses its stored object, that space is freed immediately.' },
  { Icon: Layers, title: 'Deduplicated by SHA-256', text: 'Identical content inside a workspace is stored once and counted once. Identical files in different workspaces never share an object.' },
  { Icon: ShieldCheck, title: 'Safe under concurrency', text: 'Every upload, restore and delete locks the workspace while it checks the quota, so parallel uploads can never overshoot 15 MB.' },
];

function SettingsContent() {
  const { tenant, role, refresh } = useWorkspace();
  const tenantId = tenant?.id ?? '';
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const tabParam = searchParams.get('tab');
  const tab: Tab = TABS.some((item) => item.value === tabParam) ? (tabParam as Tab) : 'workspace';

  const [profile, setProfile] = useState<ProfileData | null>(null);
  const [usage, setUsage] = useState<UsageSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState(false);
  const [sendingReset, setSendingReset] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const setTab = (next: Tab) => {
    if (!tenantId) return;
    const params = new URLSearchParams(searchParams.toString());
    if (next === 'workspace') params.delete('tab');
    else params.set('tab', next);
    params.set('w', tenantId);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  };

  useEffect(() => {
    if (!tenantId) return;
    let active = true;
    setLoading(true);
    setError(null);
    Promise.all([
      apiFetch<{ profile: ProfileData }>('/api/me'),
      apiFetch<{ usage: UsageSummary }>(`/api/tenants/${tenantId}/usage`),
    ])
      .then(([profileData, usageData]) => {
        if (!active) return;
        setProfile(profileData.profile);
        setUsage(usageData.usage);
      })
      .catch((caught) => {
        if (active) setError(clientErrorMessage(caught, 'We could not load your settings.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [tenantId, reloadKey]);

  const workspaceForm = useForm<WorkspaceValues>({
    resolver: zodResolver(workspaceSchema),
    defaultValues: { name: '', type: 'club' },
  });
  const profileForm = useForm<ProfileValues>({ resolver: zodResolver(profileSchema), defaultValues: { fullName: '' } });

  useEffect(() => {
    if (tenant) workspaceForm.reset({ name: tenant.name, type: tenant.type });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenant?.id, tenant?.name, tenant?.type]);

  useEffect(() => {
    if (profile) profileForm.reset({ fullName: profile.fullName });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.id, profile?.fullName]);

  const onSaveWorkspace = workspaceForm.handleSubmit(async (values) => {
    setWorkspaceError(null);
    try {
      await apiFetch(`/api/tenants/${tenantId}`, { method: 'PATCH', body: { name: values.name.trim(), type: values.type } });
      toast.success('Workspace settings updated');
      await refresh();
    } catch (caught) {
      setWorkspaceError(clientErrorMessage(caught, 'The workspace settings could not be saved. Please try again.'));
    }
  });

  const onSaveProfile = profileForm.handleSubmit(async (values) => {
    setProfileError(null);
    try {
      const data = await apiFetch<{ profile: ProfileData }>('/api/me', { method: 'PATCH', body: { fullName: values.fullName.trim() } });
      setProfile(data.profile);
      toast.success('Profile updated');
    } catch (caught) {
      setProfileError(clientErrorMessage(caught, 'Your profile could not be saved. Please try again.'));
    }
  });

  const copyWorkspaceId = useCallback(async () => {
    if (!tenantId) return;
    try {
      await navigator.clipboard.writeText(tenantId);
      setCopiedId(true);
      toast.success('Workspace ID copied');
      setTimeout(() => setCopiedId(false), 2000);
    } catch {
      toast.error('Could not copy automatically. Select the ID and copy it manually.');
    }
  }, [tenantId]);

  const sendPasswordReset = async () => {
    if (!profile || sendingReset) return;
    setSendingReset(true);
    try {
      const supabase = createClient();
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(profile.email, {
        redirectTo: `${window.location.origin}/auth/callback?next=/reset-password`,
      });
      if (resetError) {
        toast.error(
          /rate limit|too many/i.test(resetError.message)
            ? 'Too many reset emails requested. Please wait a few minutes.'
            : resetError.message || 'The reset email could not be sent. Please try again.',
        );
      } else {
        toast.success(`Password reset email sent to ${profile.email}`);
      }
    } catch {
      toast.error('Could not reach the authentication service. Please try again.');
    } finally {
      setSendingReset(false);
    }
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

  const usedBytes = usage?.usedBytes ?? tenant.usedBytes;
  const quotaBytes = usage?.quotaBytes ?? tenant.quotaBytes;
  const remainingBytes = usage?.remainingBytes ?? tenant.remainingBytes;
  const usagePercent = usage?.usagePercent ?? tenant.usagePercent;
  const isOwner = role === 'owner';

  return (
    <div>
      <div>
        <h1 className="text-2xl font-semibold tracking-[-0.025em] text-foreground">Settings</h1>
        <p className="mt-1 text-sm text-muted-foreground">Manage {tenant.name}, its storage and your profile.</p>
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-1.5 border-b border-border pb-px" role="tablist" aria-label="Settings sections">
        {TABS.map(({ value, label, Icon }) => {
          const active = tab === value;
          return (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(value)}
              className={cn(
                'inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg px-3 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50',
                active ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-accent hover:text-foreground',
              )}
            >
              <Icon className="size-4" aria-hidden="true" />
              {label}
            </button>
          );
        })}
      </div>

      <div className="mt-6">
        {loading && !profile ? (
          <div className="space-y-4">
            <Skeleton className="h-52 rounded-xl" />
            <Skeleton className="h-36 rounded-xl" />
          </div>
        ) : error ? (
          <ErrorCard message={error} onRetry={() => setReloadKey((value) => value + 1)} />
        ) : tab === 'workspace' ? (
          <div className="grid gap-4 xl:grid-cols-3">
            <section className="self-start rounded-xl border border-border bg-card p-5 shadow-xs xl:col-span-2">
              <h2 className="text-sm font-semibold text-foreground">Workspace details</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {isOwner ? 'Rename the workspace or change its organization type.' : 'Only workspace owners can change these settings.'}
              </p>

              {!isOwner ? (
                <div className="mt-4 flex items-start gap-3 rounded-xl border border-border bg-muted/30 p-3.5 text-sm">
                  <Lock className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <p className="leading-relaxed text-muted-foreground">
                    You&apos;re a <span className="font-medium text-foreground">member</span> of this workspace. Workspace name and
                    type are managed by owners.
                  </p>
                </div>
              ) : null}

              <form onSubmit={onSaveWorkspace} noValidate className="mt-5 space-y-5">
                {workspaceError ? <FormAlert>{workspaceError}</FormAlert> : null}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="workspace-settings-name">Workspace name</Label>
                    <Input
                      id="workspace-settings-name"
                      disabled={!isOwner}
                      aria-invalid={workspaceForm.formState.errors.name ? true : undefined}
                      {...workspaceForm.register('name')}
                    />
                    <FieldError message={workspaceForm.formState.errors.name?.message} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="workspace-settings-type">Organization type</Label>
                    <Select id="workspace-settings-type" disabled={!isOwner} {...workspaceForm.register('type')}>
                      {APP_CONFIG.tenantTypes.map((type) => (
                        <option key={type} value={type}>
                          {TENANT_TYPE_LABEL[type]}
                        </option>
                      ))}
                    </Select>
                    <FieldError message={workspaceForm.formState.errors.type?.message} />
                  </div>
                </div>
                {isOwner ? (
                  <div className="flex items-center gap-3">
                    <Button type="submit" loading={workspaceForm.formState.isSubmitting} data-testid="save-workspace">
                      {workspaceForm.formState.isSubmitting ? 'Saving…' : 'Save changes'}
                    </Button>
                    {workspaceForm.formState.isDirty ? (
                      <Button type="button" variant="ghost" onClick={() => tenant && workspaceForm.reset({ name: tenant.name, type: tenant.type })}>
                        Discard
                      </Button>
                    ) : null}
                  </div>
                ) : null}
              </form>
            </section>

            <div className="space-y-4">
              <section className="rounded-xl border border-border bg-card p-5 shadow-xs">
                <h2 className="text-sm font-semibold text-foreground">Workspace information</h2>
                <dl className="mt-4 space-y-3.5 text-sm">
                  <div>
                    <dt className="text-xs text-muted-foreground">Workspace ID</dt>
                    <dd className="mt-1 flex items-center gap-1.5">
                      <code className="min-w-0 flex-1 truncate rounded-md bg-muted px-2 py-1 font-mono text-[11px] text-foreground" title={tenantId}>
                        {tenantId}
                      </code>
                      <Button variant="ghost" size="iconSm" onClick={() => void copyWorkspaceId()} aria-label="Copy workspace ID">
                        {copiedId ? <Check className="text-emerald-600 dark:text-emerald-400" aria-hidden="true" /> : <Copy aria-hidden="true" />}
                      </Button>
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-muted-foreground">Your role</dt>
                    <dd>
                      <Badge variant={isOwner ? 'default' : 'neutral'} className="gap-1">
                        {isOwner ? <Crown aria-hidden="true" /> : null}
                        {isOwner ? 'Owner' : 'Member'}
                      </Badge>
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-muted-foreground">Members</dt>
                    <dd className="font-medium tabular-nums text-foreground">{tenant.memberCount}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-muted-foreground">Storage quota</dt>
                    <dd className="font-medium tabular-nums text-foreground">{formatBytes(quotaBytes)} (fixed)</dd>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-muted-foreground">Created</dt>
                    <dd className="font-medium text-foreground">{formatDateTime(tenant.createdAt)}</dd>
                  </div>
                </dl>
              </section>

              <section className="rounded-xl border border-border bg-card p-5 shadow-xs">
                <h2 className="text-sm font-semibold text-foreground">Storage at a glance</h2>
                <div className="mt-3 flex items-baseline justify-between gap-3">
                  <p className="text-2xl font-semibold tabular-nums tracking-[-0.02em] text-foreground">{formatBytes(usedBytes)}</p>
                  <span className="text-xs text-muted-foreground">of {formatBytes(quotaBytes)}</span>
                </div>
                <Progress
                  value={usagePercent}
                  className="mt-3 h-1.5"
                  indicatorClassName={usagePercent >= 90 ? 'bg-destructive' : usagePercent >= 70 ? 'bg-amber-500' : 'bg-primary'}
                  label="Storage usage"
                />
                <p className="mt-2 text-xs text-muted-foreground">
                  {formatBytes(remainingBytes)} available · {formatPercent(usagePercent, 1)} used
                </p>
                <Button variant="outline" size="sm" className="mt-4" onClick={() => setTab('storage')}>
                  View storage details
                </Button>
              </section>
            </div>
          </div>
        ) : tab === 'storage' ? (
          <div className="grid gap-4 xl:grid-cols-3">
            <section className="self-start rounded-xl border border-border bg-card p-5 shadow-xs xl:col-span-2">
              <h2 className="text-sm font-semibold text-foreground">Storage usage</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">Authoritative numbers computed from stored objects and versions</p>

              <div className="mt-5 flex flex-wrap items-end justify-between gap-3">
                <div>
                  <p className="text-3xl font-semibold tabular-nums tracking-[-0.03em] text-foreground">{formatBytes(usedBytes)}</p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    used of {formatBytes(quotaBytes)} · <span className="font-medium text-foreground">{formatBytes(remainingBytes)}</span> available
                  </p>
                </div>
                <Badge variant={usagePercent >= 90 ? 'danger' : usagePercent >= 70 ? 'warning' : 'default'}>{formatPercent(usagePercent, 1)} used</Badge>
              </div>
              <Progress
                value={usagePercent}
                className="mt-4 h-2.5"
                indicatorClassName={usagePercent >= 90 ? 'bg-destructive' : usagePercent >= 70 ? 'bg-amber-500' : 'bg-primary'}
                label="Storage usage"
              />

              <dl className="mt-6 grid grid-cols-2 gap-4 border-t border-border/70 pt-5 sm:grid-cols-4">
                <div>
                  <dt className="text-xs text-muted-foreground">Files</dt>
                  <dd className="mt-1 text-lg font-semibold tabular-nums text-foreground">{usage?.fileCount ?? tenant.fileCount}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Retained versions</dt>
                  <dd className="mt-1 text-lg font-semibold tabular-nums text-foreground">{usage?.versionCount ?? tenant.versionCount}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Stored objects</dt>
                  <dd className="mt-1 text-lg font-semibold tabular-nums text-foreground">{usage?.objectCount ?? '—'}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Members</dt>
                  <dd className="mt-1 text-lg font-semibold tabular-nums text-foreground">{tenant.memberCount}</dd>
                </div>
              </dl>

              <p className="mt-5 flex items-start gap-2 rounded-lg border border-border bg-muted/30 px-3.5 py-3 text-xs leading-relaxed text-muted-foreground">
                <Database className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                Object count can be lower than version count: identical content is stored once (deduplicated by SHA-256) and
                shared by every file or version that references it. Only stored objects are charged against the quota.
              </p>
            </section>

            <section className="rounded-xl border border-border bg-card p-5 shadow-xs">
              <h2 className="text-sm font-semibold text-foreground">How storage is counted</h2>
              <ul className="mt-4 space-y-4">
                {STORAGE_RULES.map(({ Icon, title, text }) => (
                  <li key={title} className="flex gap-3">
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                      <Icon className="size-4" aria-hidden="true" />
                    </span>
                    <div>
                      <p className="text-sm font-medium text-foreground">{title}</p>
                      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{text}</p>
                    </div>
                  </li>
                ))}
              </ul>
              <p className="mt-4 border-t border-border/70 pt-4 text-xs leading-relaxed text-muted-foreground">
                Quota: {formatBytes(quotaBytes)}. Available: {formatBytes(remainingBytes)}. These values come straight from
                PostgreSQL, not from the browser.
              </p>
            </section>
          </div>
        ) : (
          <div className="grid gap-4 xl:grid-cols-3">
            <section className="rounded-xl border border-border bg-card p-5 shadow-xs xl:col-span-2">
              <h2 className="text-sm font-semibold text-foreground">Your profile</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">This name appears next to your uploads, shares and activity.</p>

              <form onSubmit={onSaveProfile} noValidate className="mt-5 space-y-5">
                {profileError ? <FormAlert>{profileError}</FormAlert> : null}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="profile-name">Full name</Label>
                    <Input
                      id="profile-name"
                      autoComplete="name"
                      aria-invalid={profileForm.formState.errors.fullName ? true : undefined}
                      {...profileForm.register('fullName')}
                    />
                    <FieldError message={profileForm.formState.errors.fullName?.message} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="profile-email">Email address</Label>
                    <Input id="profile-email" type="email" value={profile?.email ?? ''} disabled readOnly />
                    <p className="text-xs text-muted-foreground">Email is managed by Supabase Auth and can&apos;t be changed here.</p>
                  </div>
                </div>
                <Button type="submit" loading={profileForm.formState.isSubmitting} data-testid="save-profile">
                  {profileForm.formState.isSubmitting ? 'Saving…' : 'Save profile'}
                </Button>
              </form>
            </section>

            <div className="space-y-4">
              <section className="rounded-xl border border-border bg-card p-5 shadow-xs">
                <div className="flex items-center gap-2">
                  <KeyRound className="size-4 text-muted-foreground" aria-hidden="true" />
                  <h2 className="text-sm font-semibold text-foreground">Password &amp; security</h2>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                  We&apos;ll email a secure link to {profile?.email ?? 'your email address'} so you can choose a new password.
                </p>
                <Button variant="outline" size="sm" className="mt-4" loading={sendingReset} onClick={() => void sendPasswordReset()} data-testid="send-reset">
                  {!sendingReset ? <Mail aria-hidden="true" /> : null}
                  {sendingReset ? 'Sending…' : 'Send password reset email'}
                </Button>
              </section>

              <section className="rounded-xl border border-border bg-card p-5 shadow-xs">
                <div className="flex items-center gap-2">
                  <LogOut className="size-4 text-muted-foreground" aria-hidden="true" />
                  <h2 className="text-sm font-semibold text-foreground">Session</h2>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                  Signed in as <span className="font-medium text-foreground">{profile?.email ?? '—'}</span>. Signing out clears
                  this browser&apos;s session cookies.
                </p>
                <Button variant="destructiveOutline" size="sm" className="mt-4" loading={signingOut} onClick={() => void signOut()} data-testid="settings-sign-out">
                  Sign out
                </Button>
              </section>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default function SettingsPage() {
  return (
    <Suspense fallback={null}>
      <SettingsContent />
    </Suspense>
  );
}
