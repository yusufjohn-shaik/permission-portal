import { describe, expect, it, vi } from 'vitest';
import {
  AI_SYSTEM_PROMPT,
  buildEvidencePrompt,
  buildFailedReview,
  createAiAdapter,
  extractJsonObject,
  normalizeAiReview,
  type AiAnalysisInput,
} from '../../supabase/functions/_shared/ai.ts';

const requestSummary = {
  title: 'National Hackathon 2027',
  categoryName: 'Hackathon',
  categoryCode: 'hackathon',
  organizer: 'TechFest Org',
  eventName: 'National Hackathon',
  venue: 'Bengaluru',
  eventStartDate: '2027-01-10',
  eventEndDate: '2027-01-12',
  permissionStart: '2027-01-10T03:30:00+00:00',
  permissionEnd: '2027-01-12T12:30:00+00:00',
  reason: 'Participating in the finals',
  customFields: { team_name: 'Byte Me' },
};

function input(mimeType: 'image/png' | 'application/pdf' = 'image/png'): AiAnalysisInput {
  return { fileName: 'invite.png', mimeType, base64: 'aGVsbG8=', request: requestSummary };
}

const reviewJson = JSON.stringify({
  summary: 'The letter mentions the hackathon and dates.',
  inconclusive: false,
  manual_review_recommended: false,
  extracted_details: { document_type: 'invitation letter', names: ['Asha'], dates: ['10 Jan 2027'] },
  field_matches: [{ field: 'event_name', request_value: 'National Hackathon', evidence_value: 'National Hackathon', note: '' }],
  field_mismatches: [],
  inconclusive_fields: [],
  suspicious_signals: [],
  image_analysis: { readable: true, document_like: true, notes: '' },
});

describe('prompt safety requirements', () => {
  it('forbids authenticity/approval verdicts and asks for JSON', () => {
    expect(AI_SYSTEM_PROMPT).toMatch(/MUST NOT decide or claim whether a document is authentic/i);
    expect(AI_SYSTEM_PROMPT).toMatch(/Never invent details/i);
    expect(AI_SYSTEM_PROMPT).toMatch(/valid JSON only/i);
    expect(buildEvidencePrompt(input())).toContain('"team_name": "Byte Me"');
    expect(buildEvidencePrompt(input())).toContain('no authenticity, forgery or approval verdicts');
  });
});

describe('extractJsonObject', () => {
  it('parses plain JSON, fenced JSON and JSON embedded in prose', () => {
    expect(extractJsonObject('{"a":1}')).toEqual({ a: 1 });
    expect(extractJsonObject('```json\n{"a":2}\n```')).toEqual({ a: 2 });
    expect(extractJsonObject('Here you go: {"a":3} — done')).toEqual({ a: 3 });
    expect(extractJsonObject('[1,2,3]')).toBeNull();
    expect(extractJsonObject('not json')).toBeNull();
  });
});

describe('normalizeAiReview', () => {
  it('keeps a clean advisory result but never adds authenticity verdicts', () => {
    const review = normalizeAiReview(JSON.parse(reviewJson), 'openai', 'gpt-4o-mini');
    expect(review.status).toBe('completed');
    expect(review.manual_review_recommended).toBe(false);
    expect(review.field_matches).toHaveLength(1);
    expect(Object.keys(review)).not.toContain('authentic');
    expect(Object.keys(review)).not.toContain('is_authentic');
  });

  it('recommends manual review when findings contain mismatches, gaps or unreadable content', () => {
    const review = normalizeAiReview(
      {
        ...JSON.parse(reviewJson),
        manual_review_recommended: false,
        field_mismatches: [{ field: 'event_name', request_value: 'A', evidence_value: 'B' }],
      },
      'openai',
      'gpt-4o-mini',
    );
    expect(review.manual_review_recommended).toBe(true);
    expect(review.status).toBe('completed');

    const unreadable = normalizeAiReview(
      { ...JSON.parse(reviewJson), image_analysis: { readable: false, document_like: false } },
      'gemini',
      'gemini-2.0-flash',
    );
    expect(unreadable.status).toBe('inconclusive');
    expect(unreadable.manual_review_recommended).toBe(true);
  });

  it('treats an empty extraction as inconclusive', () => {
    const review = normalizeAiReview({ summary: '', manual_review_recommended: false }, 'openai', 'm');
    expect(review.status).toBe('inconclusive');
    expect(review.manual_review_recommended).toBe(true);
    expect(review.summary.length).toBeGreaterThan(10);
  });

  it('sanitises signal objects into strings and ignores empty entries', () => {
    const review = normalizeAiReview(
      {
        ...JSON.parse(reviewJson),
        suspicious_signals: [{ message: 'Date font differs' }, '', '  ', 42],
        field_matches: [{ field: 'x', request_value: '', evidence_value: '', note: '' }, null, ''],
      },
      'openai',
      'm',
    );
    expect(review.suspicious_signals).toEqual(['Date font differs', '42']);
    expect(review.field_matches).toHaveLength(1);
  });
});

describe('buildFailedReview', () => {
  it('returns a failed, advisory-only row with a capped error message', () => {
    const review = buildFailedReview('openai', 'gpt-4o-mini', new Error('network down'));
    expect(review.status).toBe('failed');
    expect(review.manual_review_recommended).toBe(true);
    expect(review.error_message).toBe('network down');
    expect(review.summary).toMatch(/has no effect on the validity of the upload/i);
  });
});

describe('createAiAdapter', () => {
  it('returns null when disabled, unconfigured or unknown', () => {
    expect(createAiAdapter({ provider: 'none' })).toBeNull();
    expect(createAiAdapter({ provider: '' })).toBeNull();
    expect(createAiAdapter({ provider: 'openai', openaiApiKey: '' })).toBeNull();
    expect(createAiAdapter({ provider: 'gemini' })).toBeNull();
    expect(createAiAdapter({ provider: 'something-else', openaiApiKey: 'k' })).toBeNull();
  });

  it('calls the OpenAI vision chat endpoint for images and parses the review', async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(JSON.stringify({ choices: [{ message: { content: '```json\n' + reviewJson + '\n```' } }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    const adapter = createAiAdapter({ provider: 'openai', openaiApiKey: 'test-key', fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(adapter).not.toBeNull();
    const review = await adapter!.analyze(input('image/png'));
    expect(review.provider).toBe('openai');
    expect(review.model).toBe('gpt-4o-mini');
    expect(review.status).toBe('completed');

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.openai.com/v1/chat/completions');
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer test-key');
    const body = JSON.parse(String(init.body));
    expect(body.model).toBe('gpt-4o-mini');
    expect(body.response_format).toEqual({ type: 'json_object' });
    expect(body.messages[1].content[1].image_url.url).toBe('data:image/png;base64,aGVsbG8=');
  });

  it('uses the OpenAI Responses endpoint with input_file for PDFs', async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(JSON.stringify({ output: [{ content: [{ text: reviewJson }] }] }), { status: 200 }),
    );
    const adapter = createAiAdapter({
      provider: 'openai',
      openaiApiKey: 'test-key',
      openaiModel: 'gpt-4.1-mini',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const review = await adapter!.analyze(input('application/pdf'));
    expect(review.model).toBe('gpt-4.1-mini');
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.openai.com/v1/responses');
    const body = JSON.parse(String(init.body));
    expect(body.input[0].content[1]).toEqual({
      type: 'input_file',
      filename: 'invite.png',
      file_data: 'data:application/pdf;base64,aGVsbG8=',
    });
  });

  it('calls the Gemini generateContent endpoint with an API key header', async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: reviewJson }] } }] }), { status: 200 }),
    );
    const adapter = createAiAdapter({
      provider: 'gemini',
      geminiApiKey: 'gem-key',
      geminiModel: 'gemini-2.0-flash',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const review = await adapter!.analyze(input('image/png'));
    expect(review.provider).toBe('gemini');
    expect(review.status).toBe('completed');
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent');
    expect((init.headers as Record<string, string>)['x-goog-api-key']).toBe('gem-key');
    const body = JSON.parse(String(init.body));
    expect(body.contents[0].parts[1].inline_data).toEqual({ mime_type: 'image/png', data: 'aGVsbG8=' });
  });

  it('turns provider errors and malformed output into thrown errors (never silent success)', async () => {
    const httpError = vi.fn(async () => new Response('upstream exploded', { status: 502 }));
    const adapter1 = createAiAdapter({ provider: 'openai', openaiApiKey: 'k', fetchImpl: httpError as unknown as typeof fetch });
    await expect(adapter1!.analyze(input())).rejects.toThrow(/HTTP 502/);

    const networkError = vi.fn(async () => {
      throw new TypeError('connection refused');
    });
    const adapter2 = createAiAdapter({ provider: 'gemini', geminiApiKey: 'k', fetchImpl: networkError as unknown as typeof fetch });
    await expect(adapter2!.analyze(input())).rejects.toThrow(/Could not reach the AI provider/);

    const badJson = vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: 'not json' } }] }), { status: 200 }));
    const adapter3 = createAiAdapter({ provider: 'openai', openaiApiKey: 'k', fetchImpl: badJson as unknown as typeof fetch });
    await expect(adapter3!.analyze(input())).rejects.toThrow(/not a valid JSON object/);
  });
});
