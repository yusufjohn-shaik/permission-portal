import { describe, expect, it, vi } from 'vitest';
import {
  processNotificationBatch,
  type ClaimedNotification,
  type NotificationProcessorDeps,
} from '../../supabase/functions/_shared/notification-processor.ts';
import type { EmailMessage } from '../../supabase/functions/_shared/resend.ts';

function row(id: string, overrides: Partial<ClaimedNotification> = {}): ClaimedNotification {
  return {
    id,
    recipient_email: 'student@college.edu',
    template: 'final_approved',
    payload: {
      title: 'Hackathon permission',
      student_name: 'Asha Rao',
      category: 'Hackathon',
      attendance_treatment: 'notify_only',
    },
    request_id: 'req-1',
    attempts: 1,
    max_attempts: 5,
    ...overrides,
  };
}

function makeDeps(rows: ClaimedNotification[]) {
  const calls = {
    claim: vi.fn(async (_limit: number) => rows),
    send: vi.fn(async (_email: EmailMessage) => ({ id: 'resend-msg-1' as string | null })),
    complete: vi.fn(async (_id: string, _providerMessageId: string | null) => undefined),
    fail: vi.fn(async (_id: string, _error: string) => undefined),
  };
  const deps: NotificationProcessorDeps = {
    limit: 15,
    claim: calls.claim,
    send: calls.send,
    complete: calls.complete,
    fail: calls.fail,
    renderContext: { appUrl: 'https://portal.example.edu', collegeName: 'Test College', timeZone: 'Asia/Kolkata' },
  };
  return { deps, calls };
}

describe('processNotificationBatch', () => {
  it('renders, sends and completes a notification', async () => {
    const { deps, calls } = makeDeps([row('n1')]);
    const result = await processNotificationBatch(deps);
    expect(result).toEqual({
      processed: 1,
      sent: 1,
      failed: 0,
      results: [{ id: 'n1', outcome: 'sent', provider_message_id: 'resend-msg-1' }],
    });
    expect(calls.claim).toHaveBeenCalledWith(15);
    const email = calls.send.mock.calls[0][0];
    expect(email.to).toBe('student@college.edu');
    expect(email.subject).toBe('[Test College] Permission approved: Hackathon permission');
    expect(email.html).toContain('notify-only');
    expect(email.html).toContain('https://portal.example.edu/requests/req-1');
    expect(email.idempotencyKey).toBe('n1');
    expect(calls.complete).toHaveBeenCalledWith('n1', 'resend-msg-1');
    expect(calls.fail).not.toHaveBeenCalled();
  });

  it('fails one delivery, keeps going and never aborts the rest of the batch', async () => {
    const { deps, calls } = makeDeps([row('n1'), row('n2', { template: 'request_rejected', payload: { title: 'X', remarks: 'Missing proof' } })]);
    calls.send.mockRejectedValueOnce(new Error('provider 500')).mockResolvedValueOnce({ id: 'ok-2' });

    const result = await processNotificationBatch(deps);
    expect(result.processed).toBe(2);
    expect(result.sent).toBe(1);
    expect(result.failed).toBe(1);
    expect(result.results[0]).toEqual({ id: 'n1', outcome: 'failed', error: 'provider 500' });
    expect(result.results[1]).toEqual({ id: 'n2', outcome: 'sent', provider_message_id: 'ok-2' });
    expect(calls.fail).toHaveBeenCalledWith('n1', 'provider 500');
    expect(calls.complete).toHaveBeenCalledWith('n2', 'ok-2');
    expect(calls.complete).not.toHaveBeenCalledWith('n1', expect.anything());
  });

  it('does not call fail when the send succeeded but completion recording failed', async () => {
    const { deps, calls } = makeDeps([row('n1')]);
    calls.complete.mockRejectedValue(new Error('db offline'));
    const result = await processNotificationBatch(deps);
    expect(result.sent).toBe(0);
    expect(result.failed).toBe(1);
    expect(result.results[0].error).toMatch(/Sent but not recorded: db offline/);
    expect(calls.fail).not.toHaveBeenCalled();
  });

  it('handles a null payload and a provider message id of null', async () => {
    const { deps, calls } = makeDeps([row('n1', { payload: null, template: 'unknown_template' })]);
    calls.send.mockResolvedValueOnce({ id: null });
    const result = await processNotificationBatch(deps);
    expect(result.sent).toBe(1);
    expect(calls.complete).toHaveBeenCalledWith('n1', null);
    const email = calls.send.mock.calls[0][0];
    expect(email.subject).toContain('Permission Portal update');
    expect(email.html).toContain('Unknown Template');
  });

  it('returns an empty summary when nothing is due', async () => {
    const { deps, calls } = makeDeps([]);
    const result = await processNotificationBatch(deps);
    expect(result).toEqual({ processed: 0, sent: 0, failed: 0, results: [] });
    expect(calls.send).not.toHaveBeenCalled();
  });
});
