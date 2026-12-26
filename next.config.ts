import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  eslint: { ignoreDuringBuilds: true },
  // Middleware sees the request before route handlers; raise its default 10 MB
  // body cap so multipart uploads up to the 15 MB quota reach POST /api/files
  // locally/regionally. On Vercel Hobby the platform's 4.5 MB limit still
  // applies, which is why larger files use the direct-to-storage flow.
  experimental: { middlewareClientMaxBodySize: '20mb' },
  // `pg` opens raw TCP sockets; keep it external to the server bundle.
  serverExternalPackages: ['pg'],
  env: {
    // Inlined at build time so /health can report the deployed commit even if the
    // runtime environment does not expose it. Never a fake value: empty when unknown.
    NEXT_PUBLIC_APP_COMMIT: process.env.VERCEL_GIT_COMMIT_SHA ?? process.env.GIT_COMMIT_SHA ?? '',
  },
};

export default nextConfig;
