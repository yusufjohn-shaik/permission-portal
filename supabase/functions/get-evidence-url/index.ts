// get-evidence-url
// User-authenticated. Calls the user-scoped `get_evidence_access` RPC so the
// database makes the authorisation decision (owner, super admin, or scoped
// coordinator / Deputy HoD), then mints a short-lived signed download URL with
// the service-role client. URLs are never persisted and never public.

import {
  errorResponse,
  handlePreflight,
  HttpError,
  jsonResponse,
  readJsonBody,
  toErrorResponse,
} from '../_shared/http.ts';
import { createServiceClient, EVIDENCE_BUCKET, isUuid, requireUser } from '../_shared/supabase.ts';

const SIGNED_URL_TTL_SECONDS = 120;

interface EvidenceAccess {
  evidence_id: string;
  storage_path: string;
  mime_type: string;
  original_filename: string | null;
  size_bytes: number;
}

Deno.serve(async (request) => {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;
  try {
    if (request.method !== 'POST') return errorResponse('Method not allowed.', 405, 'METHOD_NOT_ALLOWED');

    const { userClient } = await requireUser(request);
    const body = await readJsonBody(request);
    const evidenceId = body.evidence_id;
    if (!isUuid(evidenceId)) return errorResponse('A valid evidence_id is required.', 400, 'INVALID_EVIDENCE_ID');

    const { data, error } = await userClient.rpc('get_evidence_access', { p_evidence_id: evidenceId });
    if (error) {
      const message = error.message || 'You are not authorised to access this evidence.';
      const denied = /not authoris|not found|permission denied|row-level security/i.test(message) || error.code === '42501';
      return errorResponse(
        denied ? 'You are not authorised to access this evidence.' : message,
        denied ? 403 : 400,
        denied ? 'FORBIDDEN' : 'ACCESS_DENIED',
      );
    }
    if (!data) return errorResponse('Evidence not found.', 404, 'EVIDENCE_NOT_FOUND');
    const access = data as EvidenceAccess;
    if (!access.storage_path || access.storage_path.startsWith('deleted/')) {
      return errorResponse('This evidence has been deleted.', 410, 'EVIDENCE_DELETED');
    }

    const service = createServiceClient();
    const { data: signed, error: signError } = await service.storage
      .from(EVIDENCE_BUCKET)
      .createSignedUrl(access.storage_path, SIGNED_URL_TTL_SECONDS);
    if (signError || !signed?.signedUrl) {
      console.error('get-evidence-url: sign failed', signError?.message);
      throw new HttpError('Could not generate a secure link for this evidence.', 502, 'SIGN_FAILED');
    }

    return jsonResponse({
      url: signed.signedUrl,
      expires_in: SIGNED_URL_TTL_SECONDS,
      filename: access.original_filename ?? 'evidence',
      mime_type: access.mime_type,
    });
  } catch (error) {
    return toErrorResponse(error);
  }
});
