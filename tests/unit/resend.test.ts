import { describe, expect, it, vi } from 'vitest';
import { createEmailSender, createResendSender } from '../../supabase/functions/_shared/resend.ts';

const message = {
  to: 'student@college.edu',
  subject: 'Hello',
  html: '<p>Hello</p>',
  text: 'Hello',
  idempotencyKey: 'outbox-1',
};

describe('createEmailSender', () => {
  it('returns null when the provider is disabled or credentials are missing', () => {
    expect(createEmailSender({ provider: 'none', resendApiKey: 'k', from: 'a@b.c' })).toBeNull();
    expect(createEmailSender({ provider: '', resendApiKey: 'k', from: 'a@b.c' })).toBeNull();
    expect(createEmailSender({ provider: 'resend', resendApiKey: '', from: 'a@b.c' })).toBeNull();
    expect(createEmailSender({ provider: 'resend', resendApiKey: 'k', from: '' })).toBeNull();
    expect(createEmailSender({ provider: 'resend', resendApiKey: 'k', from: 'a@b.c' })?.name).toBe('resend');
  });
});

describe('createResendSender', () => {
  it('posts to the Resend API with auth, idempotency key and payload', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ id: 'email_123' }), { status: 200 }));
    const sender = createResendSender({
      apiKey: 're_test',
      from: 'Portal <no-reply@college.edu>',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    })!;
    const result = await sender.send(message);
    expect(result).toEqual({ id: 'email_123' });

    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.resend.com/emails');
    expect(init.method).toBe('POST');
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer re_test');
    expect(headers['Idempotency-Key']).toBe('outbox-1');
    expect(JSON.parse(String(init.body))).toEqual({
      from: 'Portal <no-reply@college.edu>',
      to: ['student@college.edu'],
      subject: 'Hello',
      html: '<p>Hello</p>',
      text: 'Hello',
    });
  });

  it('throws with status details on non-2xx responses', async () => {
    const fetchImpl = vi.fn(async () => new Response('{"message":"Invalid API key"}', { status: 401 }));
    const sender = createResendSender({ apiKey: 'bad', from: 'a@b.c', fetchImpl: fetchImpl as unknown as typeof fetch })!;
    await expect(sender.send(message)).rejects.toThrow(/HTTP 401/);
  });

  it('throws on network failures, non-JSON responses and missing ids', async () => {
    const network = vi.fn(async () => {
      throw new TypeError('network down');
    });
    const sender1 = createResendSender({ apiKey: 'k', from: 'a@b.c', fetchImpl: network as unknown as typeof fetch })!;
    await expect(sender1.send(message)).rejects.toThrow(/Could not reach the email provider/);

    const nonJson = vi.fn(async () => new Response('ok', { status: 200 }));
    const sender2 = createResendSender({ apiKey: 'k', from: 'a@b.c', fetchImpl: nonJson as unknown as typeof fetch })!;
    await expect(sender2.send(message)).rejects.toThrow(/non-JSON/);

    const noId = vi.fn(async () => new Response(JSON.stringify({}), { status: 200 }));
    const sender3 = createResendSender({ apiKey: 'k', from: 'a@b.c', fetchImpl: noId as unknown as typeof fetch })!;
    expect(await sender3.send(message)).toEqual({ id: null });
  });
});
