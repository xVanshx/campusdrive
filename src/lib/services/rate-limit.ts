import { APP_CONFIG } from '@/config/app-config';
import { apiErrors } from '@/lib/api/errors';
import { withAnonymous, withUser, type Tx } from '@/lib/db/pool';

type RateLimitRule = { limit: number; windowSeconds: number };

async function hit(tx: Tx, key: string, rule: RateLimitRule): Promise<boolean> {
  const result = await tx.query<{ allowed: boolean }>(`select public.app_rate_limit($1, $2, $3) as allowed`, [
    key,
    rule.limit,
    rule.windowSeconds,
  ]);
  return result.rows[0]?.allowed === true;
}

/**
 * Consume one unit from a database-backed fixed-window counter. Returns 429
 * when the limit is exhausted.
 *
 * The counter is incremented in its OWN committed transaction, so failed
 * attempts (invalid invite codes, rejected uploads, …) still count toward the
 * limit. Because the counter lives in PostgreSQL it is shared by every
 * serverless instance.
 */
export async function consumeRateLimit(options: {
  userId: string | null;
  key: string;
  rule: RateLimitRule;
  message?: string;
}): Promise<void> {
  const allowed = options.userId
    ? await withUser(options.userId, (tx) => hit(tx, options.key, options.rule))
    : await withAnonymous((tx) => hit(tx, options.key, options.rule));
  if (!allowed) {
    throw apiErrors.rateLimited(
      options.message ?? `Too many requests. Please wait ${options.rule.windowSeconds} seconds and try again.`,
      options.rule.windowSeconds,
    );
  }
}

/** Same as consumeRateLimit but returns a boolean (used by the public share route). */
export async function consumeAnonymousRateLimit(key: string, rule: RateLimitRule): Promise<boolean> {
  return withAnonymous((tx) => hit(tx, key, rule));
}

export const RATE_LIMITS = APP_CONFIG.rateLimits;
