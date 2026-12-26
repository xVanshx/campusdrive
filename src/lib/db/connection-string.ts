/**
 * Normalise a PostgreSQL connection string for node-postgres.
 *
 * Since `pg` 8.16 (`pg-connection-string` 2.9+), `sslmode=require`, `prefer`
 * and `verify-ca` are treated like `verify-full` unless `uselibpqcompat=true`
 * is present. Supabase's pooler serves its own certificate, so a connection
 * string copied from the dashboard (`...?sslmode=require`) fails with
 * "self-signed certificate in certificate chain" even though the pool sets
 * `ssl.rejectUnauthorized = false`.
 *
 * Appending `uselibpqcompat=true` restores libpq semantics for those modes.
 * `sslmode=disable` and `sslmode=verify-full` are left untouched, and URLs
 * without an explicit `sslmode` are returned exactly as provided.
 */
const LIBPQ_COMPAT_MODES = new Set(['require', 'prefer', 'verify-ca']);

export function normalizePgConnectionString(connectionString: string): string {
  if (!connectionString || /[?&]uselibpqcompat=/i.test(connectionString)) return connectionString;

  let url: URL;
  try {
    url = new URL(connectionString);
  } catch {
    return connectionString;
  }
  if (url.protocol !== 'postgres:' && url.protocol !== 'postgresql:') return connectionString;

  const mode = url.searchParams.get('sslmode')?.toLowerCase();
  if (!mode || !LIBPQ_COMPAT_MODES.has(mode)) return connectionString;

  // Append to the original string so the password and other parameters are
  // not re-serialised by URLSearchParams.
  const separator = connectionString.includes('?') ? '&' : '?';
  return `${connectionString}${separator}uselibpqcompat=true`;
}
