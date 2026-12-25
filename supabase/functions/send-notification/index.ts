// send-notification
// Background worker (verify_jwt=false). Authenticated by `x-cron-secret` or a
// service-role bearer token. Claims due rows from the transactional outbox,
// renders the email template from the stored payload, delivers through the
// configured provider adapter and records success/failure with retry backoff.
//
// If EMAIL_PROVIDER is "none"/unset (or the key/from address is missing), the
// worker exits without claiming rows so nothing is marked failed while the
// deployment is still being configured. In-app notifications are unaffected.

import {
  errorResponse,
  handlePreflight,
  jsonResponse,
  toErrorResponse,
} from '../_shared/http.ts';
import { createServiceClient } from '../_shared/supabase.ts';
import { isAuthorizedWorker } from '../_shared/worker-auth.ts';
import { createEmailSender } from '../_shared/resend.ts';
import {
  processNotificationBatch,
  type ClaimedNotification,
  type NotificationProcessorDeps,
} from '../_shared/notification-processor.ts';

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
    const sender = createEmailSender({
      provider: Deno.env.get('EMAIL_PROVIDER'),
      resendApiKey: Deno.env.get('RESEND_API_KEY'),
      from: Deno.env.get('EMAIL_FROM'),
      resendBaseUrl: Deno.env.get('RESEND_BASE_URL'),
    });
    if (!sender) {
      return jsonResponse({
        ok: true,
        skipped: true,
        reason: 'email_provider_not_configured',
        processed: 0,
        sent: 0,
        failed: 0,
        results: [],
      });
    }

    const service = createServiceClient();
    let collegeName = 'Permission Portal';
    let timeZone = 'Asia/Kolkata';
    try {
      const { data: settings } = await service.rpc('get_public_settings');
      if (settings && typeof settings === 'object') {
        const map = settings as Record<string, unknown>;
        if (typeof map.college_name === 'string' && map.college_name.trim()) collegeName = map.college_name;
        if (typeof map.college_timezone === 'string' && map.college_timezone.trim()) timeZone = map.college_timezone;
      }
    } catch {
      // fall back to defaults
    }
    const appUrl = (Deno.env.get('APP_URL') ?? Deno.env.get('SITE_URL') ?? '').replace(/\/+$/, '');

    const deps: NotificationProcessorDeps = {
      limit,
      renderContext: { appUrl, collegeName, timeZone },
      async claim(batchLimit: number): Promise<ClaimedNotification[]> {
        const { data, error } = await service.rpc('claim_notification_batch', { p_limit: batchLimit });
        if (error) throw new Error(error.message);
        return (data ?? []) as ClaimedNotification[];
      },
      async send(email) {
        return sender.send(email);
      },
      async complete(id: string, providerMessageId: string | null) {
        const { error } = await service.rpc('complete_notification', {
          p_notification_id: id,
          p_provider_message_id: providerMessageId,
        });
        if (error) throw new Error(error.message);
      },
      async fail(id: string, message: string) {
        const { error } = await service.rpc('fail_notification', {
          p_notification_id: id,
          p_error: message,
        });
        if (error) throw new Error(error.message);
      },
    };

    const result = await processNotificationBatch(deps);
    return jsonResponse({ ok: true, provider: sender.name, ...result });
  } catch (error) {
    return toErrorResponse(error);
  }
});
