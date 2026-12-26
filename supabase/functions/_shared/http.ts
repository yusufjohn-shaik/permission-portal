// Small HTTP helpers shared by all Edge Functions (CORS + JSON responses).

export const corsHeaders: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-secret, x-application-name',
  'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
  'Access-Control-Max-Age': '86400',
};

export function jsonResponse(body: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}

export function errorResponse(message: string, status = 400, code?: string, extra: Record<string, unknown> = {}): Response {
  return jsonResponse({ error: message, ...(code ? { code } : {}), ...extra }, status);
}

export function handlePreflight(request: Request): Response | null {
  if (request.method === 'OPTIONS') {
    return new Response('ok', { status: 200, headers: corsHeaders });
  }
  return null;
}

export async function readJsonBody(request: Request): Promise<Record<string, unknown>> {
  let parsed: unknown;
  try {
    parsed = await request.json();
  } catch {
    throw new HttpError('Request body must be valid JSON.', 400, 'INVALID_JSON');
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new HttpError('Request body must be a JSON object.', 400, 'INVALID_BODY');
  }
  return parsed as Record<string, unknown>;
}

export class HttpError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status = 400, code?: string) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
  }
}

/** Convert any thrown value into a safe JSON error response. */
export function toErrorResponse(error: unknown, fallback = 'Unexpected server error.'): Response {
  if (error instanceof HttpError) return errorResponse(error.message, error.status, error.code);
  console.error(error);
  return errorResponse(fallback, 500, 'INTERNAL_ERROR');
}

export function errorText(error: unknown): string {
  if (!error) return 'Unknown error';
  if (typeof error === 'string') return error;
  if (error instanceof Error) return error.message || 'Unknown error';
  const anyErr = error as Record<string, unknown>;
  if (typeof anyErr.message === 'string' && anyErr.message) return anyErr.message;
  if (typeof anyErr.error === 'string' && anyErr.error) return anyErr.error;
  try {
    return JSON.stringify(error).slice(0, 500);
  } catch {
    return String(error);
  }
}
