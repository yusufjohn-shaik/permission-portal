/**
 * Local PostgreSQL helpers used by the database test-suite and dev scripts.
 *
 * Connection string: DATABASE_URL or postgres://postgres@127.0.0.1:55432/postgres
 */
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = dirname(fileURLToPath(import.meta.url));
export const ROOT = join(__dirname, '..', '..');
export const MIGRATIONS_DIR = join(ROOT, 'supabase', 'migrations');
export const SHIM_FILE = join(ROOT, 'supabase', 'tests', 'shim.sql');

export function adminUrl(): string {
  return process.env.DATABASE_URL ?? 'postgres://postgres@127.0.0.1:55432/postgres';
}

export function withDatabase(url: string, db: string): string {
  const u = new URL(url);
  u.pathname = `/${db}`;
  return u.toString();
}

export async function recreateDatabase(name: string): Promise<string> {
  const admin = new pg.Client({ connectionString: adminUrl() });
  await admin.connect();
  try {
    await admin.query(`drop database if exists ${JSON.stringify(name)} with (force)`);
    await admin.query(`create database ${JSON.stringify(name)}`);
  } finally {
    await admin.end();
  }
  return withDatabase(adminUrl(), name);
}

export function migrationFiles(): string[] {
  return readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.sql'))
    .sort()
    .map((f) => join(MIGRATIONS_DIR, f));
}

/** Apply the test shim and every migration in order. */
export async function applyAll(connectionString: string, log: (msg: string) => void = () => {}): Promise<void> {
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    await client.query(readFileSync(SHIM_FILE, 'utf8'));
    for (const file of migrationFiles()) {
      log(`applying ${file}`);
      await client.query(readFileSync(file, 'utf8'));
    }
  } finally {
    await client.end();
  }
}

/**
 * Run a callback inside a transaction as a specific role / user, the way
 * PostgREST would execute a request: SET ROLE authenticated and set the JWT
 * claim GUC read by auth.uid().
 */
export async function asUser<T>(
  client: pg.Client,
  userId: string | null,
  fn: () => Promise<T>,
  role: 'authenticated' | 'anon' | 'service_role' = 'authenticated',
): Promise<T> {
  await client.query('begin');
  try {
    await client.query(`set local role ${role}`);
    if (userId) {
      await client.query(`select set_config('request.jwt.claim.sub', $1, true)`, [userId]);
      await client.query(`select set_config('request.jwt.claim.role', $1, true)`, [role]);
    } else {
      await client.query(`select set_config('request.jwt.claim.sub', '', true)`);
    }
    const result = await fn();
    await client.query('commit');
    return result;
  } catch (err) {
    await client.query('rollback');
    throw err;
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const name = process.argv[2] ?? 'permission_portal_dev';
  recreateDatabase(name)
    .then((url) => applyAll(url, (m) => console.log(`  ${m}`)))
    .then(() => console.log(`Database "${name}" rebuilt successfully.`))
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
