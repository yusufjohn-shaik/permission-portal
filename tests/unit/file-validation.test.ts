import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ALLOWED_EVIDENCE_MIME_TYPES,
  base64FromBytes,
  bytesFromBase64,
  detectMimeFromMagic,
  sha256Hex,
  validateEvidenceBytes,
} from '../../supabase/functions/_shared/file-validation.ts';

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
const WEBP = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20,
]);
const PDF = new Uint8Array([...'%PDF-1.7\n'].map((c) => c.charCodeAt(0)));
const TEXT = new Uint8Array([...'hello world'].map((c) => c.charCodeAt(0)));

describe('detectMimeFromMagic', () => {
  it('detects JPEG, PNG, WebP and PDF from magic bytes', () => {
    expect(detectMimeFromMagic(JPEG)).toBe('image/jpeg');
    expect(detectMimeFromMagic(PNG)).toBe('image/png');
    expect(detectMimeFromMagic(WEBP)).toBe('image/webp');
    expect(detectMimeFromMagic(PDF)).toBe('application/pdf');
  });

  it('returns null for plain text and empty input', () => {
    expect(detectMimeFromMagic(TEXT)).toBeNull();
    expect(detectMimeFromMagic(new Uint8Array())).toBeNull();
  });

  it('does not confuse RIFF/WAVE with WebP', () => {
    const wave = new Uint8Array([
      0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x41, 0x56, 0x45, 0x66, 0x6d, 0x74, 0x20,
    ]);
    expect(detectMimeFromMagic(wave)).toBeNull();
  });
});

describe('validateEvidenceBytes', () => {
  const base = { allowedMimes: DEFAULT_ALLOWED_EVIDENCE_MIME_TYPES, maxBytes: 1024 };

  it('accepts a valid file whose bytes match its declared type', () => {
    const result = validateEvidenceBytes({ ...base, bytes: PNG, declaredMime: 'image/png' });
    expect(result).toEqual({ ok: true, detectedMime: 'image/png', sizeBytes: PNG.byteLength });
  });

  it('rejects a file whose actual bytes differ from the declared type', () => {
    const result = validateEvidenceBytes({ ...base, bytes: JPEG, declaredMime: 'image/png' });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toMatch(/does not match its declared type/);
  });

  it('rejects disallowed or undeclared MIME types', () => {
    const gif = validateEvidenceBytes({ ...base, bytes: PNG, declaredMime: 'image/gif' });
    expect(gif.ok).toBe(false);
    const empty = validateEvidenceBytes({ ...base, bytes: PNG, declaredMime: '' });
    expect(empty.ok).toBe(false);
  });

  it('rejects files that are not a supported document type', () => {
    const result = validateEvidenceBytes({ ...base, bytes: TEXT, declaredMime: 'image/jpeg' });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toMatch(/not a valid JPEG, PNG, WebP or PDF/);
  });

  it('enforces empty, size limit and declared size checks', () => {
    expect(validateEvidenceBytes({ ...base, bytes: new Uint8Array(), declaredMime: 'application/pdf' }).ok).toBe(false);
    const tooBig = validateEvidenceBytes({ ...base, maxBytes: 4, bytes: PNG, declaredMime: 'image/png' });
    expect(tooBig.ok).toBe(false);
    const mismatch = validateEvidenceBytes({ ...base, bytes: PNG, declaredMime: 'image/png', declaredSizeBytes: 999 });
    expect(mismatch.ok).toBe(false);
    if (!mismatch.ok) expect(mismatch.reason).toMatch(/size does not match/);
    const badLimit = validateEvidenceBytes({ ...base, maxBytes: 0, bytes: PNG, declaredMime: 'image/png' });
    expect(badLimit.ok).toBe(false);
  });

  it('honours a narrowed allowed MIME list from settings', () => {
    const result = validateEvidenceBytes({
      bytes: PNG,
      declaredMime: 'image/png',
      allowedMimes: ['application/pdf'],
      maxBytes: 1024,
    });
    expect(result.ok).toBe(false);
  });
});

describe('hashing and base64', () => {
  it('computes the known SHA-256 vector for "abc"', async () => {
    const abc = new TextEncoder().encode('abc');
    expect(await sha256Hex(abc)).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it('round-trips bytes through base64', () => {
    const bytes = new Uint8Array([0, 1, 2, 250, 251, 252, 253, 254, 255]);
    expect(Array.from(bytesFromBase64(base64FromBytes(bytes)))).toEqual(Array.from(bytes));
  });
});
