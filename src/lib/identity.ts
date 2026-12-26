/**
 * Shared identity helpers for roll-number / employee-ID based authentication.
 *
 * The portal does not use email as a user-facing entity:
 * - Students are identified by their roll number: 25B11<DEPT><NNN> (e.g. 25B11CS000).
 * - Employees/staff are identified by a 1-4 digit employee ID (e.g. 101).
 *
 * Supabase Auth's password provider requires an internal email-formatted login
 * identifier, so we deterministically derive one under `@portal.internal`.
 */

export const INTERNAL_AUTH_DOMAIN = 'portal.internal';
export const DEFAULT_PORTAL_PASSWORD = 'aditya@1234';

export const ROLL_NUMBER_PATTERN = /^(?:25B11[A-Z]{2,4}[0-9]{3}|25B11CSA(?:[0-9]|[1-9][0-9]))$/;
export const STAFF_ID_PATTERN = /^[0-9]{1,4}$/;

export type PortalIdKind = 'student' | 'staff';

export function normalizePortalId(value: string): string {
  return value.trim().toUpperCase();
}

export function toInternalAuthEmail(portalId: string): string {
  const slug = portalId
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '-');
  return `${slug}@${INTERNAL_AUTH_DOMAIN}`;
}

export function portalIdKind(portalId: string): PortalIdKind | null {
  const id = normalizePortalId(portalId);
  if (ROLL_NUMBER_PATTERN.test(id)) return 'student';
  if (STAFF_ID_PATTERN.test(id)) return 'staff';
  return null;
}

export function validatePortalId(portalId: string): {
  valid: boolean;
  kind: PortalIdKind | null;
  message: string | null;
} {
  const id = normalizePortalId(portalId);
  if (!id) {
    return { valid: false, kind: null, message: 'Enter your roll number or employee ID.' };
  }
  const kind = portalIdKind(id);
  if (!kind) {
    return {
      valid: false,
      kind: null,
      message: 'Enter a valid roll number (for example 25B11CS000) or a 1-4 digit employee ID.',
    };
  }
  return { valid: true, kind, message: null };
}

export function formatPortalId(
  person?: { roll_number?: string | null; staff_id?: string | null } | null,
): string {
  return person?.roll_number || person?.staff_id || '—';
}
