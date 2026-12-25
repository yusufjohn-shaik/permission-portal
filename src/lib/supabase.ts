import { createClient } from '@supabase/supabase-js';
import type { Database } from '@/types/database';

const url = (import.meta.env.VITE_SUPABASE_URL ?? '').trim();
const anonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY ?? '').trim();

/**
 * The app can be opened without configuration so that a deployed preview
 * shows a helpful setup screen instead of crashing. Every component that uses
 * the client is only rendered when `isSupabaseConfigured` is true.
 */
export const isSupabaseConfigured = url.length > 0 && anonKey.length > 0 && /^https?:\/\//.test(url);

export const supabaseUrl = url;
export const siteUrl = (import.meta.env.VITE_SITE_URL ?? window.location.origin).replace(/\/+$/, '');

export const supabase = createClient<Database>(isSupabaseConfigured ? url : 'https://placeholder.invalid', isSupabaseConfigured ? anonKey : 'placeholder-anon-key', {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    flowType: 'pkce',
  },
  global: {
    headers: { 'x-application-name': 'permission-portal' },
  },
});

export const EVIDENCE_BUCKET = 'permission-evidence';
