import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PORTAL_PASSWORD,
  formatPortalId,
  normalizePortalId,
  portalIdKind,
  toInternalAuthEmail,
  validatePortalId,
} from '../../src/lib/identity';
import {
  DEFAULT_PORTAL_PASSWORD as SHARED_DEFAULT_PASSWORD,
  normalizePortalId as sharedNormalize,
  portalAuthEmail,
  validatePortalId as sharedValidate,
} from '../../supabase/functions/_shared/portal-identity.ts';

describe('portal identity helpers', () => {
  it('normalizes roll numbers and employee IDs', () => {
    expect(normalizePortalId('  25b11cs000 ')).toBe('25B11CS000');
    expect(normalizePortalId('001')).toBe('001');
    expect(DEFAULT_PORTAL_PASSWORD).toBe('aditya@1234');
    expect(SHARED_DEFAULT_PASSWORD).toBe(DEFAULT_PORTAL_PASSWORD);
  });

  it('recognizes student roll numbers and 1-4 digit employee IDs', () => {
    expect(portalIdKind('25B11CS000')).toBe('student');
    expect(portalIdKind('25b11cse123')).toBe('student');
    expect(portalIdKind('25B11CSA0')).toBe('student');
    expect(portalIdKind('25b11csa99')).toBe('student');
    expect(portalIdKind('101')).toBe('staff');
    expect(portalIdKind('0001')).toBe('staff');
    expect(portalIdKind('12345')).toBeNull();
    expect(portalIdKind('CS2027001')).toBeNull();
    expect(portalIdKind('25B11CS00')).toBeNull();
    expect(portalIdKind('25B11CS0001')).toBeNull();
    expect(portalIdKind('25B11CSA00')).toBeNull();
    expect(portalIdKind('')).toBeNull();
  });

  it('validates with a helpful message and agrees with the Edge Function helper', () => {
    expect(validatePortalId('25b11cs000')).toEqual({ valid: true, kind: 'student', message: null });
    expect(validatePortalId('101')).toEqual({ valid: true, kind: 'staff', message: null });
    expect(validatePortalId('25B11CS0')).toMatchObject({ valid: false, kind: null });
    expect(validatePortalId('25B11CS0').message).toMatch(/25B11CS000/);
    expect(validatePortalId('')).toMatchObject({ valid: false });
    expect(validatePortalId('25b11csa42')).toEqual({ valid: true, kind: 'student', message: null });
    expect(validatePortalId('25B11CSA00')).toMatchObject({ valid: false, kind: null });
    for (const id of ['25B11CS000', '25B11CSA0', '25B11CSA99', '101', 'bad id', '']) {
      expect(sharedNormalize(id)).toBe(normalizePortalId(id));
      expect(sharedValidate(id).valid).toBe(validatePortalId(id).valid);
    }
  });

  it('derives deterministic internal auth emails', () => {
    expect(toInternalAuthEmail('25B11CS000')).toBe('25b11cs000@portal.internal');
    expect(toInternalAuthEmail(' 101 ')).toBe('101@portal.internal');
    expect(portalAuthEmail('25b11cs000')).toBe(toInternalAuthEmail('25B11CS000'));
    expect(toInternalAuthEmail('admin id')).toBe('admin-id@portal.internal');
  });

  it('formats a portal ID for display', () => {
    expect(formatPortalId({ roll_number: '25B11CS000', staff_id: null })).toBe('25B11CS000');
    expect(formatPortalId({ roll_number: null, staff_id: '101' })).toBe('101');
    expect(formatPortalId(null)).toBe('—');
  });
});
