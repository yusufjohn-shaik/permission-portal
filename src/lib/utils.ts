import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function initials(name: string | null | undefined): string {
  if (!name) return '?';
  const parts = name.trim().split(/\s+/).slice(0, 2);
  return parts.map((p) => p[0]?.toUpperCase() ?? '').join('') || '?';
}

export function titleCase(value: string | null | undefined): string {
  if (!value) return '';
  return value
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function pluralize(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

export function truncate(value: string | null | undefined, max = 80): string {
  if (!value) return '';
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

// ---------------------------------------------------------------------------
// Timezone helpers
//
// The college operates in a configured IANA timezone (`college_timezone`).
// HTML datetime-local inputs carry wall-clock time without an offset, so we
// convert between wall-clock time in the college timezone and UTC ISO strings
// using Intl (no external tz library needed).
// ---------------------------------------------------------------------------

function tzOffsetMs(date: Date, timeZone: string): number {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const parts: Record<string, string> = {};
  for (const part of dtf.formatToParts(date)) parts[part.type] = part.value;
  const asUtc = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour),
    Number(parts.minute),
    Number(parts.second),
  );
  return asUtc - date.getTime();
}

/** Convert `YYYY-MM-DDTHH:mm` wall-clock time in `timeZone` to a UTC ISO string. */
export function zonedInputToIso(local: string, timeZone = 'Asia/Kolkata'): string {
  const [datePart, timePart = '00:00'] = local.split('T');
  const [y, m, d] = datePart.split('-').map(Number);
  const [hh, mm] = timePart.split(':').map(Number);
  if (!y || !m || !d || Number.isNaN(hh) || Number.isNaN(mm)) throw new Error('Invalid date/time');
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  const offset1 = tzOffsetMs(new Date(guess), timeZone);
  let timestamp = guess - offset1;
  const offset2 = tzOffsetMs(new Date(timestamp), timeZone);
  if (offset2 !== offset1) timestamp = guess - offset2;
  return new Date(timestamp).toISOString();
}

/** Convert a UTC ISO string to `YYYY-MM-DDTHH:mm` wall-clock time in `timeZone`. */
export function isoToZonedInput(iso: string | null | undefined, timeZone = 'Asia/Kolkata'): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const dtf = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const parts: Record<string, string> = {};
  for (const part of dtf.formatToParts(date)) parts[part.type] = part.value;
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

const dateTimeFormatterCache = new Map<string, Intl.DateTimeFormat>();
function dateTimeFormatter(timeZone: string, options: Intl.DateTimeFormatOptions) {
  const key = `${timeZone}:${JSON.stringify(options)}`;
  let fmt = dateTimeFormatterCache.get(key);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-IN', { timeZone, ...options });
    dateTimeFormatterCache.set(key, fmt);
  }
  return fmt;
}

export function formatDateTime(iso: string | null | undefined, timeZone = 'Asia/Kolkata'): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return dateTimeFormatter(timeZone, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(date);
}

export function formatDate(iso: string | null | undefined, timeZone = 'Asia/Kolkata'): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return dateTimeFormatter(timeZone, { day: 'numeric', month: 'short', year: 'numeric' }).format(date);
}

export function formatDateOnly(dateOnly: string | null | undefined): string {
  if (!dateOnly) return '—';
  const [y, m, d] = dateOnly.split('-').map(Number);
  if (!y || !m || !d) return dateOnly;
  return new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, d)));
}

export function formatShortDate(iso: string | null | undefined, timeZone = 'Asia/Kolkata'): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return dateTimeFormatter(timeZone, { day: '2-digit', month: 'short' }).format(date);
}

export function formatTime(iso: string | null | undefined, timeZone = 'Asia/Kolkata'): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return dateTimeFormatter(timeZone, { hour: 'numeric', minute: '2-digit' }).format(date);
}

export function formatRelative(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  const diff = Date.now() - date.getTime();
  const abs = Math.abs(diff);
  const suffix = diff >= 0 ? 'ago' : 'from now';
  if (abs < 60_000) return 'just now';
  if (abs < 3_600_000) return `${Math.round(abs / 60_000)}m ${suffix}`;
  if (abs < 86_400_000) return `${Math.round(abs / 3_600_000)}h ${suffix}`;
  if (abs < 30 * 86_400_000) return `${Math.round(abs / 86_400_000)}d ${suffix}`;
  return formatDate(iso);
}

export function formatDateTimeLocalInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function formatBytes(bytes: number | string | null | undefined): string {
  const n = Number(bytes ?? 0);
  if (!Number.isFinite(n) || n <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(Math.floor(Math.log(n) / Math.log(1024)), units.length - 1);
  return `${(n / 1024 ** i).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

export function formatDurationHours(hours: number | string | null | undefined): string {
  const h = Number(hours ?? 0);
  if (!Number.isFinite(h) || h <= 0) return '—';
  if (h < 24) return `${h % 1 === 0 ? h : h.toFixed(1)} h`;
  const days = Math.floor(h / 24);
  const rem = Math.round((h - days * 24) * 10) / 10;
  return rem > 0 ? `${days} d ${rem} h` : `${days} day${days === 1 ? '' : 's'}`;
}

/** Ensure a user-entered URL has an http(s) scheme (e.g. unstop.com -> https://unstop.com). */
export function normalizeHttpUrl(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/\s/.test(trimmed)) return trimmed;
  return `https://${trimmed.replace(/^\/+/, '')}`;
}

/** True when the value is an absolute http(s) URL without whitespace. */
export function isValidHttpUrl(value: string): boolean {
  return /^https?:\/\/[^\s]+$/i.test(value.trim());
}

/** Extract a human-friendly message from Supabase/Postgres/Edge Function errors. */
export function errorMessage(error: unknown): string {
  if (!error) return 'Something went wrong. Please try again.';
  if (typeof error === 'string') return error;
  if (error instanceof Error) {
    const anyErr = error as any;
    if (typeof anyErr.message === 'string' && anyErr.message && !/Edge Function returned a non-2xx/i.test(anyErr.message)) {
      return translateDbError(anyErr.message);
    }
  }
  const anyErr = error as any;
  const msg = anyErr?.message ?? anyErr?.error_description ?? anyErr?.details ?? anyErr?.hint ?? '';
  if (typeof msg === 'string' && msg) return translateDbError(msg);
  return 'Something went wrong. Please try again.';
}

function translateDbError(message: string): string {
  const map: Array<[RegExp, string]> = [
    [/Invalid login credentials/i, 'Incorrect roll number/employee ID or password.'],
    [/Email not confirmed/i, 'Please verify your email address before signing in. Check your inbox for the verification link.'],
    [/User already registered/i, 'An account with this email already exists. Try signing in instead.'],
    [/Failed to fetch|NetworkError|Load failed/i, 'Unable to reach the server. Check your internet connection and try again.'],
  ];
  for (const [pattern, replacement] of map) {
    if (pattern.test(message)) return replacement;
  }
  return message;
}

/** Read the JSON body of a failed Edge Function response (FunctionsHttpError). */
export async function edgeFunctionError(error: unknown): Promise<string> {
  const anyErr = error as any;
  const response: Response | undefined = anyErr?.context;
  if (response && typeof response.json === 'function') {
    try {
      const body = await response.clone().json();
      if (body && typeof body.error === 'string') return body.error;
      if (body && typeof body.message === 'string') return body.message;
    } catch {
      // fall through
    }
  }
  return errorMessage(error);
}
