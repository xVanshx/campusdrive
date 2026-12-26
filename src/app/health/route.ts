import { NextResponse } from 'next/server';
import { APP_CONFIG } from '@/config/app-config';
import { pingDatabase } from '@/lib/db/pool';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /health — public, unauthenticated liveness endpoint.
 *
 * roll_no : `ROLL_NO` environment variable, falling back to the roll number
 *           configured in app-config.ts (2500320101290)
 * problem : 3 (ABES Cloud Hackathon 2026, Problem Statement 3)
 * commit  : the real deployed Git commit SHA from Vercel's environment
 *           (VERCEL_GIT_COMMIT_SHA), never a made-up value. "unknown" is
 *           returned when the deployment environment does not expose it.
 */
function resolveCommit(): string {
  return (
    process.env.VERCEL_GIT_COMMIT_SHA ||
    process.env.GIT_COMMIT_SHA ||
    process.env.NEXT_PUBLIC_APP_COMMIT ||
    'unknown'
  );
}

export async function GET() {
  const latencyMs = await pingDatabase();
  const databaseOk = latencyMs !== null;

  return NextResponse.json(
    {
      roll_no: process.env.ROLL_NO || APP_CONFIG.rollNumber,
      problem: APP_CONFIG.problemStatement,
      commit: resolveCommit(),
      status: databaseOk ? 'ok' : 'degraded',
      service: 'campusdrive',
      timestamp: new Date().toISOString(),
      dependencies: {
        database: databaseOk ? 'ok' : 'unavailable',
        ...(latencyMs !== null ? { database_latency_ms: latencyMs } : {}),
      },
    },
    { status: 200, headers: { 'Cache-Control': 'no-store' } },
  );
}
