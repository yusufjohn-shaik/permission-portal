// Portal-ID helpers shared by Edge Functions (mirrors src/lib/identity.ts and
// the SQL helpers in migration 20261226000100_portal_id_identity.sql).

export const DEFAULT_PORTAL_PASSWORD = 'aditya@1234';
export const INTERNAL_AUTH_DOMAIN = 'portal.internal';

// Students: 25B11<DEPT 2-4 letters><NNN>, e.g. 25B11CS000, plus the literal
// range 25B11CSA0 .. 25B11CSA99.
export const ROLL_NUMBER_PATTERN = /^(?:25B11[A-Z]{2,4}[0-9]{3}|25B11CSA(?:[0-9]|[1-9][0-9]))$/;
// Staff: 1-4 digit employee ID, e.g. 101 or 0001.
export const STAFF_ID_PATTERN = /^[0-9]{1,4}$/;

export type PortalIdKind = 'student' | 'staff';

export function normalizePortalId(value: unknown): string {
  return typeof value === 'string' ? value.trim().toUpperCase() : '';
}

export function portalAuthEmail(portalId: string): string {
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
