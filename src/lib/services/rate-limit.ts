import { apiErrors } from '@/lib/api/errors';
import { APP_CONFIG } from '@/config/app-config';
import type { Tx } from '@/lib/db/pool';

type RateLimitRule = { limit: number; windowSeconds: number };

/**
 * Consume one unit from a database-backed fixed-window counter. Returns 429
 * when the limit is exhausted. Because the counter lives in PostgreSQL, it is
 * shared by every serverless instance.
 */
export async function enforceRateLimit(tx: Tx, key: string, rule: RateLimitRule, message?: string): Promise<void> {
  const result = await tx.query<{ allowed: boolean }>(`select public.app_rate_limit($1, $2, $3) as allowed`, [
    key,
    rule.limit,
    rule.windowSeconds,
  ]);
  if (result.rows[0]?.allowed !== true) {
    throw apiErrors.rateLimited(
      message ?? `Too many requests. Please wait ${rule.windowSeconds} seconds and try again.`,
      rule.windowSeconds,
    );
  }
}

export const RATE_LIMITS = APP_CONFIG.rateLimits;
