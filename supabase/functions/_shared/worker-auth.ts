// Constant-time string comparison and worker endpoint authorisation.
// Kept dependency-free so it can be unit-tested outside Deno.

function charCodeAt(text: string, index: number): number {
  return index < text.length ? text.charCodeAt(index) : 0;
}

/** Compare two secrets without short-circuiting on the first differing byte. */
export function constantTimeEqual(a: string, b: string): boolean {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  let diff = a.length ^ b.length;
  const max = Math.max(a.length, b.length);
  for (let i = 0; i < max; i += 1) {
    diff |= charCodeAt(a, i) ^ charCodeAt(b, i);
  }
  return diff === 0;
}

export function extractBearerToken(authorizationHeader: string | null | undefined): string | null {
  if (!authorizationHeader) return null;
  const match = /^Bearer\s+(.+)$/i.exec(authorizationHeader.trim());
  return match ? match[1].trim() : null;
}

/**
 * Background worker endpoints (verify_jwt=false) accept either:
 *   * `x-cron-secret: <CRON_SECRET>` (used by pg_cron / pg_net / manual curl), or
 *   * `Authorization: Bearer <SUPABASE_SERVICE_ROLE_KEY>` (used by internal tooling).
 * Requests without a configured secret are always rejected.
 */
export function isAuthorizedWorker(input: {
  cronSecretHeader: string | null | undefined;
  authorizationHeader: string | null | undefined;
  expectedCronSecret: string | null | undefined;
  serviceRoleKey: string | null | undefined;
}): boolean {
  const expectedCron = input.expectedCronSecret ?? '';
  const serviceKey = input.serviceRoleKey ?? '';
  const headerCron = input.cronSecretHeader ?? '';
  if (expectedCron.length > 0 && headerCron.length > 0 && constantTimeEqual(headerCron, expectedCron)) {
    return true;
  }
  const bearer = extractBearerToken(input.authorizationHeader);
  if (serviceKey.length > 0 && bearer && constantTimeEqual(bearer, serviceKey)) {
    return true;
  }
  return false;
}
