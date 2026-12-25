// Notification outbox worker core (pure orchestration; outbox RPCs + email
// sender injected). One failed delivery never aborts the rest of the batch and
// never touches the underlying workflow decision.

import { errorText } from './http.ts';
import { renderNotificationEmail, type RenderContext } from './email-templates.ts';
import type { EmailMessage } from './resend.ts';

export interface ClaimedNotification {
  id: string;
  recipient_email: string;
  template: string;
  payload: Record<string, unknown> | null;
  request_id: string | null;
  attempts: number;
  max_attempts: number;
}

export interface NotificationSendResult {
  id: string | null;
}

export interface NotificationResultItem {
  id: string;
  outcome: 'sent' | 'failed';
  provider_message_id?: string | null;
  error?: string;
}

export interface NotificationBatchResult {
  processed: number;
  sent: number;
  failed: number;
  results: NotificationResultItem[];
}

export interface NotificationProcessorDeps {
  limit: number;
  claim(limit: number): Promise<ClaimedNotification[]>;
  send(email: EmailMessage): Promise<NotificationSendResult>;
  complete(id: string, providerMessageId: string | null): Promise<unknown>;
  fail(id: string, error: string): Promise<unknown>;
  renderContext: RenderContext;
  text?: (error: unknown) => string;
}

export async function processNotificationBatch(deps: NotificationProcessorDeps): Promise<NotificationBatchResult> {
  const toText = deps.text ?? errorText;
  const rows = await deps.claim(deps.limit);
  const result: NotificationBatchResult = { processed: rows.length, sent: 0, failed: 0, results: [] };

  for (const row of rows) {
    let email: EmailMessage;
    try {
      const rendered = renderNotificationEmail({
        template: row.template,
        payload: row.payload ?? {},
        requestId: row.request_id,
        context: deps.renderContext,
      });
      email = {
        to: row.recipient_email,
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
        idempotencyKey: row.id,
      };
    } catch (error) {
      const message = toText(error).slice(0, 500);
      result.failed += 1;
      result.results.push({ id: row.id, outcome: 'failed', error: message });
      try {
        await deps.fail(row.id, `Template rendering failed: ${message}`);
      } catch {
        // lease expires and the row is retried
      }
      continue;
    }

    let sent: NotificationSendResult;
    try {
      sent = await deps.send(email);
    } catch (error) {
      const message = toText(error).slice(0, 500);
      result.failed += 1;
      result.results.push({ id: row.id, outcome: 'failed', error: message });
      try {
        await deps.fail(row.id, message);
      } catch {
        // lease expires and the row is retried
      }
      continue;
    }
    const providerMessageId = sent.id ?? null;

    try {
      await deps.complete(row.id, providerMessageId);
      result.sent += 1;
      result.results.push({ id: row.id, outcome: 'sent', provider_message_id: providerMessageId });
    } catch (error) {
      // The provider accepted the message, but recording it failed. The row keeps
      // its lease and will be retried with the same Idempotency-Key.
      const message = toText(error).slice(0, 500);
      result.failed += 1;
      result.results.push({ id: row.id, outcome: 'failed', error: `Sent but not recorded: ${message}` });
    }
  }

  return result;
}
