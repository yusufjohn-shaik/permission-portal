// Supabase client helpers for Edge Functions (Deno runtime only — not imported
// by unit tests). Never expose the service-role client or its key to callers.

import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { HttpError } from './http.ts';
import { extractBearerToken } from './worker-auth.ts';

export const EVIDENCE_BUCKET = 'permission-evidence';

export function supabaseUrl(): string {
  const value = Deno.env.get('SUPABASE_URL');
  if (!value) throw new HttpError('Server is missing required configuration (SUPABASE_URL).', 500, 'SERVER_MISCONFIGURED');
  return value;
}

export function serviceRoleKey(): string {
  const value = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!value) throw new HttpError('Server is missing required configuration (SUPABASE_SERVICE_ROLE_KEY).', 500, 'SERVER_MISCONFIGURED');
  return value;
}

function publicKey(): string {
  return Deno.env.get('SUPABASE_ANON_KEY') ?? serviceRoleKey();
}

/** Service-role client: bypasses RLS. Use only for narrow, server-verified operations. */
export function createServiceClient(): SupabaseClient {
  return createClient(supabaseUrl(), serviceRoleKey(), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

export interface AuthenticatedCaller {
  user: { id: string; email: string | null };
  /** Client bound to the caller's JWT so PostgREST RLS and RPCs run as that user. */
  userClient: SupabaseClient;
  authorization: string;
}

/** Validate the caller's JWT with Supabase Auth and return a user-scoped client. */
export async function requireUser(request: Request): Promise<AuthenticatedCaller> {
  const authorization = request.headers.get('authorization') ?? '';
  const token = extractBearerToken(authorization);
  if (!token) throw new HttpError('Authentication required.', 401, 'UNAUTHORIZED');

  const userClient = createClient(supabaseUrl(), publicKey(), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data, error } = await userClient.auth.getUser();
  if (error || !data.user) {
    throw new HttpError('Your session is invalid or has expired. Please sign in again.', 401, 'UNAUTHORIZED');
  }
  return {
    user: { id: data.user.id, email: data.user.email ?? null },
    userClient,
    authorization: `Bearer ${token}`,
  };
}

export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_PATTERN.test(value);
}
