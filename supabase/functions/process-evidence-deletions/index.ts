// process-evidence-deletions
// Background worker (verify_jwt=false). Authenticated by `x-cron-secret` or a
// service-role bearer token. Claims due deletion jobs, removes the private
// storage object, and marks the job completed (or failed with retry backoff).
// Removing an object that is already missing counts as success.

import {
  errorResponse,
  handlePreflight,
  jsonResponse,
  toErrorResponse,
} from '../_shared/http.ts';
import { createServiceClient, EVIDENCE_BUCKET } from '../_shared/supabase.ts';
import { isAuthorizedWorker } from '../_shared/worker-auth.ts';
import {
  processDeletionBatch,
  type ClaimedDeletionJob,
  type DeletionProcessorDeps,
} from '../_shared/deletion-processor.ts';

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;

function authorized(request: Request): boolean {
  return isAuthorizedWorker({
    cronSecretHeader: request.headers.get('x-cron-secret'),
    authorizationHeader: request.headers.get('authorization'),
    expectedCronSecret: Deno.env.get('CRON_SECRET'),
    serviceRoleKey: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),
  });
}

function isMissingStorageError(error: unknown): boolean {
  const anyErr = error as Record<string, unknown> | null;
  if (!anyErr) return false;
  const message = typeof anyErr.message === 'string' ? anyErr.message : '';
  const status = String(anyErr.statusCode ?? anyErr.status ?? '');
  return /not[\s_-]?found/i.test(message) || status === '404' || anyErr.error === 'not_found';
}

async function readLimit(request: Request): Promise<number> {
  try {
    const text = await request.text();
    if (!text.trim()) return DEFAULT_LIMIT;
    const parsed = JSON.parse(text) as Record<string, unknown>;
    const raw = typeof parsed.limit === 'number' ? parsed.limit : Number(parsed.limit);
    if (Number.isFinite(raw) && raw >= 1) return Math.min(MAX_LIMIT, Math.floor(raw));
  } catch {
    // ignore malformed/empty bodies and use the default
  }
  return DEFAULT_LIMIT;
}

Deno.serve(async (request) => {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;
  try {
    if (request.method !== 'POST') return errorResponse('Method not allowed.', 405, 'METHOD_NOT_ALLOWED');
    if (!authorized(request)) return errorResponse('Unauthorized worker request.', 401, 'UNAUTHORIZED');

    const limit = await readLimit(request);
    const service = createServiceClient();

    const deps: DeletionProcessorDeps = {
      limit,
      async claim(batchLimit: number): Promise<ClaimedDeletionJob[]> {
        const { data, error } = await service.rpc('claim_evidence_deletion_jobs', { p_limit: batchLimit });
        if (error) throw new Error(error.message);
        return (data ?? []) as ClaimedDeletionJob[];
      },
      async removeObject(storagePath: string) {
        if (!storagePath || storagePath.startsWith('deleted/')) return;
        const { error } = await service.storage.from(EVIDENCE_BUCKET).remove([storagePath]);
        // Missing objects are already deleted: treat as success.
        if (error && !isMissingStorageError(error)) throw new Error(error.message || 'Storage removal failed');
      },
      async complete(jobId: string) {
        const { error } = await service.rpc('complete_evidence_deletion', { p_job_id: jobId });
        if (error) throw new Error(error.message);
      },
      async fail(jobId: string, message: string) {
        const { error } = await service.rpc('fail_evidence_deletion', {
          p_job_id: jobId,
          p_error: message,
        });
        if (error) throw new Error(error.message);
      },
    };

    const result = await processDeletionBatch(deps);
    return jsonResponse({ ok: true, ...result });
  } catch (error) {
    return toErrorResponse(error);
  }
});
