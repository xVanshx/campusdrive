import { updateSession } from '@/lib/supabase/middleware';
import type { NextRequest } from 'next/server';

export async function middleware(request: NextRequest) {
  return updateSession(request);
}

export const config = {
  matcher: [
    /*
     * Run on everything except:
     * - Next.js internals and static assets
     * - /health (must stay public and dependency-light)
     * - /s/:token public share links (no session required; keeps token access fast)
     */
    '/((?!_next/static|_next/image|favicon.ico|health|s/|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|txt|xml)$).*)',
  ],
};
