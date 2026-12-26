/**
 * CampusDrive — central application configuration.
 *
 * Every hackathon-specific parameter lives here so that nothing is hard-coded
 * deep inside the UI or API. These are *public* values (safe to bundle into the
 * client). Secrets are read from environment variables on the server only.
 */
export const APP_CONFIG = {
  appName: 'CampusDrive',
  tagline: 'One cloud. Every club. Private spaces.',
  problemStatement: 3,

  /**
   * Student roll number reported by GET /health. `ROLL_NO` in the environment
   * overrides this value (set it explicitly in Vercel as well).
   */
  rollNumber: '2500320101290',

  /** Every tenant gets exactly 15 MB of usable storage. */
  tenantQuotaBytes: 15 * 1024 * 1024,

  /** Share links expire exactly 10 minutes after they are created. */
  shareLinkTtlSeconds: 10 * 60,

  /** At most three versions of a file are retained; older ones are evicted. */
  maxRetainedVersions: 3,

  /** Allowed upload extensions (lower-case, without the dot). */
  allowedExtensions: ['pdf', 'png', 'jpg', 'docx'] as const,

  /**
   * Vercel Functions have a 4.5 MB request-body limit on the Hobby plan.
   * Files up to this threshold go through POST /api/files as multipart.
   * Larger files (up to the 15 MB quota) are uploaded directly from the browser
   * to Supabase Storage using a short-lived signed upload URL and then finalized
   * through POST /api/files as JSON.
   */
  directUploadThresholdBytes: Math.floor(3.5 * 1024 * 1024),

  /** Lifetime of signed Supabase Storage download URLs (seconds). */
  signedUrlTtlSeconds: 60,

  /** Default bucket name; override with SUPABASE_STORAGE_BUCKET on the server. */
  storageBucket: 'campusdrive',

  /** Share links, inviter codes and similar secrets. */
  shareTokenBytes: 32,

  /** Invite codes: 16 characters from a 32-symbol unambiguous alphabet (~80 bits). */
  inviteAlphabet: 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789',
  inviteCodeLength: 16,
  invite: {
    defaultExpiryHours: 24,
    maxExpiryHours: 168,
    defaultMaxUses: 1,
    maxUses: 50,
  },

  /** Pagination limits. */
  pagination: {
    filesDefault: 12,
    filesMax: 48,
    activityDefault: 25,
    activityMax: 100,
    sharesDefault: 50,
    sharesMax: 100,
  },

  /** Upload / validation limits. */
  files: {
    maxNameLength: 255,
  },

  /** Profile limits. */
  profile: {
    maxNameLength: 80,
  },

  /** Workspace limits. */
  tenant: {
    maxNameLength: 60,
    types: ['club', 'department', 'society', 'other'] as const,
  },
  tenantTypes: ['club', 'department', 'society', 'other'] as const,

  /**
   * Database-backed rate limits (fixed window). These work across serverless
   * instances because the counters live in PostgreSQL, not process memory.
   */
  rateLimits: {
    shareCreate: { limit: 30, windowSeconds: 60 },
    inviteCreate: { limit: 20, windowSeconds: 3600 },
    inviteRedeem: { limit: 10, windowSeconds: 60 },
    tenantCreate: { limit: 10, windowSeconds: 3600 },
    upload: { limit: 60, windowSeconds: 60 },
    shareResolve: { limit: 60, windowSeconds: 60 },
  },
} as const;

export type AllowedExtension = (typeof APP_CONFIG.allowedExtensions)[number];
export type TenantType = (typeof APP_CONFIG.tenantTypes)[number];

export const EXTENSION_MIME: Record<AllowedExtension, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

export const MIME_EXTENSION: Record<string, AllowedExtension> = {
  'application/pdf': 'pdf',
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
};

/** Human-friendly labels for file types. */
export const FILE_TYPE_LABEL: Record<AllowedExtension, string> = {
  pdf: 'PDF Document',
  png: 'PNG Image',
  jpg: 'JPG Image',
  docx: 'Word Document',
};

export const TENANT_TYPE_LABEL: Record<TenantType, string> = {
  club: 'Club',
  department: 'Department',
  society: 'Society',
  other: 'Other',
};
