import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  escapeLike,
  formatBytes,
  formatBytesCompact,
  formatCountdown,
  formatPercent,
  initials,
  shortHash,
  timeAgo,
  usagePercent,
} from '@/lib/format';
import {
  generateInviteCode,
  generateShareToken,
  hashInviteCode,
  hashShareToken,
  isPlausibleShareToken,
  normalizeInviteCode,
  sha256Hex,
} from '@/lib/crypto';
import { makePng } from '../support/fixtures';

const KB = 1024;
const MB = 1024 * 1024;

describe('formatBytes', () => {
  it('formats byte sizes in binary units', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1024)).toBe('1 KB');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(8 * MB)).toBe('8 MB');
    expect(formatBytes(5 * MB)).toBe('5 MB');
    expect(formatBytes(15728640)).toBe('15 MB');
    expect(formatBytes(1.23 * MB)).toBe('1.23 MB');
    expect(formatBytes(1.5 * MB)).toBe('1.5 MB');
  });

  it('produces compact MB strings for quota messages', () => {
    expect(formatBytesCompact(8 * MB)).toBe('8 MB');
    expect(formatBytesCompact(5 * MB)).toBe('5 MB');
    expect(formatBytesCompact(512 * KB)).toBe('512 KB');
    expect(formatBytesCompact(2621440)).toBe('2.5 MB');
  });
});

describe('usage percentage', () => {
  it('computes bounded, rounded percentages', () => {
    expect(usagePercent(5 * MB, 15 * MB)).toBe(33.33);
    expect(usagePercent(0, 15 * MB)).toBe(0);
    expect(usagePercent(15 * MB, 15 * MB)).toBe(100);
    expect(usagePercent(20 * MB, 15 * MB)).toBe(100);
    expect(usagePercent(1, 0)).toBe(0);
    expect(formatPercent(33.333)).toBe('33.3%');
  });
});

describe('escapeLike', () => {
  it('escapes LIKE wildcards and the escape character', () => {
    expect(escapeLike('100%_done\\x')).toBe('100\\%\\_done\\\\x');
    expect(escapeLike('report')).toBe('report');
  });
});

describe('misc formatters', () => {
  it('formats a mm:ss countdown', () => {
    expect(formatCountdown(600000)).toBe('10:00');
    expect(formatCountdown(59000)).toBe('0:59');
    expect(formatCountdown(-5)).toBe('0:00');
  });

  it('derives initials', () => {
    expect(initials('Vansh Saxena')).toBe('VS');
    expect(initials('vansh')).toBe('V');
    expect(initials('  ')).toBe('?');
    expect(initials(null, 'cd')).toBe('CD');
  });

  it('shortens hashes', () => {
    expect(shortHash('abcdef0123456789', 8)).toBe('abcdef01…');
    expect(shortHash('abc', 8)).toBe('abc');
  });
});

describe('timeAgo', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-15T12:00:00.000Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('describes recent and older timestamps', () => {
    expect(timeAgo('2026-01-15T11:59:50.000Z')).toBe('just now');
    expect(timeAgo('2026-01-15T11:55:00.000Z')).toBe('5 min ago');
    expect(timeAgo('2026-01-15T09:00:00.000Z')).toBe('3 hr ago');
    expect(timeAgo('2026-01-14T11:00:00.000Z')).toBe('yesterday');
    expect(timeAgo('2026-01-12T11:00:00.000Z')).toBe('3 days ago');
    expect(timeAgo('not-a-date')).toBe('—');
  });
});

describe('crypto helpers', () => {
  it('computes SHA-256 correctly', () => {
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    const bytes = makePng();
    expect(sha256Hex(bytes)).toMatch(/^[0-9a-f]{64}$/);
    expect(sha256Hex(bytes)).toBe(sha256Hex(bytes));
    expect(sha256Hex(bytes)).not.toBe(sha256Hex(makePng(16)));
  });

  it('generates URL-safe, unique share tokens', () => {
    const tokens = new Set<string>();
    for (let i = 0; i < 200; i += 1) {
      const token = generateShareToken();
      expect(token).toHaveLength(43);
      expect(token).toMatch(/^[A-Za-z0-9_-]+$/);
      expect(isPlausibleShareToken(token)).toBe(true);
      tokens.add(token);
    }
    expect(tokens.size).toBe(200);
    expect(isPlausibleShareToken('short')).toBe(false);
    expect(isPlausibleShareToken(`${'a'.repeat(42)}!`)).toBe(false);
    expect(hashShareToken('token')).toHaveLength(64);
    expect(hashShareToken('token')).toBe(sha256Hex('token'));
  });

  it('generates 80-bit invite codes from an unambiguous alphabet', () => {
    const codes = new Set<string>();
    for (let i = 0; i < 200; i += 1) {
      const { code, canonical, hash } = generateInviteCode();
      expect(code).toMatch(/^[A-Z2-9]{4}(-[A-Z2-9]{4}){3}$/);
      expect(code).not.toMatch(/[01IO]/);
      expect(canonical).toHaveLength(16);
      expect(code.replace(/-/g, '')).toBe(canonical);
      expect(hash).toBe(sha256Hex(canonical));
      expect(hashInviteCode(code)).toBe(hash);
      codes.add(canonical);
    }
    expect(codes.size).toBe(200);
  });

  it('normalises invite codes typed with different casing or separators', () => {
    const { canonical, hash } = generateInviteCode();
    const messy = `  ${canonical.toLowerCase().slice(0, 4)} ${canonical.toLowerCase().slice(4, 8)}-${canonical.toLowerCase().slice(8)}  `;
    expect(normalizeInviteCode(messy)).toBe(canonical);
    expect(hashInviteCode(messy)).toBe(hash);
  });
});
