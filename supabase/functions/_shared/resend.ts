// Email provider adapter. `resend` is the reference implementation; other
// providers can be added here without touching the outbox or workflow code.

export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
  idempotencyKey?: string;
}

export interface EmailSendResult {
  id: string | null;
}

export interface EmailSender {
  name: string;
  send(message: EmailMessage): Promise<EmailSendResult>;
}

export interface ResendConfig {
  apiKey?: string | null;
  from?: string | null;
  baseUrl?: string | null;
  fetchImpl?: typeof fetch;
}

export function createResendSender(config: ResendConfig): EmailSender | null {
  const apiKey = (config.apiKey ?? '').trim();
  const from = (config.from ?? '').trim();
  if (!apiKey || !from) return null;
  const fetchImpl = config.fetchImpl ?? fetch;
  const base = (config.baseUrl ?? 'https://api.resend.com').replace(/\/+$/, '');

  return {
    name: 'resend',
    async send(message: EmailMessage): Promise<EmailSendResult> {
      const headers: Record<string, string> = {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      };
      if (message.idempotencyKey) headers['Idempotency-Key'] = message.idempotencyKey;

      let response: Response;
      try {
        response = await fetchImpl(`${base}/emails`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            from,
            to: [message.to],
            subject: message.subject,
            html: message.html,
            text: message.text,
          }),
        });
      } catch (error) {
        throw new Error('Could not reach the email provider: ' + (error instanceof Error ? error.message : 'network error'), { cause: error });
      }

      const bodyText = await response.text();
      if (!response.ok) {
        // Never echo request headers/keys; cap provider error bodies.
        throw new Error(`Email provider returned HTTP ${response.status}: ${bodyText.slice(0, 300) || response.statusText}`);
      }
      let data: unknown;
      try {
        data = JSON.parse(bodyText);
      } catch {
        throw new Error('Email provider returned a non-JSON response');
      }
      const id = data && typeof data === 'object' && typeof (data as Record<string, unknown>).id === 'string'
        ? ((data as Record<string, unknown>).id as string)
        : null;
      return { id };
    },
  };
}

export interface EmailConfig {
  provider?: string | null;
  resendApiKey?: string | null;
  from?: string | null;
  resendBaseUrl?: string | null;
  fetchImpl?: typeof fetch;
}

/** Returns null when no email provider is configured (outbox rows stay pending). */
export function createEmailSender(config: EmailConfig): EmailSender | null {
  const provider = (config.provider ?? '').trim().toLowerCase();
  if (provider === 'resend') {
    return createResendSender({
      apiKey: config.resendApiKey,
      from: config.from,
      baseUrl: config.resendBaseUrl,
      fetchImpl: config.fetchImpl,
    });
  }
  // 'none' / empty / unknown provider -> disabled.
  return null;
}
