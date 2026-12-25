// analyze-evidence
// User-authenticated (owner only). After the browser uploads directly to the
// signed URL, this function:
//   1. downloads the object with the service-role client,
//   2. validates actual bytes (magic numbers, size, declared type) and hashes it,
//   3. marks the row stored (or invalid + queues cleanup),
//   4. runs the optional advisory AI pre-check and stores the review row.
// It never makes or changes an approval/attendance decision.

import {
  errorResponse,
  handlePreflight,
  HttpError,
  jsonResponse,
  readJsonBody,
  toErrorResponse,
} from '../_shared/http.ts';
import {
  createServiceClient,
  EVIDENCE_BUCKET,
  isUuid,
  requireUser,
} from '../_shared/supabase.ts';
import {
  DEFAULT_ALLOWED_EVIDENCE_MIME_TYPES,
} from '../_shared/file-validation.ts';
import {
  runEvidenceAnalysis,
  type EvidenceAnalysisDeps,
  type EvidenceRecordForAnalysis,
  type EvidenceReviewInsert,
} from '../_shared/evidence-analysis.ts';
import type { AiConfig, RequestSummary } from '../_shared/ai.ts';

function parseAllowedMimes(value: unknown): string[] {
  if (Array.isArray(value)) {
    const list = value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
    if (list.length > 0) return list;
  }
  return DEFAULT_ALLOWED_EVIDENCE_MIME_TYPES;
}

function parsePositiveNumber(value: unknown, fallback: number): number {
  const n = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : Number.NaN;
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function parseBoolean(value: unknown, fallback: boolean): boolean {
  if (typeof value === 'boolean') return value;
  if (value === 'true') return true;
  if (value === 'false') return false;
  return fallback;
}

function isMissingStorageError(error: unknown): boolean {
  const anyErr = error as Record<string, unknown> | null;
  if (!anyErr) return false;
  const message = typeof anyErr.message === 'string' ? anyErr.message : '';
  const status = String(anyErr.statusCode ?? anyErr.status ?? '');
  return /not[\s_-]?found/i.test(message) || status === '404' || anyErr.error === 'not_found';
}

Deno.serve(async (request) => {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;
  try {
    if (request.method !== 'POST') return errorResponse('Method not allowed.', 405, 'METHOD_NOT_ALLOWED');

    const { user, userClient } = await requireUser(request);
    const body = await readJsonBody(request);
    const evidenceId = body.evidence_id;
    if (!isUuid(evidenceId)) return errorResponse('A valid evidence_id is required.', 400, 'INVALID_EVIDENCE_ID');

    // RLS-scoped read: only an active owner of the evidence row sees it.
    const { data: own, error: ownError } = await userClient
      .from('request_evidence')
      .select('id, student_id')
      .eq('id', evidenceId)
      .maybeSingle();
    if (ownError) throw new HttpError(ownError.message, 500, 'DB_ERROR');
    if (!own) return errorResponse('Upload not found.', 404, 'EVIDENCE_NOT_FOUND');
    if (own.student_id !== user.id) {
      return errorResponse('Only the student who owns this request can finalise an upload.', 403, 'FORBIDDEN');
    }

    const service = createServiceClient();

    const { data: evidenceRow, error: evidenceError } = await service
      .from('request_evidence')
      .select(
        'id, request_id, student_id, storage_path, original_filename, declared_mime_type, size_bytes, upload_status, ai_status',
      )
      .eq('id', evidenceId)
      .maybeSingle();
    if (evidenceError) throw new HttpError(evidenceError.message, 500, 'DB_ERROR');
    if (!evidenceRow) return errorResponse('Upload not found.', 404, 'EVIDENCE_NOT_FOUND');
    const evidence = evidenceRow as EvidenceRecordForAnalysis;

    const { data: requestRow, error: requestError } = await service
      .from('permission_requests')
      .select(
        'id, title, reason, organizer, event_name, venue, event_start_date, event_end_date, permission_start, permission_end, custom_fields, permission_types(name, code)',
      )
      .eq('id', evidence.request_id)
      .maybeSingle();
    if (requestError) throw new HttpError(requestError.message, 500, 'DB_ERROR');
    if (!requestRow) return errorResponse('The request for this upload no longer exists.', 404, 'REQUEST_NOT_FOUND');

    const ptRaw = (requestRow as Record<string, unknown>).permission_types;
    const pt = (Array.isArray(ptRaw) ? ptRaw[0] : ptRaw) as { name?: string; code?: string } | null | undefined;
    const customFieldsRaw = (requestRow as Record<string, unknown>).custom_fields;
    const requestSummary: RequestSummary = {
      title: String(requestRow.title ?? ''),
      categoryName: pt?.name ?? '',
      categoryCode: pt?.code ?? '',
      organizer: requestRow.organizer ?? null,
      eventName: requestRow.event_name ?? null,
      venue: requestRow.venue ?? null,
      eventStartDate: requestRow.event_start_date ?? null,
      eventEndDate: requestRow.event_end_date ?? null,
      permissionStart: requestRow.permission_start ?? null,
      permissionEnd: requestRow.permission_end ?? null,
      reason: requestRow.reason ?? null,
      customFields:
        customFieldsRaw && typeof customFieldsRaw === 'object' && !Array.isArray(customFieldsRaw)
          ? (customFieldsRaw as Record<string, unknown>)
          : {},
    };

    let latestReviewStatus: string | null = null;
    if (evidence.upload_status === 'stored') {
      const { data: latestReview } = await service
        .from('evidence_reviews')
        .select('status')
        .eq('evidence_id', evidence.id)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      latestReviewStatus = latestReview?.status ?? null;
    }

    const { data: settingRows } = await service
      .from('app_settings')
      .select('key, value')
      .in('key', ['ai_analysis_enabled', 'allowed_evidence_mime_types', 'max_upload_size_bytes']);
    const settings = new Map<string, unknown>();
    for (const row of (settingRows ?? []) as Array<{ key: string; value: unknown }>) {
      settings.set(row.key, row.value);
    }
    const allowedMimes = parseAllowedMimes(settings.get('allowed_evidence_mime_types'));
    const maxBytes = parsePositiveNumber(settings.get('max_upload_size_bytes'), 5 * 1024 * 1024);
    const aiEnabled = parseBoolean(settings.get('ai_analysis_enabled'), true);

    const aiConfig: AiConfig = {
      provider: Deno.env.get('AI_PROVIDER') ?? null,
      openaiApiKey: Deno.env.get('OPENAI_API_KEY') ?? null,
      openaiModel: Deno.env.get('OPENAI_MODEL') ?? null,
      openaiBaseUrl: Deno.env.get('OPENAI_BASE_URL') ?? null,
      geminiApiKey: Deno.env.get('GEMINI_API_KEY') ?? null,
      geminiModel: Deno.env.get('GEMINI_MODEL') ?? null,
      geminiBaseUrl: Deno.env.get('GEMINI_BASE_URL') ?? null,
    };

    const deps: EvidenceAnalysisDeps = {
      evidence,
      request: requestSummary,
      latestReviewStatus,
      allowedMimes,
      maxBytes,
      aiEnabled,
      aiConfig,
      async downloadObject(storagePath: string): Promise<Uint8Array | null> {
        const { data, error } = await service.storage.from(EVIDENCE_BUCKET).download(storagePath);
        if (error) {
          if (isMissingStorageError(error)) return null;
          throw new Error(error.message || 'Storage download failed');
        }
        if (!data) return null;
        return new Uint8Array(await data.arrayBuffer());
      },
      async markStored(id, detectedMime, sha256, aiStatus) {
        const { error } = await service.rpc('worker_mark_evidence_stored', {
          p_evidence_id: id,
          p_detected_mime: detectedMime,
          p_sha256: sha256,
          p_ai_status: aiStatus,
        });
        if (error) throw new Error(error.message);
      },
      async markInvalid(id, reason) {
        const { error } = await service.rpc('worker_mark_evidence_invalid', {
          p_evidence_id: id,
          p_reason: reason,
        });
        if (error) throw new Error(error.message);
      },
      async insertReview(row: EvidenceReviewInsert) {
        const { error } = await service.from('evidence_reviews').insert(row);
        if (error) throw new Error(error.message);
      },
      async updateAiStatus(id, status) {
        const { error } = await service.from('request_evidence').update({ ai_status: status }).eq('id', id);
        if (error) throw new Error(error.message);
      },
    };

    const outcome = await runEvidenceAnalysis(deps);
    return jsonResponse(outcome.body, outcome.httpStatus);
  } catch (error) {
    return toErrorResponse(error);
  }
});
