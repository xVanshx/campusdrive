import type { TenantType } from '@/config/app-config';

export type WorkspaceRole = 'owner' | 'member';

export type TenantSummary = {
  id: string;
  name: string;
  type: TenantType;
  role: WorkspaceRole;
  quotaBytes: number;
  usedBytes: number;
  remainingBytes: number;
  usagePercent: number;
  fileCount: number;
  versionCount: number;
  memberCount: number;
  createdAt: string;
  updatedAt: string;
};

export type UsageSummary = {
  usedBytes: number;
  quotaBytes: number;
  remainingBytes: number;
  usagePercent: number;
  objectCount: number;
  fileCount: number;
  versionCount: number;
};

export type FileType = 'pdf' | 'png' | 'jpg' | 'docx';

export type FileSummary = {
  id: string;
  tenantId: string;
  name: string;
  mimeType: string;
  type: FileType;
  sizeBytes: number;
  sha256: string;
  currentVersionNumber: number;
  versionCount: number;
  createdAt: string;
  updatedAt: string;
  uploadedBy: { id: string; fullName: string; email: string };
  currentUploaderName: string;
};

export type FileVersion = {
  id: string;
  versionNumber: number;
  sizeBytes: number;
  mimeType: string;
  sha256: string;
  createdAt: string;
  restoredFromVersion: number | null;
  isCurrent: boolean;
  uploadedBy: { id: string; fullName: string; email: string };
};

export type FilePermissions = {
  canDownload: boolean;
  canPreview: boolean;
  canShare: boolean;
  canRestore: boolean;
  canDelete: boolean;
};

export type FileDetail = {
  file: FileSummary;
  versions: FileVersion[];
  role: WorkspaceRole;
  permissions: FilePermissions;
};

export type ActivityAction =
  | 'upload'
  | 'download'
  | 'share'
  | 'restore'
  | 'delete'
  | 'share_revoked'
  | 'invite_created'
  | 'invite_revoked'
  | 'member_joined'
  | 'member_removed'
  | 'workspace_created'
  | 'workspace_updated';

export type ActivityItem = {
  id: string;
  action: ActivityAction;
  fileName: string | null;
  fileId: string | null;
  actor: { fullName: string; email: string } | null;
  metadata: Record<string, unknown>;
  createdAt: string;
};

export type ShareLinkStatus = 'active' | 'expired' | 'revoked';

export type ShareLinkItem = {
  id: string;
  fileId: string;
  fileName: string;
  fileType: FileType;
  status: ShareLinkStatus;
  createdAt: string;
  expiresAt: string;
  revokedAt: string | null;
  lastAccessedAt: string | null;
  accessCount: number;
  createdBy: { id: string; fullName: string };
  canRevoke: boolean;
};

export type InviteStatus = 'active' | 'expired' | 'exhausted' | 'revoked';

export type InviteSummary = {
  id: string;
  role: 'member';
  status: InviteStatus;
  createdAt: string;
  expiresAt: string;
  maxUses: number;
  usedCount: number;
  revokedAt: string | null;
  createdByName: string;
};

export type TenantMember = {
  userId: string;
  fullName: string;
  email: string;
  role: WorkspaceRole;
  joinedAt: string;
};

export type AnalyticsPoint = {
  date: string;
  usedBytes: number;
  fileCount: number;
  versionCount: number;
  uploads: number;
  downloads: number;
  restores: number;
  deletes: number;
  shares: number;
};

export type AnalyticsDistribution = {
  type: FileType;
  fileCount: number;
  currentBytes: number;
  storedBytes: number;
  objectCount: number;
};

export type AnalyticsResponse = {
  range: '7d' | '30d' | 'all';
  rangeStart: string;
  rangeEnd: string;
  generatedAt: string;
  summary: {
    usedBytes: number;
    quotaBytes: number;
    remainingBytes: number;
    usagePercent: number;
    fileCount: number;
    versionCount: number;
    objectCount: number;
    activeShareLinks: number;
    activity: { uploads: number; downloads: number; restores: number; deletes: number; shares: number };
  };
  series: AnalyticsPoint[];
  distribution: AnalyticsDistribution[];
};
