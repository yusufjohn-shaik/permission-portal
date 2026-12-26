import { describe, expect, it } from 'vitest';
import {
  formatBytes,
  formatDate,
  formatDateOnly,
  formatDateTime,
  formatDurationHours,
  formatTime,
  isoToZonedInput,
  isValidHttpUrl,
  normalizeHttpUrl,
  truncate,
  zonedInputToIso,
} from '@/lib/utils';
import {
  ALLOWED_ATTENDANCE_OUTCOMES,
  ATTENDANCE_TREATMENT_LABELS,
  REQUEST_STATUS_LABELS,
} from '@/lib/format';

describe('timezone helpers', () => {
  it('converts Asia/Kolkata wall-clock time to UTC', () => {
    expect(zonedInputToIso('2027-01-10T09:00', 'Asia/Kolkata')).toBe('2027-01-10T03:30:00.000Z');
    expect(zonedInputToIso('2027-01-10T00:00', 'Asia/Kolkata')).toBe('2027-01-09T18:30:00.000Z');
  });

  it('handles a DST-observing timezone on both sides of the transition', () => {
    expect(zonedInputToIso('2027-01-14T09:00', 'America/New_York')).toBe('2027-01-14T14:00:00.000Z');
    expect(zonedInputToIso('2027-03-14T09:00', 'America/New_York')).toBe('2027-03-14T13:00:00.000Z');
  });

  it('round-trips ISO strings back to zoned datetime-local values', () => {
    expect(isoToZonedInput('2027-01-10T03:30:00.000Z', 'Asia/Kolkata')).toBe('2027-01-10T09:00');
    expect(isoToZonedInput('2027-03-14T13:00:00.000Z', 'America/New_York')).toBe('2027-03-14T09:00');
    expect(isoToZonedInput(null)).toBe('');
    expect(isoToZonedInput('not-a-date')).toBe('');
  });

  it('rejects malformed wall-clock input', () => {
    expect(() => zonedInputToIso('')).toThrow();
  });
});

describe('formatting helpers', () => {
  it('formats dates in the college timezone', () => {
    // 2027-01-09T20:00Z is 2027-01-10 01:30 in Asia/Kolkata.
    expect(formatDate('2027-01-09T20:00:00.000Z', 'Asia/Kolkata')).toMatch(/10 Jan 2027/);
    expect(formatDateTime('2027-01-10T03:30:00.000Z', 'Asia/Kolkata')).toMatch(/10 Jan 2027/);
    expect(formatDateTime('2027-01-10T03:30:00.000Z', 'Asia/Kolkata')).toMatch(/9:00/);
    expect(formatTime('2027-01-10T03:30:00.000Z', 'Asia/Kolkata')).toMatch(/9:00/);
    expect(formatDateOnly('2027-01-10')).toMatch(/10 Jan 2027/);
    expect(formatDateTime(null)).toBe('—');
    expect(formatDate('garbage')).toBe('—');
  });

  it('formats bytes, durations and truncation', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MB');
    expect(formatDurationHours(8)).toBe('8 h');
    expect(formatDurationHours(24)).toBe('1 day');
    expect(formatDurationHours(36)).toBe('1 d 12 h');
    expect(formatDurationHours(null)).toBe('—');
    expect(truncate('abcdefghij', 5)).toBe('abcd…');
    expect(truncate(null)).toBe('');
  });
});

describe('attendance treatment rules', () => {
  it('allows no outcome for notify_only and restricts OD/excused outcomes', () => {
    expect(ALLOWED_ATTENDANCE_OUTCOMES.notify_only).toEqual([]);
    expect(ALLOWED_ATTENDANCE_OUTCOMES.od_eligible).toEqual(['od_marked', 'not_accepted']);
    expect(ALLOWED_ATTENDANCE_OUTCOMES.excused_absence).toEqual(['excused_absence', 'not_accepted']);
    expect(ATTENDANCE_TREATMENT_LABELS.notify_only).toBe('Notify only');
  });

  it('labels every request status', () => {
    expect(REQUEST_STATUS_LABELS.awaiting_dy_hod).toBe('Awaiting Deputy HoD');
    expect(REQUEST_STATUS_LABELS.approved).toBe('Approved');
  });
});


describe('URL normalization', () => {
  it('adds https:// when a user omits the scheme', () => {
    expect(normalizeHttpUrl('unstop.com/hackathons/abc')).toBe('https://unstop.com/hackathons/abc');
    expect(normalizeHttpUrl('  example.org  ')).toBe('https://example.org');
    expect(normalizeHttpUrl('http://example.com')).toBe('http://example.com');
    expect(normalizeHttpUrl('https://example.com?x=1')).toBe('https://example.com?x=1');
    expect(normalizeHttpUrl('')).toBe('');
    expect(normalizeHttpUrl('not a url')).toBe('not a url');
  });

  it('validates absolute http(s) URLs without whitespace', () => {
    expect(isValidHttpUrl('https://example.com')).toBe(true);
    expect(isValidHttpUrl('http://example.com/path?q=1')).toBe(true);
    expect(isValidHttpUrl('https://')).toBe(false);
    expect(isValidHttpUrl('not a url')).toBe(false);
    expect(isValidHttpUrl('ftp://example.com')).toBe(false);
  });
});
