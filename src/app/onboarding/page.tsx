'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowRight, Boxes, Building2, KeyRound, Layers, LogOut, Plus, ShieldCheck, Users } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { FormAlert } from '@/components/auth/form-alert';
import { Logo } from '@/components/brand';
import { Button } from '@/components/ui/button';
import { FieldError, Input, Label } from '@/components/ui/input';
import { APP_CONFIG, TENANT_TYPE_LABEL } from '@/config/app-config';
import { ApiClientError, apiFetch, clientErrorMessage } from '@/lib/client/api';
import { normalizeInviteCode } from '@/lib/invite';
import type { TenantSummary } from '@/lib/client/types';
import { createClient } from '@/lib/supabase/client';
import { cn } from '@/lib/utils';

const TYPE_OPTIONS = [
  { value: 'club', description: 'Clubs & chapters', Icon: Users },
  { value: 'department', description: 'Academic departments', Icon: Building2 },
  { value: 'society', description: 'Societies & councils', Icon: Layers },
  { value: 'other', description: 'Any campus group', Icon: Boxes },
] as const;

const createSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Workspace name must be at least 2 characters.')
    .max(APP_CONFIG.tenant.maxNameLength, `Workspace name must be at most ${APP_CONFIG.tenant.maxNameLength} characters.`),
  type: z.enum(APP_CONFIG.tenantTypes),
});
type CreateValues = z.infer<typeof createSchema>;

const joinSchema = z.object({
  code: z
    .string()
    .refine((value) => normalizeInviteCode(value).length === APP_CONFIG.inviteCodeLength, 'Enter the complete 16-character invite code.'),
});
type JoinValues = z.infer<typeof joinSchema>;

function formatInviteInput(value: string): string {
  const canonical = normalizeInviteCode(value).slice(0, APP_CONFIG.inviteCodeLength);
  const groups = canonical.match(/.{1,4}/g);
  return groups ? groups.join('-') : '';
}

export default function OnboardingPage() {
  const router = useRouter();
  const [mode, setMode] = useState<'create' | 'join'>('create');
  const [formError, setFormError] = useState<string | null>(null);
  const [existing, setExisting] = useState<TenantSummary[]>([]);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    let active = true;
    apiFetch<{ tenants: TenantSummary[] }>('/api/tenants')
      .then((data) => {
        if (active) setExisting(data.tenants);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const createForm = useForm<CreateValues>({
    resolver: zodResolver(createSchema),
    defaultValues: { name: '', type: 'club' },
  });
  const joinForm = useForm<JoinValues>({ resolver: zodResolver(joinSchema), defaultValues: { code: '' } });

  const switchMode = (next: 'create' | 'join') => {
    setMode(next);
    setFormError(null);
  };

  const onCreate = createForm.handleSubmit(async (values) => {
    setFormError(null);
    try {
      const data = await apiFetch<{ tenant: TenantSummary }>('/api/tenants', { method: 'POST', body: values });
      toast.success(`${data.tenant.name} is ready`);
      router.replace(`/app?w=${data.tenant.id}`);
      router.refresh();
    } catch (caught) {
      setFormError(clientErrorMessage(caught, 'We could not create the workspace. Please try again.'));
    }
  });

  const onJoin = joinForm.handleSubmit(async (values) => {
    setFormError(null);
    try {
      const data = await apiFetch<{ tenant: TenantSummary }>('/api/tenants/join', {
        method: 'POST',
        body: { code: values.code },
      });
      toast.success(`You joined ${data.tenant.name}`);
      router.replace(`/app?w=${data.tenant.id}`);
      router.refresh();
    } catch (caught) {
      const message =
        caught instanceof ApiClientError && caught.code === 'invalid_invite'
          ? 'That invite code is not valid. Check the code and try again.'
          : clientErrorMessage(caught, 'We could not join the workspace. Please try again.');
      setFormError(message);
    }
  });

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

  return (
    <div className="relative flex min-h-dvh flex-col overflow-hidden bg-background">
      <div className="bg-dot-grid pointer-events-none absolute inset-x-0 top-0 h-72 text-primary opacity-40 [mask-image:linear-gradient(to_bottom,black,transparent)]" aria-hidden="true" />

      <header className="relative z-10 flex items-center justify-between px-5 py-5 sm:px-8">
        <Logo />
        <div className="flex items-center gap-2">
          {existing.length > 0 ? (
            <Link
              href={`/app?w=${existing[0].id}`}
              className="hidden items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 sm:inline-flex"
            >
              Back to {existing[0].name}
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </Link>
          ) : null}
          <Button variant="ghost" size="sm" loading={signingOut} onClick={signOut}>
            {!signingOut ? <LogOut aria-hidden="true" /> : null}
            Sign out
          </Button>
        </div>
      </header>

      <main className="relative z-10 mx-auto flex w-full max-w-[600px] flex-1 flex-col justify-center px-5 pb-16 pt-4 sm:px-6">
        <div className="text-center">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/15 bg-primary/10 px-3 py-1 text-xs font-medium text-primary">
            <Plus className="size-3.5" aria-hidden="true" />
            Workspace setup
          </span>
          <h1 className="mt-4 text-3xl font-semibold tracking-[-0.03em] text-foreground sm:text-[34px]">Set up your workspace</h1>
          <p className="mx-auto mt-3 max-w-md text-[15px] leading-relaxed text-muted-foreground">
            Create a private space for your club, department or society — or join an existing one with an invite code.
          </p>
        </div>

        {existing.length > 0 ? (
          <div className="mt-8 rounded-xl border border-border bg-card px-4 py-3 text-sm shadow-xs">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-muted-foreground">
                You&apos;re already part of{' '}
                <span className="font-medium text-foreground">
                  {existing.length} workspace{existing.length === 1 ? '' : 's'}
                </span>
                : {existing.map((item) => `${item.name} (${item.role})`).join(', ')}
              </p>
              <Link
                href={`/app?w=${existing[0].id}`}
                className="inline-flex shrink-0 items-center gap-1 text-sm font-medium text-primary underline-offset-4 hover:underline"
              >
                Open workspace <ArrowRight className="size-3.5" aria-hidden="true" />
              </Link>
            </div>
          </div>
        ) : null}

        <div className="mt-8 rounded-2xl border border-border bg-card p-5 shadow-[0_1px_2px_rgba(0,0,0,0.03),0_18px_40px_-24px_rgba(24,24,27,0.18)] sm:p-7">
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1" role="tablist" aria-label="Workspace setup method">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'create'}
              onClick={() => switchMode('create')}
              className={cn(
                'inline-flex h-9 cursor-pointer items-center justify-center gap-2 rounded-lg text-sm font-medium outline-none transition-all focus-visible:ring-2 focus-visible:ring-ring/50',
                mode === 'create' ? 'bg-card text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <Plus className="size-4" aria-hidden="true" />
              Create a workspace
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'join'}
              onClick={() => switchMode('join')}
              className={cn(
                'inline-flex h-9 cursor-pointer items-center justify-center gap-2 rounded-lg text-sm font-medium outline-none transition-all focus-visible:ring-2 focus-visible:ring-ring/50',
                mode === 'join' ? 'bg-card text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <KeyRound className="size-4" aria-hidden="true" />
              Join with a code
            </button>
          </div>

          <div className="mt-6">
            {formError ? (
              <FormAlert className="mb-5">{formError}</FormAlert>
            ) : null}

            {mode === 'create' ? (
              <form onSubmit={onCreate} noValidate className="space-y-5">
                <div className="space-y-1.5">
                  <Label htmlFor="workspace-name">Workspace name</Label>
                  <Input
                    id="workspace-name"
                    placeholder="e.g. Robotics Club"
                    autoComplete="organization"
                    aria-invalid={createForm.formState.errors.name ? true : undefined}
                    aria-describedby={createForm.formState.errors.name ? 'workspace-name-error' : 'workspace-name-hint'}
                    {...createForm.register('name')}
                  />
                  <FieldError id="workspace-name-error" message={createForm.formState.errors.name?.message} />
                  <p id="workspace-name-hint" className="text-xs text-muted-foreground">
                    Members will see this name. You can change it later in settings.
                  </p>
                </div>

                <fieldset className="space-y-2">
                  <legend className="text-sm font-medium text-foreground">Organization type</legend>
                  <Controller
                    control={createForm.control}
                    name="type"
                    render={({ field }) => (
                      <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Organization type">
                        {TYPE_OPTIONS.map(({ value, description, Icon }) => {
                          const selected = field.value === value;
                          return (
                            <button
                              key={value}
                              type="button"
                              role="radio"
                              aria-checked={selected}
                              onClick={() => field.onChange(value)}
                              className={cn(
                                'flex cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50',
                                selected
                                  ? 'border-primary/50 bg-primary/5 ring-1 ring-primary/25'
                                  : 'border-border bg-card hover:border-primary/25 hover:bg-accent/60',
                              )}
                            >
                              <span
                                className={cn(
                                  'flex size-8 shrink-0 items-center justify-center rounded-lg',
                                  selected ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground',
                                )}
                              >
                                <Icon className="size-4" aria-hidden="true" />
                              </span>
                              <span className="min-w-0">
                                <span className="block text-sm font-medium leading-tight text-foreground">{TENANT_TYPE_LABEL[value]}</span>
                                <span className="block truncate text-[11px] leading-tight text-muted-foreground">{description}</span>
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  />
                </fieldset>

                <Button type="submit" size="lg" className="w-full" loading={createForm.formState.isSubmitting} data-testid="create-workspace-submit">
                  {createForm.formState.isSubmitting ? 'Creating workspace…' : 'Create workspace'}
                  {!createForm.formState.isSubmitting ? <ArrowRight aria-hidden="true" /> : null}
                </Button>
                <p className="text-center text-xs text-muted-foreground">
                  You&apos;ll be the owner. Every workspace gets 15 MB of private storage, version history and expiring share links.
                </p>
              </form>
            ) : (
              <form onSubmit={onJoin} noValidate className="space-y-5">
                <div className="space-y-1.5">
                  <Label htmlFor="invite-code">Invite code</Label>
                  <Input
                    id="invite-code"
                    placeholder="XXXX-XXXX-XXXX-XXXX"
                    autoComplete="off"
                    autoCapitalize="characters"
                    spellCheck={false}
                    className="font-mono tracking-[0.08em] uppercase placeholder:tracking-[0.08em]"
                    aria-invalid={joinForm.formState.errors.code ? true : undefined}
                    aria-describedby={joinForm.formState.errors.code ? 'invite-code-error' : 'invite-code-hint'}
                    value={joinForm.watch('code')}
                    onChange={(event) => joinForm.setValue('code', formatInviteInput(event.target.value), { shouldValidate: true })}
                  />
                  <FieldError id="invite-code-error" message={joinForm.formState.errors.code?.message} />
                  <p id="invite-code-hint" className="text-xs leading-relaxed text-muted-foreground">
                    Ask a workspace owner for an invite code. It looks like XXXX-XXXX-XXXX-XXXX and can expire or have a usage
                    limit.
                  </p>
                </div>
                <Button type="submit" size="lg" className="w-full" loading={joinForm.formState.isSubmitting} data-testid="join-workspace-submit">
                  {joinForm.formState.isSubmitting ? 'Joining workspace…' : 'Join workspace'}
                  {!joinForm.formState.isSubmitting ? <ArrowRight aria-hidden="true" /> : null}
                </Button>
                <p className="text-center text-xs text-muted-foreground">
                  Joined members can upload, download, preview, restore versions and create share links.
                </p>
              </form>
            )}
          </div>
        </div>

        <p className="mt-6 flex items-center justify-center gap-1.5 text-center text-xs text-muted-foreground">
          <ShieldCheck className="size-3.5" aria-hidden="true" />
          Every workspace is isolated in PostgreSQL with row-level security.
        </p>
      </main>
    </div>
  );
}
