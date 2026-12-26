import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { AppShell } from '@/components/app/app-shell';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

/**
 * Protected application layout. The middleware already redirects signed-out
 * visitors; this server check is a second, independent guard and supplies the
 * verified user identity to the client shell.
 */
export default async function AppLayout({ children }: { children: ReactNode }) {
  let userId: string | null = null;
  let email: string | null = null;

  try {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.getUser();
    if (!error && data.user) {
      userId = data.user.id;
      email = data.user.email ?? null;
    }
  } catch (error) {
    console.error('[app/layout] auth check failed:', error instanceof Error ? error.message : error);
  }

  if (!userId) {
    redirect('/login');
  }

  return <AppShell user={{ id: userId, email }}>{children}</AppShell>;
}
