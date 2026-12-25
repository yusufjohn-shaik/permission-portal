// Layer 2 + 3 of the evidence pipeline: replaceable server-side AI adapter and
// advisory review normalisation.
//
//   Layer 1  file-validation.ts  -> magic bytes, size, type (deterministic)
//   Layer 2  provider adapter    -> vision/PDF model extracts visible details
//   Layer 3  normaliseAiReview   -> compares them with the request and builds
//                                   an advisory-only row for human reviewers
//
// Security / safety rules enforced here:
//   * API keys live only in Edge Function secrets and are never logged or returned.
//   * The prompt forbids authenticity/forgery verdicts; output is labelled advisory.
//   * Provider/network/parse failures become a `failed` review row; they never
//     invalidate the upload or influence the workflow decision automatically.
//   * `AI_PROVIDER=none` (or a missing key) disables analysis entirely.

import type { AllowedEvidenceMime } from './file-validation.ts';

export interface RequestSummary {
  title: string;
  categoryName: string;
  categoryCode: string;
  organizer: string | null;
  eventName: string | null;
  venue: string | null;
  eventStartDate: string | null;
  eventEndDate: string | null;
  permissionStart: string | null;
  permissionEnd: string | null;
  reason: string | null;
  customFields: Record<string, unknown>;
}

export interface AiAnalysisInput {
  fileName: string;
  mimeType: AllowedEvidenceMime;
  base64: string;
  request: RequestSummary;
}

export type AiReviewStatus = 'completed' | 'inconclusive' | 'failed';

/** Normalised, storage-ready advisory review (ids are added by the caller). */
export interface AdvisoryReview {
  provider: string;
  model: string;
  status: AiReviewStatus;
  extracted_details: Record<string, unknown>;
  field_matches: unknown[];
  field_mismatches: unknown[];
  inconclusive_fields: unknown[];
  suspicious_signals: string[];
  image_analysis: Record<string, unknown>;
  manual_review_recommended: boolean;
  summary: string;
  error_message?: string | null;
}

export interface AiProviderAdapter {
  name: string;
  model: string;
  analyze(input: AiAnalysisInput): Promise<AdvisoryReview>;
}

export interface AiConfig {
  provider?: string | null;
  openaiApiKey?: string | null;
  openaiModel?: string | null;
  openaiBaseUrl?: string | null;
  geminiApiKey?: string | null;
  geminiModel?: string | null;
  geminiBaseUrl?: string | null;
  fetchImpl?: typeof fetch;
}

export const AI_SYSTEM_PROMPT = [
  'You are a careful assistant that pre-checks supporting documents attached to college permission requests.',
  'You must describe only what is visible in the document and compare it with the request details supplied by the student.',
  'You MUST NOT decide or claim whether a document is authentic, forged, genuine, fake, altered or fraudulent. Do not give an overall approve/reject verdict.',
  'Never invent details that are not visible. When something is unreadable, missing or ambiguous, add it to inconclusive_fields and set "inconclusive": true.',
  'If anything looks inconsistent, list it under field_mismatches or suspicious_signals for a human to verify. You are an advisory pre-check only.',
  'Respond with valid JSON only (no markdown) using exactly this shape:',
  '{',
  '  "summary": string,',
  '  "inconclusive": boolean,',
  '  "manual_review_recommended": boolean,',
  '  "extracted_details": { "document_type": string, "names": string[], "organizations": string[], "event_or_purpose": string, "dates": string[], "reference_ids": string[], "other": string },',
  '  "field_matches": [{ "field": string, "request_value": string, "evidence_value": string, "note": string }],',
  '  "field_mismatches": [{ "field": string, "request_value": string, "evidence_value": string, "note": string }],',
  '  "inconclusive_fields": [{ "field": string, "note": string }],',
  '  "suspicious_signals": string[],',
  '  "image_analysis": { "readable": boolean, "document_like": boolean, "notes": string }',
  '}',
].join('\n');

function safeJson(value: unknown): string {
  try {
    return JSON.stringify(value ?? {}, null, 2);
  } catch {
    return '{}';
  }
}

export function buildEvidencePrompt(input: AiAnalysisInput): string {
  return [
    'Pre-check this supporting document for the following permission request.',
    '',
    'Declared file name: ' + (input.fileName || 'evidence'),
    'Declared MIME type: ' + input.mimeType,
    '',
    'Request details (student-supplied, compare the document against these):',
    safeJson({
      title: input.request.title,
      category: input.request.categoryName,
      organizer: input.request.organizer,
      event_name: input.request.eventName,
      venue: input.request.venue,
      event_start_date: input.request.eventStartDate,
      event_end_date: input.request.eventEndDate,
      permission_start: input.request.permissionStart,
      permission_end: input.request.permissionEnd,
      reason: input.request.reason,
      custom_fields: input.request.customFields,
    }),
    '',
    'Extract the visible details from the document, then fill field_matches, field_mismatches and inconclusive_fields relative to the request details above.',
    'Remember: no authenticity, forgery or approval verdicts. Return JSON only.',
  ].join('\n');
}

// ---------------------------------------------------------------------------
// Parsing / normalisation
// ---------------------------------------------------------------------------

/** Parse a JSON object from model text, tolerating ```json fences or surrounding prose. */
export function extractJsonObject(text: string): Record<string, unknown> | null {
  if (typeof text !== 'string') return null;
  let cleaned = text.trim();
  if (!cleaned) return null;
  cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  const direct = tryParseObject(cleaned);
  if (direct) return direct;
  const first = cleaned.indexOf('{');
  const last = cleaned.lastIndexOf('}');
  if (first >= 0 && last > first) {
    const sliced = tryParseObject(cleaned.slice(first, last + 1));
    if (sliced) return sliced;
  }
  return null;
}

function tryParseObject(text: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(text);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
    return null;
  } catch {
    return null;
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function cleanString(value: unknown, maxLength: number): string {
  if (typeof value === 'string') return value.trim().slice(0, maxLength);
  if (typeof value === 'number' || typeof value === 'boolean') return String(value).slice(0, maxLength);
  return '';
}

function sanitizeEntry(value: unknown): unknown | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') {
    const text = value.trim().slice(0, 500);
    return text ? text : null;
  }
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (Array.isArray(value)) {
    const items = value.map(sanitizeEntry).filter((v) => v !== null).slice(0, 20);
    return items.length > 0 ? items : null;
  }
  if (isPlainObject(value)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value).slice(0, 20)) {
      const cleaned = sanitizeEntry(v);
      if (cleaned !== null && cleaned !== '') out[String(k).slice(0, 80)] = cleaned;
    }
    return Object.keys(out).length > 0 ? out : null;
  }
  return null;
}

function sanitizeList(value: unknown): unknown[] {
  if (Array.isArray(value)) {
    return value.map(sanitizeEntry).filter((v) => v !== null && v !== '').slice(0, 50);
  }
  if (isPlainObject(value)) {
    return sanitizeEntry(value) ? [sanitizeEntry(value)] : [];
  }
  if (typeof value === 'string' && value.trim()) return [value.trim().slice(0, 500)];
  return [];
}

function sanitizeSignals(value: unknown): string[] {
  const source = Array.isArray(value) ? value : typeof value === 'string' && value.trim() ? [value] : [];
  const out: string[] = [];
  for (const item of source) {
    if (typeof item === 'string' && item.trim()) out.push(item.trim().slice(0, 500));
    else if (isPlainObject(item)) {
      const text = cleanString(item.signal ?? item.message ?? item.description ?? item.note ?? JSON.stringify(item), 500);
      if (text) out.push(text);
    } else if (item !== null && item !== undefined) {
      const text = cleanString(item, 500);
      if (text) out.push(text);
    }
    if (out.length >= 20) break;
  }
  return out;
}

/**
 * Convert raw provider JSON into the exact advisory review shape we persist.
 * Conservative defaults: manual review is recommended unless the model
 * explicitly says it is unnecessary AND there are no mismatches/suspicious or
 * inconclusive fields.
 */
export function normalizeAiReview(raw: Record<string, unknown>, provider: string, model: string): AdvisoryReview {
  const extracted = isPlainObject(raw.extracted_details) ? (sanitizeEntry(raw.extracted_details) as Record<string, unknown> | null) ?? {} : {};
  const fieldMatches = sanitizeList(raw.field_matches);
  const fieldMismatches = sanitizeList(raw.field_mismatches);
  const inconclusiveFields = sanitizeList(raw.inconclusive_fields);
  const suspiciousSignals = sanitizeSignals(raw.suspicious_signals);
  const imageAnalysis = isPlainObject(raw.image_analysis) ? (sanitizeEntry(raw.image_analysis) as Record<string, unknown> | null) ?? {} : {};
  const rawInconclusive = raw.inconclusive === true || cleanString(raw.status, 32).toLowerCase() === 'inconclusive';
  const unreadable = imageAnalysis.readable === false;
  const nothingExtracted = Object.keys(extracted).length === 0;
  const hasGaps = fieldMismatches.length > 0 || inconclusiveFields.length > 0 || suspiciousSignals.length > 0 || unreadable || nothingExtracted;
  const inconclusive = rawInconclusive || unreadable || nothingExtracted;
  const manual = raw.manual_review_recommended === false ? hasGaps : true;
  const summary =
    cleanString(raw.summary, 2000) ||
    (inconclusive
      ? 'The automated pre-check could not extract enough reliable information from this document. Manual review is recommended.'
      : 'Automated pre-check completed. Treat these findings as advisory only and verify the document manually.');
  return {
    provider: provider || 'unknown',
    model: model || 'unknown',
    status: inconclusive ? 'inconclusive' : 'completed',
    extracted_details: extracted,
    field_matches: fieldMatches,
    field_mismatches: fieldMismatches,
    inconclusive_fields: inconclusiveFields,
    suspicious_signals: suspiciousSignals,
    image_analysis: imageAnalysis,
    manual_review_recommended: manual,
    summary,
  };
}

export function buildFailedReview(provider: string, model: string, error: unknown): AdvisoryReview {
  const message = (error instanceof Error ? error.message : typeof error === 'string' ? error : 'AI analysis failed').slice(0, 500);
  return {
    provider: provider || 'unknown',
    model: model || 'unknown',
    status: 'failed',
    extracted_details: {},
    field_matches: [],
    field_mismatches: [],
    inconclusive_fields: [],
    suspicious_signals: [],
    image_analysis: {},
    manual_review_recommended: true,
    summary: 'The automated pre-check could not complete. This has no effect on the validity of the upload; reviewers should check the document manually. ' + message.slice(0, 200),
    error_message: message,
  };
}

// ---------------------------------------------------------------------------
// Provider adapters
// ---------------------------------------------------------------------------

function openAiResponseText(data: Record<string, unknown>): string {
  if (typeof data.output_text === 'string') return data.output_text;
  const choices = Array.isArray(data.choices) ? data.choices : [];
  const first = isPlainObject(choices[0]) ? choices[0] : null;
  const message = first && isPlainObject(first.message) ? first.message : null;
  if (message) {
    if (typeof message.content === 'string') return message.content;
    if (Array.isArray(message.content)) {
      return message.content
        .map((part) => (isPlainObject(part) && typeof part.text === 'string' ? part.text : ''))
        .join('');
    }
  }
  const output = Array.isArray(data.output) ? data.output : [];
  const parts: string[] = [];
  for (const item of output) {
    if (!isPlainObject(item) || !Array.isArray(item.content)) continue;
    for (const content of item.content) {
      if (isPlainObject(content) && typeof content.text === 'string') parts.push(content.text);
    }
  }
  return parts.join('');
}

function geminiResponseText(data: Record<string, unknown>): string {
  const candidates = Array.isArray(data.candidates) ? data.candidates : [];
  const first = isPlainObject(candidates[0]) ? candidates[0] : null;
  const content = first && isPlainObject(first.content) ? first.content : null;
  const parts = content && Array.isArray(content.parts) ? content.parts : [];
  return parts.map((part) => (isPlainObject(part) && typeof part.text === 'string' ? part.text : '')).join('');
}

async function providerFetchJson(fetchImpl: typeof fetch, url: string, init: RequestInit): Promise<Record<string, unknown>> {
  let response: Response;
  try {
    response = await fetchImpl(url, init);
  } catch (err) {
    throw new Error('Could not reach the AI provider: ' + (err instanceof Error ? err.message : 'network error'), { cause: err });
  }
  const text = await response.text();
  if (!response.ok) {
    // Never echo request headers/keys. Provider error bodies can be long; cap them.
    throw new Error(`AI provider returned HTTP ${response.status}: ${text.slice(0, 300) || response.statusText}`);
  }
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('AI provider returned a non-JSON HTTP response');
  }
  if (!isPlainObject(data)) throw new Error('AI provider returned an unexpected response shape');
  return data;
}

function buildOpenAiAdapter(apiKey: string, model: string, baseUrl: string, fetchImpl: typeof fetch): AiProviderAdapter {
  const base = (baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
  return {
    name: 'openai',
    model,
    async analyze(input: AiAnalysisInput): Promise<AdvisoryReview> {
      const prompt = buildEvidencePrompt(input);
      const dataUrl = `data:${input.mimeType};base64,${input.base64}`;
      let data: Record<string, unknown>;
      if (input.mimeType === 'application/pdf') {
        // Responses API accepts PDF files as input_file with a base64 data URL.
        data = await providerFetchJson(fetchImpl, `${base}/responses`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model,
            instructions: AI_SYSTEM_PROMPT,
            input: [
              {
                role: 'user',
                content: [
                  { type: 'input_text', text: prompt },
                  { type: 'input_file', filename: input.fileName || 'evidence.pdf', file_data: dataUrl },
                ],
              },
            ],
            text: { format: { type: 'json_object' } },
          }),
        });
      } else {
        // Chat Completions vision request for images.
        data = await providerFetchJson(fetchImpl, `${base}/chat/completions`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model,
            temperature: 0,
            response_format: { type: 'json_object' },
            messages: [
              { role: 'system', content: AI_SYSTEM_PROMPT },
              {
                role: 'user',
                content: [
                  { type: 'text', text: prompt },
                  { type: 'image_url', image_url: { url: dataUrl, detail: 'high' } },
                ],
              },
            ],
          }),
        });
      }
      const content = openAiResponseText(data);
      const parsed = extractJsonObject(content);
      if (!parsed) throw new Error('AI provider returned a response that was not a valid JSON object');
      return normalizeAiReview(parsed, 'openai', model);
    },
  };
}

function buildGeminiAdapter(apiKey: string, model: string, baseUrl: string, fetchImpl: typeof fetch): AiProviderAdapter {
  const base = (baseUrl || 'https://generativelanguage.googleapis.com').replace(/\/+$/, '');
  return {
    name: 'gemini',
    model,
    async analyze(input: AiAnalysisInput): Promise<AdvisoryReview> {
      const prompt = buildEvidencePrompt(input);
      const data = await providerFetchJson(fetchImpl, `${base}/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({
          system_instruction: { parts: [{ text: AI_SYSTEM_PROMPT }] },
          contents: [
            {
              role: 'user',
              parts: [
                { text: prompt },
                { inline_data: { mime_type: input.mimeType, data: input.base64 } },
              ],
            },
          ],
          generationConfig: { temperature: 0, responseMimeType: 'application/json' },
        }),
      });
      const content = geminiResponseText(data);
      const parsed = extractJsonObject(content);
      if (!parsed) throw new Error('AI provider returned a response that was not a valid JSON object');
      return normalizeAiReview(parsed, 'gemini', model);
    },
  };
}

/** Returns null when AI analysis is disabled or the selected provider is not configured. */
export function createAiAdapter(config: AiConfig): AiProviderAdapter | null {
  const provider = (config.provider ?? '').trim().toLowerCase();
  const fetchImpl = config.fetchImpl ?? fetch;
  if (!provider || provider === 'none' || provider === 'disabled') return null;
  if (provider === 'openai') {
    const key = (config.openaiApiKey ?? '').trim();
    if (!key) return null;
    return buildOpenAiAdapter(key, (config.openaiModel ?? '').trim() || 'gpt-4o-mini', (config.openaiBaseUrl ?? '').trim(), fetchImpl);
  }
  if (provider === 'gemini') {
    const key = (config.geminiApiKey ?? '').trim();
    if (!key) return null;
    return buildGeminiAdapter(key, (config.geminiModel ?? '').trim() || 'gemini-2.0-flash', (config.geminiBaseUrl ?? '').trim(), fetchImpl);
  }
  // Unknown provider value: fail closed (treated as "not configured").
  return null;
}
