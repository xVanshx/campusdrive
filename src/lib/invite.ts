import { APP_CONFIG } from '@/config/app-config';

/** Client-safe invite code helpers (no Node crypto imports). */
export function normalizeInviteCode(input: string): string {
  return input.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function formatInviteCode(input: string): string {
  const canonical = normalizeInviteCode(input).slice(0, APP_CONFIG.inviteCodeLength);
  return canonical.match(/.{1,4}/g)?.join('-') ?? '';
}
