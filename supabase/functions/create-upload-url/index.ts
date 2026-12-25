// create-upload-url
// User-authenticated. Verifies the caller owns the pending evidence row (via
// RLS), then mints a short-lived signed upload token for that row's
// server-generated storage path. The browser never chooses the path or bucket.

import {
  errorResponse,
  handlePreflight,
  HttpError,
  jsonResponse,
  readJsonBody,
  toErrorResponse,
} from '../_shared/http.ts';
import { createServiceClient, EVIDENCE_BUCKET, isUuid, requireUser } from '../_shared/supabase.ts';

Deno.serve(async (request) => {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;
  try {
    if (request.method !== 'POST') return errorResponse('Method not allowed.', 405, 'METHOD_NOT_ALLOWED');

    const { user, userClient } = await requireUser(request);
    const body = await readJsonBody(request);
    const evidenceId = body.evidence_id;
    if (!isUuid(evidenceId)) return errorResponse('A valid evidence_id is required.', 400, 'INVALID_EVIDENCE_ID');

    // RLS policy only returns the row when the caller is the active student owner.
    const { data: own, error: ownError } = await userClient
      .from('request_evidence')
      .select('id, student_id, storage_path, upload_status')
      .eq('id', evidenceId)
      .maybeSingle();
    if (ownError) throw new HttpError(ownError.message, 500, 'DB_ERROR');
    if (!own || own.student_id !== user.id) {
      return errorResponse('Evidence upload not found for your account.', 404, 'EVIDENCE_NOT_FOUND');
    }
    if (own.upload_status !== 'pending_upload') {
      return errorResponse('This upload has already been completed or cancelled.', 409, 'UPLOAD_NOT_PENDING');
    }

    const service = createServiceClient();
    const { data: signed, error: signError } = await service.storage
      .from(EVIDENCE_BUCKET)
      .createSignedUploadUrl(own.storage_path);
    if (signError || !signed) {
      throw new HttpError(signError?.message ?? 'Could not create an upload URL.', 500, 'SIGN_FAILED');
    }

    return jsonResponse({
      path: signed.path ?? own.storage_path,
      token: signed.token,
    });
  } catch (error) {
    return toErrorResponse(error);
  }
});
