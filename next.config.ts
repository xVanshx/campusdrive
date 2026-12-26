import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  eslint: { ignoreDuringBuilds: true },
  // `pg` opens raw TCP sockets; keep it external to the server bundle.
  serverExternalPackages: ['pg'],
  env: {
    // Inlined at build time so /health can report the deployed commit even if the
    // runtime environment does not expose it. Never a fake value: empty when unknown.
    NEXT_PUBLIC_APP_COMMIT: process.env.VERCEL_GIT_COMMIT_SHA ?? process.env.GIT_COMMIT_SHA ?? '',
  },
};

export default nextConfig;
