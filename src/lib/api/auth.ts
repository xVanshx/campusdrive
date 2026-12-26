import { createClient } from '@/lib/supabase/server';
import { apiErrors } from './errors';

export type AuthUser = {
  id: string;
  email: string | null;
};

/**
 * Verify the Supabase Auth session cookie for an API request.
 * The user identity ALWAYS comes from the verified Supabase session — never
 * from request bodies, query strings or headers supplied by the client.
 */
export async function requireUser(): Promise<AuthUser> {
  let supabase;
  try {
    supabase = await createClient();
  } catch (error) {
    console.error('[auth] Supabase client unavailable:', error instanceof Error ? error.message : error);
    throw apiErrors.serviceUnavailable('Authentication is not configured on this deployment.');
  }

  const { data, error } = await supabase.auth.getUser();
  if (error) {
    const status = (error as { status?: number }).status;
    // Missing/expired/invalid session cookies produce AuthSessionMissingError
    // or a 401/403 — those are authentication failures, not outages.
    if (error.name === 'AuthSessionMissingError' || status === 401 || status === 403 || status === 400) {
      throw apiErrors.unauthorized();
    }
    console.error('[auth] session verification failed:', error.message);
    throw apiErrors.serviceUnavailable('Authentication service is temporarily unavailable.');
  }
  if (!data.user) {
    throw apiErrors.unauthorized();
  }
  return { id: data.user.id, email: data.user.email ?? null };
}
