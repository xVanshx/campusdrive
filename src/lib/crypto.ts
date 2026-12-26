/**
 * Server-only cryptographic helpers: hashing, secure tokens and invite codes.
 */
import { createHash, randomBytes, randomInt } from 'node:crypto';
import { APP_CONFIG } from '@/config/app-config';

/** SHA-256 hex digest of a string or byte array. */
export function sha256Hex(data: Uint8Array | string): string {
  return createHash('sha256').update(data).digest('hex');
}

/**
 * A cryptographically secure public share token (256 bits, URL-safe base64).
 * Only its SHA-256 hash is stored in the database.
 */
export function generateShareToken(): string {
  return randomBytes(APP_CONFIG.shareTokenBytes).toString('base64url');
}

/** Hash a share token for storage / lookup. */
export function hashShareToken(token: string): string {
  return sha256Hex(token);
}

/** Plausible share token shape: base64url characters, expected length. */
export function isPlausibleShareToken(token: string): boolean {
  const expectedLength = Math.ceil((APP_CONFIG.shareTokenBytes * 4) / 3); // 43 for 32 bytes
  return token.length === expectedLength && /^[A-Za-z0-9_-]+$/.test(token);
}

/** Canonical invite code form: upper-case, alphanumerics only. */
export function normalizeInviteCode(input: string): string {
  return input.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/**
 * Generate an invite code: 16 characters from a 32-symbol alphabet
 * (80 bits of entropy), displayed as XXXX-XXXX-XXXX-XXXX.
 */
export function generateInviteCode(): { code: string; canonical: string; hash: string } {
  const alphabet = APP_CONFIG.inviteAlphabet;
  let canonical = '';
  for (let i = 0; i < APP_CONFIG.inviteCodeLength; i += 1) {
    canonical += alphabet[randomInt(0, alphabet.length)];
  }
  const code = canonical.match(/.{1,4}/g)?.join('-') ?? canonical;
  return { code, canonical, hash: sha256Hex(canonical) };
}

/** Hash a user-supplied invite code after canonicalisation. */
export function hashInviteCode(input: string): string {
  const canonical = normalizeInviteCode(input);
  return sha256Hex(canonical);
}
