'use client';

import {
  Download,
  FolderPlus,
  History,
  KeyRound,
  Link2,
  Settings,
  Trash2,
  Unlink,
  Upload,
  UserMinus,
  UserPlus,
  type LucideIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { formatTime, timeAgo } from '@/lib/format';
import type { ActivityAction, ActivityItem } from '@/lib/client/types';
import { cn } from '@/lib/utils';

const ACTION_STYLES: Record<ActivityAction, { Icon: LucideIcon; tile: string }> = {
  upload: { Icon: Upload, tile: 'bg-primary/10 text-primary' },
  download: { Icon: Download, tile: 'bg-sky-500/10 text-sky-600 dark:text-sky-400' },
  share: { Icon: Link2, tile: 'bg-violet-500/10 text-violet-600 dark:text-violet-400' },
  share_revoked: { Icon: Unlink, tile: 'bg-muted text-muted-foreground' },
  restore: { Icon: History, tile: 'bg-amber-500/10 text-amber-600 dark:text-amber-400' },
  delete: { Icon: Trash2, tile: 'bg-destructive/10 text-destructive' },
  invite_created: { Icon: KeyRound, tile: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400' },
  invite_revoked: { Icon: KeyRound, tile: 'bg-muted text-muted-foreground' },
  member_joined: { Icon: UserPlus, tile: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400' },
  member_removed: { Icon: UserMinus, tile: 'bg-muted text-muted-foreground' },
  workspace_created: { Icon: FolderPlus, tile: 'bg-primary/10 text-primary' },
  workspace_updated: { Icon: Settings, tile: 'bg-muted text-muted-foreground' },
};

export function ActivityIcon({ action, size = 'md' }: { action: ActivityAction; size?: 'sm' | 'md' }) {
  const style = ACTION_STYLES[action] ?? ACTION_STYLES.workspace_updated;
  const Icon = style.Icon;
  return (
    <span
      aria-hidden="true"
      className={cn(
        'flex shrink-0 items-center justify-center rounded-lg',
        size === 'sm' ? 'size-7 [&_svg]:size-3.5' : 'size-8 [&_svg]:size-4',
        style.tile,
      )}
    >
      <Icon strokeWidth={2} />
    </span>
  );
}

function actorName(item: ActivityItem): string {
  return item.actor?.fullName?.trim() || item.actor?.email || 'A workspace member';
}

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function str(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null;
}

/** Plain-language sentence describing an activity event. */
export function describeActivity(item: ActivityItem): ReactNode {
  const actor = actorName(item);
  const file = item.fileName ?? str(item.metadata.fileName) ?? 'a file';
  const meta = item.metadata ?? {};
  const strong = (text: string) => <span className="font-medium text-foreground">{text}</span>;

  switch (item.action) {
    case 'upload': {
      const version = num(meta.versionNumber) ?? 1;
      const evicted = num(meta.evictedVersionNumber);
      return (
        <>
          {strong(actor)} uploaded {version > 1 ? <>a new version of {strong(file)} as v{version}</> : strong(file)}
          {evicted ? <span className="text-muted-foreground"> · v{evicted} removed to keep 3 versions</span> : null}
        </>
      );
    }
    case 'download': {
      if (meta.via === 'share_link') {
        return (
          <>
            A visitor downloaded {strong(file)} <span className="text-muted-foreground">via a share link</span>
          </>
        );
      }
      return (
        <>
          {strong(actor)} downloaded {strong(file)}
        </>
      );
    }
    case 'share':
      return (
        <>
          {strong(actor)} created a 10-minute share link for {strong(file)}
        </>
      );
    case 'share_revoked':
      return (
        <>
          {strong(actor)} revoked a share link for {strong(file)}
        </>
      );
    case 'restore': {
      const from = num(meta.restoredFromVersion);
      const to = num(meta.versionNumber);
      return (
        <>
          {strong(actor)} restored v{from ?? '?'} of {strong(file)} as v{to ?? '?'}
        </>
      );
    }
    case 'delete': {
      const versions = num(meta.versionsRemoved);
      return (
        <>
          {strong(actor)} deleted {strong(file)}
          {versions && versions > 1 ? <span className="text-muted-foreground"> and {versions} versions</span> : null}
        </>
      );
    }
    case 'invite_created': {
      const uses = num(meta.maxUses);
      return (
        <>
          {strong(actor)} generated an invite code
          {uses ? <span className="text-muted-foreground"> · {uses === 1 ? 'single use' : `${uses} uses`}</span> : null}
        </>
      );
    }
    case 'invite_revoked':
      return <>{strong(actor)} revoked an invite code</>;
    case 'member_joined':
      return <>{strong(actor)} joined the workspace</>;
    case 'member_removed':
      return meta.left ? (
        <>{strong(actor)} left the workspace</>
      ) : (
        <>
          {strong(actor)} removed {strong(str(meta.removedName) || 'a member')} from the workspace
        </>
      );
    case 'workspace_created':
      return <>{strong(actor)} created this workspace</>;
    case 'workspace_updated':
      return <>{strong(actor)} updated workspace settings</>;
    default:
      return (
        <>
          {strong(actor)} performed an action
        </>
      );
  }
}

export function ActivityRow({
  item,
  timestamp = 'time',
  className,
}: {
  item: ActivityItem;
  timestamp?: 'time' | 'relative';
  className?: string;
}) {
  return (
    <li className={cn('flex items-start gap-3 py-3', className)}>
      <ActivityIcon action={item.action} />
      <div className="min-w-0 flex-1">
        <p className="text-sm leading-snug text-muted-foreground">{describeActivity(item)}</p>
        <p className="mt-1 text-xs text-muted-foreground/80" title={new Date(item.createdAt).toLocaleString()}>
          {timestamp === 'relative' ? timeAgo(item.createdAt) : formatTime(item.createdAt)}
          {timestamp === 'relative' && item.actor?.email ? ` · ${item.actor.email}` : ''}
        </p>
      </div>
    </li>
  );
}
