// Orchestration for the analyze-evidence worker. All I/O is injected so the
// logic can be unit-tested without Supabase/Storage/AI providers.

import {
  base64FromBytes,
  sha256Hex,
  validateEvidenceBytes,
  type AllowedEvidenceMime,
} from './file-validation.ts';
import {
  buildFailedReview,
  createAiAdapter,
  type AdvisoryReview,
  type AiConfig,
  type RequestSummary,
} from './ai.ts';

export interface EvidenceRecordForAnalysis {
  id: string;
  request_id: string;
  student_id: string;
  storage_path: string;
  original_filename: string | null;
  declared_mime_type: string;
  size_bytes: number;
  upload_status: string;
  ai_status: string;
}

export interface EvidenceReviewInsert {
  evidence_id: string;
  request_id: string;
  provider: string;
  model: string;
  status: 'completed' | 'inconclusive' | 'failed';
  extracted_details: Record<string, unknown>;
  field_matches: unknown[];
  field_mismatches: unknown[];
  inconclusive_fields: unknown[];
  suspicious_signals: string[];
  image_analysis: Record<string, unknown>;
  manual_review_recommended: boolean;
  summary: string;
  error_message: string | null;
}

export interface EvidenceAnalysisDeps {
  evidence: EvidenceRecordForAnalysis;
  request: RequestSummary;
  latestReviewStatus?: string | null;
  /** Resolves `null` when the object does not exist; throws on transport errors. */
  downloadObject(storagePath: string): Promise<Uint8Array | null>;
  markStored(
    evidenceId: string,
    detectedMime: AllowedEvidenceMime,
    sha256: string,
    aiStatus: 'not_started' | 'pending',
  ): Promise<unknown>;
  markInvalid(evidenceId: string, reason: string): Promise<unknown>;
  insertReview(row: EvidenceReviewInsert): Promise<unknown>;
  updateAiStatus(evidenceId: string, status: 'completed' | 'inconclusive' | 'failed'): Promise<void>;
  aiEnabled: boolean;
  aiConfig: AiConfig;
  allowedMimes: string[];
  maxBytes: number;
}

export interface EvidenceAnalysisResponse {
  ok: boolean;
  httpStatus: number;
  body: Record<string, unknown>;
}

function failure(httpStatus: number, error: string, code?: string): EvidenceAnalysisResponse {
  return { ok: false, httpStatus, body: { error, ...(code ? { code } : {}) } };
}

function success(body: Record<string, unknown>): EvidenceAnalysisResponse {
  return { ok: true, httpStatus: 200, body: { ok: true, ...body } };
}

function reviewToInsert(evidence: EvidenceRecordForAnalysis, review: AdvisoryReview): EvidenceReviewInsert {
  return {
    evidence_id: evidence.id,
    request_id: evidence.request_id,
    provider: review.provider,
    model: review.model,
    status: review.status,
    extracted_details: review.extracted_details,
    field_matches: review.field_matches,
    field_mismatches: review.field_mismatches,
    inconclusive_fields: review.inconclusive_fields,
    suspicious_signals: review.suspicious_signals,
    image_analysis: review.image_analysis,
    manual_review_recommended: review.manual_review_recommended,
    summary: review.summary,
    error_message: review.error_message ?? null,
  };
}

/**
 * Layer 1: deterministic content validation (magic bytes, size, declared type).
 * Layer 2: optional advisory AI extraction through the configured provider adapter.
 * Layer 3: normalisation/cross-check against the request details, stored in
 *          `evidence_reviews` for human reviewers.
 *
 * AI is strictly advisory: a disabled, unconfigured or failing provider never
 * invalidates the upload and never affects the workflow decision.
 */
export async function runEvidenceAnalysis(deps: EvidenceAnalysisDeps): Promise<EvidenceAnalysisResponse> {
  const evidence = deps.evidence;

  if (evidence.upload_status === 'stored') {
    return success({
      evidence_id: evidence.id,
      upload_status: 'stored',
      ai_status: evidence.ai_status,
      review_status: deps.latestReviewStatus ?? null,
      already_processed: true,
    });
  }
  if (evidence.upload_status !== 'pending_upload') {
    return failure(
      409,
      `This upload can no longer be processed (current status: ${evidence.upload_status}).`,
      'UPLOAD_NOT_PENDING',
    );
  }

  let bytes: Uint8Array | null;
  try {
    bytes = await deps.downloadObject(evidence.storage_path);
  } catch (error) {
    // Transport/Storage failure: leave the pending row untouched so the student
    // can retry (or the stale-pending sweeper cleans it up).
    const message = error instanceof Error ? error.message : String(error);
    return failure(502, `Could not retrieve the uploaded file for verification: ${message.slice(0, 200)}`, 'STORAGE_ERROR');
  }
  if (!bytes) {
    const reason = 'The uploaded file was not found in storage. Please upload it again.';
    await deps.markInvalid(evidence.id, reason);
    return failure(422, reason, 'UPLOAD_MISSING');
  }

  const validation = validateEvidenceBytes({
    bytes,
    declaredMime: evidence.declared_mime_type,
    declaredSizeBytes: evidence.size_bytes,
    allowedMimes: deps.allowedMimes,
    maxBytes: deps.maxBytes,
  });
  if (!validation.ok) {
    await deps.markInvalid(evidence.id, validation.reason);
    return failure(422, validation.reason, 'INVALID_EVIDENCE');
  }
  const detectedMime = validation.detectedMime;
  const sha256 = await sha256Hex(bytes);

  const adapter = deps.aiEnabled ? createAiAdapter(deps.aiConfig) : null;
  if (!adapter) {
    await deps.markStored(evidence.id, detectedMime, sha256, 'not_started');
    return success({
      evidence_id: evidence.id,
      upload_status: 'stored',
      ai_status: 'not_started',
    });
  }

  // Store the validated upload first so a slow/failed AI call can never block
  // or invalidate it. ai_status stays `pending` until the review row is saved.
  await deps.markStored(evidence.id, detectedMime, sha256, 'pending');

  let review: AdvisoryReview;
  try {
    review = await adapter.analyze({
      fileName: evidence.original_filename ?? 'evidence',
      mimeType: detectedMime,
      base64: base64FromBytes(bytes),
      request: deps.request,
    });
  } catch (error) {
    review = buildFailedReview(adapter.name, adapter.model, error);
  }

  try {
    await deps.insertReview(reviewToInsert(evidence, review));
    await deps.updateAiStatus(evidence.id, review.status);
  } catch (error) {
    // The upload itself is valid and stored; only the advisory review failed to persist.
    const message = error instanceof Error ? error.message : String(error);
    try {
      await deps.updateAiStatus(evidence.id, 'failed');
    } catch {
      // leave ai_status as `pending`; the upload remains usable
    }
    return success({
      evidence_id: evidence.id,
      upload_status: 'stored',
      ai_status: 'failed',
      review_status: 'failed',
      warning: `The automated pre-check could not be saved: ${message.slice(0, 200)}`,
    });
  }

  return success({
    evidence_id: evidence.id,
    upload_status: 'stored',
    ai_status: review.status,
    review_status: review.status,
  });
}
