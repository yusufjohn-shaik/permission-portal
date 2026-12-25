/**
 * Shared identity helpers for roll-number / employee-ID based authentication.
 *
 * The portal does not use email as a user-facing entity:
 * - Students are identified by their roll number (e.g. CS2027001).
 * - Employees/staff are identified by their employee ID (e.g. FAC-CSE-012).
 *
 * Supabase Auth's password provider requires an internal email-formatted login
 * identifier, so we deterministically derive one under `@portal.internal`.
 */

const INTERNAL_AUTH_DOMAIN = 'portal.internal';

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

export function formatPortalId(
  person?: { roll_number?: string | null; staff_id?: string | null } | null,
): string {
  return person?.roll_number || person?.staff_id || '—';
}
