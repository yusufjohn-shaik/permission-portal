import { describe, expect, it, vi } from 'vitest';
import {
  runEvidenceAnalysis,
  type EvidenceAnalysisDeps,
  type EvidenceRecordForAnalysis,
  type EvidenceReviewInsert,
} from '../../supabase/functions/_shared/evidence-analysis.ts';
import { sha256Hex } from '../../supabase/functions/_shared/file-validation.ts';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);

const requestSummary = {
  title: 'Hackathon',
  categoryName: 'Hackathon',
  categoryCode: 'hackathon',
  organizer: null,
  eventName: null,
  venue: null,
  eventStartDate: null,
  eventEndDate: null,
  permissionStart: null,
  permissionEnd: null,
  reason: 'reason',
  customFields: {},
};

function makeEvidence(overrides: Partial<EvidenceRecordForAnalysis> = {}): EvidenceRecordForAnalysis {
  return {
    id: 'ev-1',
    request_id: 'req-1',
    student_id: 'stu-1',
    storage_path: 'stu-1/req-1/file.png',
    original_filename: 'certificate.png',
    declared_mime_type: 'image/png',
    size_bytes: PNG.byteLength,
    upload_status: 'pending_upload',
    ai_status: 'not_started',
    ...overrides,
  };
}

function makeDeps(overrides: Partial<EvidenceAnalysisDeps> = {}) {
  const calls = {
    markStored: vi.fn(async (..._args: unknown[]) => undefined),
    markInvalid: vi.fn(async (..._args: unknown[]) => undefined),
    insertReview: vi.fn(async (_row: EvidenceReviewInsert) => undefined),
    updateAiStatus: vi.fn(async (_id: string, _status: string) => undefined),
    downloadObject: vi.fn(async (_path: string): Promise<Uint8Array | null> => PNG),
  };
  const deps: EvidenceAnalysisDeps = {
    evidence: makeEvidence(),
    request: requestSummary,
    latestReviewStatus: null,
    downloadObject: calls.downloadObject,
    markStored: calls.markStored,
    markInvalid: calls.markInvalid,
    insertReview: calls.insertReview,
    updateAiStatus: calls.updateAiStatus,
    aiEnabled: false,
    aiConfig: { provider: 'none' },
    allowedMimes: ['image/png', 'image/jpeg', 'application/pdf'],
    maxBytes: 1024 * 1024,
    ...overrides,
  };
  return { deps, calls };
}

const validAiReview = JSON.stringify({
  summary: 'Matches the request.',
  inconclusive: false,
  manual_review_recommended: false,
  extracted_details: { document_type: 'certificate', names: ['Asha'] },
  field_matches: [{ field: 'title', request_value: 'Hackathon', evidence_value: 'Hackathon' }],
  field_mismatches: [],
  inconclusive_fields: [],
  suspicious_signals: [],
  image_analysis: { readable: true, document_like: true, notes: '' },
});

describe('runEvidenceAnalysis', () => {
  it('validates a good upload, hashes it and marks it stored when AI is disabled', async () => {
    const { deps, calls } = makeDeps();
    const outcome = await runEvidenceAnalysis(deps);
    expect(outcome.httpStatus).toBe(200);
    expect(outcome.body).toMatchObject({ ok: true, evidence_id: 'ev-1', upload_status: 'stored', ai_status: 'not_started' });
    expect(calls.markStored).toHaveBeenCalledWith('ev-1', 'image/png', await sha256Hex(PNG), 'not_started');
    expect(calls.insertReview).not.toHaveBeenCalled();
    expect(calls.markInvalid).not.toHaveBeenCalled();
  });

  it('marks mismatched content invalid and returns 422', async () => {
    const { deps, calls } = makeDeps({
      evidence: makeEvidence({ declared_mime_type: 'image/png', size_bytes: JPEG.byteLength }),
      downloadObject: vi.fn(async () => JPEG),
    });
    const outcome = await runEvidenceAnalysis(deps);
    expect(outcome).toMatchObject({ ok: false, httpStatus: 422 });
    expect(String(outcome.body.error)).toMatch(/does not match its declared type/);
    expect(calls.markInvalid).toHaveBeenCalledWith('ev-1', expect.stringMatching(/does not match/));
    expect(calls.markStored).not.toHaveBeenCalled();
  });

  it('marks the upload invalid when the object is missing from storage', async () => {
    const { deps, calls } = makeDeps({ downloadObject: vi.fn(async () => null) });
    const outcome = await runEvidenceAnalysis(deps);
    expect(outcome.ok).toBe(false);
    expect(outcome.httpStatus).toBe(422);
    expect(calls.markInvalid).toHaveBeenCalledWith('ev-1', expect.stringMatching(/not found in storage/i));
  });

  it('returns 502 without invalidating when storage has a transport failure', async () => {
    const { deps, calls } = makeDeps({
      downloadObject: vi.fn(async () => {
        throw new Error('socket hang up');
      }),
    });
    const outcome = await runEvidenceAnalysis(deps);
    expect(outcome.ok).toBe(false);
    expect(outcome.httpStatus).toBe(502);
    expect(calls.markInvalid).not.toHaveBeenCalled();
    expect(calls.markStored).not.toHaveBeenCalled();
  });

  it('treats AI enabled without provider credentials as disabled', async () => {
    const { deps, calls } = makeDeps({ aiEnabled: true, aiConfig: { provider: 'openai', openaiApiKey: '' } });
    const outcome = await runEvidenceAnalysis(deps);
    expect(outcome.httpStatus).toBe(200);
    expect(outcome.body.ai_status).toBe('not_started');
    expect(calls.markStored).toHaveBeenCalledWith('ev-1', 'image/png', expect.any(String), 'not_started');
  });

  it('runs AI, stores the advisory review and returns its status', async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(JSON.stringify({ choices: [{ message: { content: validAiReview } }] }), { status: 200 }),
    );
    const { deps, calls } = makeDeps({
      aiEnabled: true,
      aiConfig: { provider: 'openai', openaiApiKey: 'k', fetchImpl: fetchImpl as unknown as typeof fetch },
    });
    const outcome = await runEvidenceAnalysis(deps);
    expect(outcome.httpStatus).toBe(200);
    expect(outcome.body).toMatchObject({ ok: true, upload_status: 'stored', ai_status: 'completed', review_status: 'completed' });
    expect(calls.markStored).toHaveBeenCalledWith('ev-1', 'image/png', await sha256Hex(PNG), 'pending');
    expect(calls.insertReview).toHaveBeenCalledTimes(1);
    const row = calls.insertReview.mock.calls[0][0];
    expect(row).toMatchObject({
      evidence_id: 'ev-1',
      request_id: 'req-1',
      provider: 'openai',
      status: 'completed',
      manual_review_recommended: false,
    });
    expect(calls.updateAiStatus).toHaveBeenCalledWith('ev-1', 'completed');
  });

  it('records a failed advisory review but still succeeds the upload when the provider errors', async () => {
    const fetchImpl = vi.fn(async () => new Response('provider down', { status: 503 }));
    const { deps, calls } = makeDeps({
      aiEnabled: true,
      aiConfig: { provider: 'gemini', geminiApiKey: 'k', fetchImpl: fetchImpl as unknown as typeof fetch },
    });
    const outcome = await runEvidenceAnalysis(deps);
    expect(outcome.httpStatus).toBe(200);
    expect(outcome.body).toMatchObject({ ok: true, upload_status: 'stored', ai_status: 'failed', review_status: 'failed' });
    const row = calls.insertReview.mock.calls[0][0];
    expect(row.status).toBe('failed');
    expect(row.error_message).toMatch(/HTTP 503/);
    expect(row.manual_review_recommended).toBe(true);
    expect(calls.updateAiStatus).toHaveBeenCalledWith('ev-1', 'failed');
  });

  it('keeps the upload stored and reports a warning when saving the review fails', async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(JSON.stringify({ choices: [{ message: { content: validAiReview } }] }), { status: 200 }),
    );
    const { deps, calls } = makeDeps({
      aiEnabled: true,
      aiConfig: { provider: 'openai', openaiApiKey: 'k', fetchImpl: fetchImpl as unknown as typeof fetch },
    });
    calls.insertReview.mockRejectedValueOnce(new Error('db write failed'));
    const outcome = await runEvidenceAnalysis(deps);
    expect(outcome.httpStatus).toBe(200);
    expect(outcome.body).toMatchObject({ ok: true, upload_status: 'stored', ai_status: 'failed', review_status: 'failed' });
    expect(String(outcome.body.warning)).toMatch(/db write failed/);
    expect(calls.updateAiStatus).toHaveBeenCalledWith('ev-1', 'failed');
  });

  it('is idempotent for an already stored upload', async () => {
    const { deps, calls } = makeDeps({
      evidence: makeEvidence({ upload_status: 'stored', ai_status: 'completed' }),
      latestReviewStatus: 'inconclusive',
    });
    const outcome = await runEvidenceAnalysis(deps);
    expect(outcome.httpStatus).toBe(200);
    expect(outcome.body).toMatchObject({
      ok: true,
      upload_status: 'stored',
      ai_status: 'completed',
      review_status: 'inconclusive',
      already_processed: true,
    });
    expect(calls.downloadObject).not.toHaveBeenCalled();
    expect(calls.markStored).not.toHaveBeenCalled();
  });

  it('rejects uploads that are no longer pending', async () => {
    for (const status of ['invalid', 'deletion_queued', 'deleted']) {
      const { deps, calls } = makeDeps({ evidence: makeEvidence({ upload_status: status }) });
      const outcome = await runEvidenceAnalysis(deps);
      expect(outcome.ok).toBe(false);
      expect(outcome.httpStatus).toBe(409);
      expect(calls.downloadObject).not.toHaveBeenCalled();
    }
  });
});
