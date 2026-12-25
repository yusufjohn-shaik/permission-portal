// Layer 1 of the evidence pipeline: deterministic content validation.
// Never trust the browser-declared MIME type or filename extension: inspect the
// actual magic bytes and enforce the configured size/type policy.

export type AllowedEvidenceMime = 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf';

export type ValidationResult =
  | { ok: true; detectedMime: AllowedEvidenceMime; sizeBytes: number }
  | { ok: false; reason: string };

export const DEFAULT_ALLOWED_EVIDENCE_MIME_TYPES: AllowedEvidenceMime[] = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
];

function startsWith(bytes: Uint8Array, signature: number[], offset = 0): boolean {
  if (bytes.length < offset + signature.length) return false;
  for (let i = 0; i < signature.length; i += 1) {
    if (bytes[offset + i] !== signature[i]) return false;
  }
  return true;
}

function ascii(text: string): number[] {
  return [...text].map((ch) => ch.charCodeAt(0));
}

/** Detect one of the allowed document types from magic bytes only. */
export function detectMimeFromMagic(bytes: Uint8Array): AllowedEvidenceMime | null {
  if (bytes.length >= 3 && startsWith(bytes, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (bytes.length >= 8 && startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (bytes.length >= 12 && startsWith(bytes, ascii('RIFF')) && startsWith(bytes, ascii('WEBP'), 8)) return 'image/webp';
  if (bytes.length >= 5 && startsWith(bytes, ascii('%PDF-'))) return 'application/pdf';
  return null;
}

export function normalizeMime(mime: string | null | undefined): string {
  return String(mime ?? '').trim().toLowerCase();
}

export function validateEvidenceBytes(input: {
  bytes: Uint8Array;
  declaredMime: string | null | undefined;
  declaredSizeBytes?: number | null;
  allowedMimes: string[];
  maxBytes: number;
}): ValidationResult {
  const sizeBytes = input.bytes.byteLength;
  const declaredMime = normalizeMime(input.declaredMime);
  const allowed = input.allowedMimes.map((m) => normalizeMime(m));

  if (sizeBytes <= 0) return { ok: false, reason: 'The uploaded file is empty.' };
  if (!Number.isFinite(input.maxBytes) || input.maxBytes <= 0) {
    return { ok: false, reason: 'Upload size limit is not configured correctly.' };
  }
  if (sizeBytes > input.maxBytes) {
    return { ok: false, reason: `The uploaded file is larger than the allowed ${Math.round(input.maxBytes / 1024)} KB limit.` };
  }
  if (typeof input.declaredSizeBytes === 'number' && input.declaredSizeBytes > 0 && input.declaredSizeBytes !== sizeBytes) {
    return { ok: false, reason: 'The uploaded file size does not match the authorised upload.' };
  }
  if (!allowed.includes(declaredMime)) {
    return { ok: false, reason: `File type "${declaredMime || 'unknown'}" is not allowed.` };
  }

  const detectedMime = detectMimeFromMagic(input.bytes);
  if (!detectedMime) {
    return { ok: false, reason: 'The file content is not a valid JPEG, PNG, WebP or PDF document.' };
  }
  if (detectedMime !== declaredMime) {
    return { ok: false, reason: `The file content (${detectedMime}) does not match its declared type (${declaredMime}).` };
  }
  return { ok: true, detectedMime, sizeBytes };
}

function toHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) out += bytes[i].toString(16).padStart(2, '0');
  return out;
}

/** Lowercase SHA-256 hex digest, matching the `request_evidence.sha256` constraint. */
export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as unknown as BufferSource);
  return toHex(new Uint8Array(digest));
}

export function base64FromBytes(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function bytesFromBase64(base64: string): Uint8Array {
  const binary = atob(base64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}
