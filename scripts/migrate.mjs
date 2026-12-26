#!/usr/bin/env node
/**
 * CampusDrive database migration runner.
 *
 * Applies every supabase/migrations/*.sql file exactly once, in filename order,
 * inside a transaction, and records it in public.schema_migrations.
 *
 * Usage:
 *   DATABASE_URL=postgresql://... npm run db:migrate
 *   DIRECT_URL=postgresql://... npm run db:migrate        (preferred for DDL)
 *   node scripts/migrate.mjs --url=postgresql://...
 *
 * On Supabase, either use this script with the direct/session connection string
 * or paste the migration files into the SQL Editor in order.
 */
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import pg from 'pg';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Existing process.env wins; .env.local fills first, then .env.
dotenv.config({ path: path.join(root, '.env.local'), quiet: true });
dotenv.config({ path: path.join(root, '.env'), quiet: true });

const urlArg = process.argv.find((arg) => arg.startsWith('--url='));
const url = urlArg ? urlArg.slice('--url='.length) : process.env.DIRECT_URL || process.env.DATABASE_URL;

if (!url) {
  console.error('Missing DATABASE_URL (or DIRECT_URL). Set it in .env.local or pass --url=postgresql://...');
  process.exit(1);
}

/**
 * `pg` >= 8.16 treats sslmode=require/prefer/verify-ca like verify-full unless
 * uselibpqcompat=true is present. Supabase pooler URLs use sslmode=require, so
 * opt into libpq semantics for those modes (same rule as src/lib/db/connection-string.ts).
 */
function normalizeConnectionString(value) {
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') return value;
    const mode = parsed.searchParams.get('sslmode')?.toLowerCase();
    if (!mode || !['require', 'prefer', 'verify-ca'].includes(mode) || parsed.searchParams.has('uselibpqcompat')) {
      return value;
    }
    return `${value}${value.includes('?') ? '&' : '?'}uselibpqcompat=true`;
  } catch {
    return value;
  }
}

const isLocal = /(^|[/@])(localhost|127\.0\.0\.1|\[::1\])([:/]|$)/.test(url);
const sslDisabled = /sslmode=disable/.test(url);
const client = new pg.Client({
  connectionString: normalizeConnectionString(url),
  ssl: isLocal || sslDisabled ? false : { rejectUnauthorized: false },
  connectionTimeoutMillis: 15000,
});

const migrationsDir = path.join(root, 'supabase', 'migrations');

async function main() {
  await client.connect();

  await client.query(`
    create table if not exists public.schema_migrations (
      version text primary key,
      applied_at timestamptz not null default now()
    )
  `);

  const files = (await readdir(migrationsDir)).filter((f) => /^\d+_.*\.sql$/.test(f)).sort();
  const applied = new Set((await client.query('select version from public.schema_migrations')).rows.map((r) => r.version));

  let ran = 0;
  for (const file of files) {
    const version = file.replace(/\.sql$/, '');
    if (applied.has(version)) {
      console.log(`= ${file} (already applied)`);
      continue;
    }
    const sql = await readFile(path.join(migrationsDir, file), 'utf8');
    try {
      await client.query('begin');
      await client.query(sql);
      await client.query('insert into public.schema_migrations (version) values ($1)', [version]);
      await client.query('commit');
      ran += 1;
      console.log(`+ ${file} applied`);
    } catch (error) {
      await client.query('rollback').catch(() => {});
      console.error(`x ${file} failed: ${error.message}`);
      if (error.position) console.error(`  at character ${error.position}`);
      if (error.hint) console.error(`  hint: ${error.hint}`);
      process.exitCode = 1;
      return;
    }
  }
  console.log(ran === 0 ? 'Database is up to date.' : `Applied ${ran} migration(s).`);
}

main()
  .catch((error) => {
    console.error(`Migration failed: ${error.message}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await client.end().catch(() => {});
  });
