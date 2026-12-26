'use client';

import { createBrowserClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseEnv } from './env';

let browserClient: SupabaseClient | undefined;

/**
 * Browser Supabase client (singleton). Sessions are persisted in cookies via
 * @supabase/ssr so the Next.js middleware and API routes can verify them.
 * Created lazily so pages can be prerendered without environment variables.
 */
export function createClient(): SupabaseClient {
  if (!browserClient) {
    const { url, anonKey } = getSupabaseEnv();
    browserClient = createBrowserClient(url, anonKey);
  }
  return browserClient;
}
