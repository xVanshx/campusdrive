'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { Ban, Check, Copy, Crown, KeyRound, Lock, Plus, UserMinus, UserPlus, Users } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { FormAlert } from '@/components/auth/form-alert';
import { useWorkspace } from '@/components/app/workspace-context';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { FieldError, Input, Label } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { ErrorCard, Skeleton } from '@/components/ui/skeleton';
import { apiFetch, clientErrorMessage } from '@/lib/client/api';
import type { InviteStatus, InviteSummary, TenantMember } from '@/lib/client/types';
import { formatBytes, formatDateTime } from '@/lib/format';
import { cn } from '@/lib/utils';

// ---------------------------------------------------------------------------
// Invite dialog (owners only)
// ---------------------------------------------------------------------------
const inviteFormSchema = z.object({
  expiresInHours: z.enum(['1', '24', '168']),
  maxUses: z.enum(['1', '3', '5', '10']),
});
type InviteFormValues = z.infer<typeof inviteFormSchema>;

function InviteDialog({
  open,
  onOpenChange,
  tenantId,
  tenantName,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tenantId: string;
  tenantName: string;
  onCreated: () => void | Promise<void>;
}) {
  const [generated, setGenerated] = useState<{ code: string; invite: InviteSummary } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<InviteFormValues>({
    resolver: zodResolver(inviteFormSchema),
    defaultValues: { expiresInHours: '24', maxUses: '1' },
  });

  useEffect(() => {
    if (open) {
      setGenerated(null);
      setFormError(null);
      setCopied(false);
      reset({ expiresInHours: '24', maxUses: '1' });
    }
  }, [open, reset]);

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      const data = await apiFetch<{ invite: InviteSummary; code: string }>(`/api/tenants/${tenantId}/invites`, {
        method: 'POST',
        body: { expiresInHours: Number(values.expiresInHours), maxUses: Number(values.maxUses) },
      });
      setGenerated({ code: data.code, invite: data.invite });
      setCopied(false);
      toast.success('Invite code generated');
      await onCreated();
    } catch (caught) {
      setFormError(clientErrorMessage(caught, 'The invite code could not be generated. Please try again.'));
    }
  });

  const copyCode = async () => {
    if (!generated) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(generated.code);
        setCopied(true);
        toast.success('Invite code copied');
        setTimeout(() => setCopied(false), 2000);
        return;
      }
    } catch {
      // fall through
    }
    toast.error('Could not copy automatically. Select the code and copy it manually.');
  };

  return (
    <Dialog open={open} onOpenChange={(next) => (!isSubmitting ? onOpenChange(next) : undefined)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{generated ? 'Invite code ready' : `Invite people to ${tenantName}`}</DialogTitle>
          <DialogDescription>
            {generated
              ? 'Share this code with the people you want to add. They’ll enter it on the onboarding screen after creating an account.'
              : 'Generate a single-use or multi-use code with an expiry. New members join with the Member role.'}
          </DialogDescription>
        </DialogHeader>

        <DialogBody className="space-y-4">
          {generated ? (
            <>
              <div className="rounded-xl border border-dashed border-primary/40 bg-primary/[0.04] p-5 text-center">
                <p className="text-xs font-medium uppercase tracking-[0.08em] text-muted-foreground">Invite code</p>
                <p className="mt-2 select-all break-all font-mono text-[22px] font-semibold tracking-[0.08em] text-foreground sm:text-2xl" data-testid="generated-invite-code">
                  {generated.code}
                </p>
                <Button variant="outline" size="sm" className="mt-4" onClick={() => void copyCode()} data-testid="copy-invite-code">
                  {copied ? <Check className="text-emerald-600 dark:text-emerald-400" aria-hidden="true" /> : <Copy aria-hidden="true" />}
                  {copied ? 'Copied' : 'Copy code'}
                </Button>
              </div>
              <dl className="grid grid-cols-1 gap-2 rounded-xl border border-border bg-muted/25 p-4 text-sm sm:grid-cols-3">
                <div>
                  <dt className="text-xs text-muted-foreground">Role</dt>
                  <dd className="mt-0.5 font-medium text-foreground">Member</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Expires</dt>
                  <dd className="mt-0.5 font-medium text-foreground">{formatDateTime(generated.invite.expiresAt)}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Usage limit</dt>
                  <dd className="mt-0.5 font-medium text-foreground">
                    {generated.invite.maxUses} use{generated.invite.maxUses === 1 ? '' : 's'}
                  </dd>
                </div>
              </dl>
              <p className="text-xs leading-relaxed text-muted-foreground">
                <span className="font-medium text-foreground">Shown once.</span> CampusDrive stores only a SHA-256 hash of this
                code, so copy it now — you can revoke it any time from the invite list, but it can&apos;t be displayed again.
              </p>
            </>
          ) : (
            <form id="invite-form" onSubmit={onSubmit} noValidate className="space-y-5">
              {formError ? <FormAlert>{formError}</FormAlert> : null}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="invite-expiry">Expires after</Label>
                  <Select id="invite-expiry" {...register('expiresInHours')}>
                    <option value="1">1 hour</option>
                    <option value="24">24 hours</option>
                    <option value="168">7 days</option>
                  </Select>
                  <FieldError message={errors.expiresInHours?.message} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="invite-uses">Maximum uses</Label>
                  <Select id="invite-uses" {...register('maxUses')}>
                    <option value="1">1 use — one person</option>
                    <option value="3">3 uses</option>
                    <option value="5">5 uses</option>
                    <option value="10">10 uses</option>
                  </Select>
                  <FieldError message={errors.maxUses?.message} />
                </div>
              </div>
              <p className="rounded-xl border border-border bg-muted/25 p-4 text-xs leading-relaxed text-muted-foreground">
                Invited people join as <span className="font-medium text-foreground">members</span>: they can upload, download,
                preview, restore versions, create share links and view activity. Only owners can delete files, manage invites or
                change workspace settings.
              </p>
            </form>
          )}
        </DialogBody>

        <DialogFooter>
          {generated ? (
            <>
              <Button
                variant="outline"
                onClick={() => {
                  setGenerated(null);
                  setFormError(null);
                  reset({ expiresInHours: '24', maxUses: '1' });
                }}
              >
                Create another
              </Button>
              <Button onClick={() => onOpenChange(false)} data-testid="invite-done">
                Done
              </Button>
            </>
          ) : (
            <>
              <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isSubmitting}>
                Cancel
              </Button>
              <Button type="submit" form="invite-form" loading={isSubmitting} data-testid="generate-invite">
                {isSubmitting ? 'Generating…' : 'Generate invite code'}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Members page
// ---------------------------------------------------------------------------
function inviteStatusBadge(status: InviteStatus) {
  switch (status) {
    case 'active':
      return <Badge variant="success">Active</Badge>;
    case 'expired':
      return <Badge variant="neutral">Expired</Badge>;
    case 'exhausted':
      return <Badge variant="warning">Used up</Badge>;
    default:
      return <Badge variant="danger">Revoked</Badge>;
  }
}

type MemberAction = { type: 'remove' | 'leave'; member: TenantMember } | null;
type InviteAction = { type: 'revoke'; invite: InviteSummary } | null;

function MembersContent() {
  const { tenant, role, user, refresh } = useWorkspace();
  const tenantId = tenant?.id ?? '';
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const [members, setMembers] = useState<TenantMember[] | null>(null);
  const [invites, setInvites] = useState<InviteSummary[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [memberAction, setMemberAction] = useState<MemberAction>(null);
  const [inviteAction, setInviteAction] = useState<InviteAction>(null);

  const invitedParam = searchParams.get('invite') === '1';
  useEffect(() => {
    if (!invitedParam || role !== 'owner' || !tenantId) return;
    setInviteOpen(true);
    const params = new URLSearchParams(searchParams.toString());
    params.delete('invite');
    params.set('w', tenantId);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  }, [invitedParam, role, tenantId, router, pathname, searchParams]);

  useEffect(() => {
    if (!tenantId) return;
    let active = true;
    setLoading(true);
    setError(null);
    const requests: [Promise<{ members: TenantMember[]; role: 'owner' | 'member' }>, Promise<{ invites: InviteSummary[] }> | null] = [
      apiFetch<{ members: TenantMember[]; role: 'owner' | 'member' }>(`/api/tenants/${tenantId}/members`),
      role === 'owner' ? apiFetch<{ invites: InviteSummary[] }>(`/api/tenants/${tenantId}/invites`) : null,
    ];
    Promise.all([requests[0], requests[1] ?? Promise.resolve(null)])
      .then(([memberData, inviteData]) => {
        if (!active) return;
        setMembers(memberData.members);
        setInvites(inviteData ? inviteData.invites : null);
      })
      .catch((caught) => {
        if (active) setError(clientErrorMessage(caught, 'We could not load the members of this workspace.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [tenantId, role, reloadKey]);

  useEffect(() => {
    setMembers(null);
    setInvites(null);
    setMemberAction(null);
    setInviteAction(null);
    setInviteOpen(false);
  }, [tenantId]);

  const reloadInvites = useCallback(async () => {
    if (role !== 'owner') return;
    try {
      const data = await apiFetch<{ invites: InviteSummary[] }>(`/api/tenants/${tenantId}/invites`);
      setInvites(data.invites);
    } catch {
      // The full-page error/retry covers reloads; keep existing list on silent failure.
    }
  }, [role, tenantId]);

  const confirmMemberAction = async () => {
    if (!memberAction) return;
    const { type, member } = memberAction;
    try {
      await apiFetch(`/api/tenants/${tenantId}/members/${member.userId}`, { method: 'DELETE' });
      if (type === 'leave') {
        toast.success(`You left ${tenant?.name ?? 'the workspace'}`);
        await refresh();
        router.push('/app');
      } else {
        toast.success(`Removed ${member.fullName || member.email} from the workspace`);
        await refresh();
        setReloadKey((value) => value + 1);
      }
    } catch (caught) {
      throw new Error(clientErrorMessage(caught, 'The action could not be completed. Please try again.'));
    }
  };

  const confirmInviteRevoke = async () => {
    if (!inviteAction) return;
    try {
      await apiFetch(`/api/tenants/${tenantId}/invites/${inviteAction.invite.id}`, { method: 'DELETE' });
      toast.success('Invite code revoked');
      await reloadInvites();
    } catch (caught) {
      throw new Error(clientErrorMessage(caught, 'The invite code could not be revoked. Please try again.'));
    }
  };

  if (!tenant) return null;

  return (
    <div>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.025em] text-foreground">Members</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            People with access to {tenant.name}.{' '}
            {role === 'owner' ? 'As an owner you can invite people and remove members.' : 'You are a member of this workspace.'}
          </p>
        </div>
        {role === 'owner' ? (
          <Button onClick={() => setInviteOpen(true)} data-testid="open-invite">
            <UserPlus aria-hidden="true" />
            Invite member
          </Button>
        ) : null}
      </div>

      <div className="mt-6 grid gap-4 xl:grid-cols-5">
        <section className="self-start overflow-hidden rounded-xl border border-border bg-card shadow-xs xl:col-span-3">
          <div className="flex items-center justify-between border-b border-border px-5 py-4">
            <div>
              <h2 className="text-sm font-semibold text-foreground">Workspace members</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {members ? `${members.length} member${members.length === 1 ? '' : 's'}` : 'Loading…'}
              </p>
            </div>
            <span className="flex size-8 items-center justify-center rounded-lg bg-muted text-muted-foreground">
              <Users className="size-4" aria-hidden="true" />
            </span>
          </div>

          {loading && !members ? (
            <ul className="divide-y divide-border/70" aria-label="Loading members">
              {[0, 1, 2].map((row) => (
                <li key={row} className="flex items-center gap-3 px-5 py-3.5">
                  <Skeleton className="size-8 rounded-full" />
                  <div className="flex-1 space-y-2">
                    <Skeleton className="h-3.5 w-36" />
                    <Skeleton className="h-3 w-48" />
                  </div>
                  <Skeleton className="h-5 w-16 rounded-md" />
                </li>
              ))}
            </ul>
          ) : error ? (
            <div className="p-5">
              <ErrorCard message={error} onRetry={() => setReloadKey((value) => value + 1)} />
            </div>
          ) : members ? (
            <ul className="divide-y divide-border/70" data-testid="member-list">
              {members.map((member) => {
                const isSelf = member.userId === user.id;
                return (
                  <li key={member.userId} className="flex flex-wrap items-center gap-3 px-5 py-3.5" data-testid="member-row">
                    <Avatar name={member.fullName || member.email || '?'} size="md" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-foreground">
                        {member.fullName || member.email || 'Workspace member'}
                        {isSelf ? <span className="ml-1.5 text-xs font-normal text-muted-foreground">(you)</span> : null}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {member.email}
                        <span className="hidden sm:inline"> · joined {formatDateTime(member.joinedAt)}</span>
                      </p>
                    </div>
                    <Badge variant={member.role === 'owner' ? 'default' : 'neutral'} className="gap-1">
                      {member.role === 'owner' ? <Crown aria-hidden="true" /> : null}
                      {member.role === 'owner' ? 'Owner' : 'Member'}
                    </Badge>
                    {role === 'owner' && member.role === 'member' ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setMemberAction({ type: 'remove', member })}
                        aria-label={`Remove ${member.fullName || member.email}`}
                        data-testid="remove-member"
                      >
                        <UserMinus aria-hidden="true" />
                        Remove
                      </Button>
                    ) : null}
                    {isSelf && member.role === 'member' ? (
                      <Button variant="destructiveOutline" size="sm" onClick={() => setMemberAction({ type: 'leave', member })} data-testid="leave-workspace">
                        Leave
                      </Button>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          ) : null}
        </section>

        <div className="space-y-4 xl:col-span-2">
          {role === 'owner' ? (
            <section className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
              <div className="flex items-start justify-between gap-3 border-b border-border px-5 py-4">
                <div>
                  <h2 className="text-sm font-semibold text-foreground">Invite codes</h2>
                  <p className="mt-0.5 text-xs text-muted-foreground">Codes are stored as hashes and shown once.</p>
                </div>
                <Button variant="outline" size="sm" onClick={() => setInviteOpen(true)}>
                  <Plus aria-hidden="true" />
                  Generate
                </Button>
              </div>

              {!invites && !loading ? (
                <p className="px-5 py-6 text-sm text-muted-foreground">Invite codes could not be loaded right now.</p>
              ) : !invites ? (
                <div className="space-y-3 p-5" aria-label="Loading invite codes">
                  {[0, 1].map((row) => (
                    <div key={row} className="flex items-center gap-3">
                      <Skeleton className="size-8 rounded-lg" />
                      <div className="flex-1 space-y-2">
                        <Skeleton className="h-3.5 w-28" />
                        <Skeleton className="h-3 w-44" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : invites.length === 0 ? (
                <div className="px-5">
                  <EmptyState
                    icon={<KeyRound aria-hidden="true" />}
                    title="No invite codes yet"
                    description="Generate a code with an expiry and a usage limit to bring teammates into this workspace."
                    action={
                      <Button size="sm" variant="outline" onClick={() => setInviteOpen(true)}>
                        <Plus aria-hidden="true" />
                        Generate code
                      </Button>
                    }
                    className="py-8"
                  />
                </div>
              ) : (
                <ul className="divide-y divide-border/70" data-testid="invite-list">
                  {invites.map((invite) => (
                    <li key={invite.id} className="flex flex-wrap items-start gap-3 px-5 py-3.5" data-testid="invite-row">
                      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                        <KeyRound className="size-4" aria-hidden="true" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="text-sm font-medium text-foreground">Invite code</p>
                          {inviteStatusBadge(invite.status)}
                        </div>
                        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                          {invite.usedCount} of {invite.maxUses} use{invite.maxUses === 1 ? '' : 's'} · expires {formatDateTime(invite.expiresAt)}
                          <span className="block">Created by {invite.createdByName} · {formatDateTime(invite.createdAt)}</span>
                        </p>
                      </div>
                      {invite.status === 'active' ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setInviteAction({ type: 'revoke', invite })}
                          aria-label="Revoke invite code"
                          data-testid="revoke-invite"
                        >
                          <Ban aria-hidden="true" />
                          Revoke
                        </Button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ) : (
            <section className="rounded-xl border border-border bg-card p-5 shadow-xs">
              <div className="flex items-start gap-3">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground">
                  <Lock className="size-4" aria-hidden="true" />
                </span>
                <div>
                  <h2 className="text-sm font-semibold text-foreground">Invite codes are managed by owners</h2>
                  <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                    As a member you can upload files, download and preview them, restore versions, create share links and follow
                    the workspace activity. Ask an owner if someone needs access.
                  </p>
                </div>
              </div>
            </section>
          )}

          <section className="rounded-xl border border-border bg-card p-5 shadow-xs">
            <h2 className="text-sm font-semibold text-foreground">Roles at a glance</h2>
            <dl className="mt-3 space-y-3 text-sm">
              <div>
                <dt className="inline-flex items-center gap-1.5 font-medium text-foreground">
                  <Crown className="size-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                  Owner
                </dt>
                <dd className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  Everything a member can do, plus: delete files, invite and remove members, revoke any share link and change
                  workspace settings.
                </dd>
              </div>
              <div>
                <dt className="font-medium text-foreground">Member</dt>
                <dd className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  Upload, download and preview files, view history, restore older versions, create share links and view
                  activity, analytics and the member list.
                </dd>
              </div>
            </dl>
            <p className="mt-3 border-t border-border/70 pt-3 text-xs text-muted-foreground">
              Workspace storage: {formatBytes(tenant.usedBytes)} of {formatBytes(tenant.quotaBytes)} used.
            </p>
          </section>
        </div>
      </div>

      <InviteDialog
        open={inviteOpen}
        onOpenChange={setInviteOpen}
        tenantId={tenantId}
        tenantName={tenant.name}
        onCreated={reloadInvites}
      />

      <ConfirmDialog
        open={memberAction !== null}
        onOpenChange={(open) => {
          if (!open) setMemberAction(null);
        }}
        destructive
        title={
          memberAction?.type === 'leave'
            ? 'Leave this workspace?'
            : `Remove ${memberAction?.member.fullName || memberAction?.member.email}?`
        }
        description={
          memberAction?.type === 'leave'
            ? 'You will immediately lose access to this workspace’s files, share links and activity. An owner would need to invite you again to bring you back.'
            : 'They will immediately lose access to this workspace’s files, share links and activity. Files they uploaded stay in the workspace.'
        }
        confirmLabel={memberAction?.type === 'leave' ? 'Leave workspace' : 'Remove member'}
        pendingLabel={memberAction?.type === 'leave' ? 'Leaving…' : 'Removing…'}
        onConfirm={confirmMemberAction}
      />

      <ConfirmDialog
        open={inviteAction !== null}
        onOpenChange={(open) => {
          if (!open) setInviteAction(null);
        }}
        destructive
        title="Revoke this invite code?"
        description="Anyone who hasn’t redeemed the code yet will no longer be able to join with it. People who already joined keep their access."
        confirmLabel="Revoke invite code"
        pendingLabel="Revoking…"
        onConfirm={confirmInviteRevoke}
      />
    </div>
  );
}

export default function MembersPage() {
  return (
    <Suspense fallback={null}>
      <MembersContent />
    </Suspense>
  );
}
