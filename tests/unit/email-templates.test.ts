import { describe, expect, it } from 'vitest';
import { escapeHtml, renderNotificationEmail } from '../../supabase/functions/_shared/email-templates.ts';

const context = { appUrl: 'https://portal.example.edu', collegeName: 'Test College', timeZone: 'Asia/Kolkata' };
const requestId = '11111111-1111-1111-1111-111111111111';

const basePayload = {
  title: 'National Hackathon 2027',
  category: 'Hackathon',
  student_name: 'Asha Rao',
  permission_start: '2027-01-10T03:30:00.000Z',
  permission_end: '2027-01-12T12:30:00.000Z',
  duration_hours: 81,
  attendance_treatment: 'od_eligible',
  remarks: 'Insufficient supporting document',
};

describe('getCollege escapeHtml', () => {
  it('escapes all HTML metacharacters', () => {
    expect(escapeHtml('<script>alert("x") & \'y\'</script>')).toBe(
      '&lt;script&gt;alert(&quot;x&quot;) &amp; &#39;y&#39;&lt;/script&gt;',
    );
  });
});

describe('renderNotificationEmail', () => {
  it('renders the final approval email with treatment notice, formatted dates and action link', () => {
    const email = renderNotificationEmail({
      template: 'final_approved',
      payload: basePayload,
      requestId,
      context,
    });
    expect(email.subject).toBe('[Test College] Permission approved: National Hackathon 2027');
    expect(email.html).toContain('Your permission request was approved');
    expect(email.html).toContain('On Duty (OD) eligible');
    expect(email.html).toContain(`https://portal.example.edu/requests/${requestId}`);
    expect(email.text).toContain('Permission period: 10 Jan 2027');
    expect(email.text).toContain('9:00');
    expect(email.text).toContain('Requested duration: 81 hours');
    expect(email.html).not.toContain('<script>');
  });

  it('describes notify-only and excused-absence treatments', () => {
    const notify = renderNotificationEmail({
      template: 'final_approved',
      payload: { ...basePayload, attendance_treatment: 'notify_only' },
      context,
    });
    expect(notify.html).toMatch(/notify-only/i);
    const excused = renderNotificationEmail({
      template: 'final_approved',
      payload: { ...basePayload, attendance_treatment: 'excused_absence' },
      context,
    });
    expect(excused.html).toMatch(/excused absence/i);
  });

  it('escapes user-controlled values to prevent HTML injection', () => {
    const email = renderNotificationEmail({
      template: 'request_rejected',
      payload: { ...basePayload, title: '<img src=x onerror=alert(1)>', remarks: '<b>no</b>' },
      requestId,
      context,
    });
    expect(email.html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(email.html).toContain('&lt;b&gt;no&lt;/b&gt;');
    expect(email.html).not.toContain('<img src=x');
    expect(email.subject).toContain('<img src=x onerror=alert(1)>');
  });

  it('renders reviewer-stage templates with the right call to action', () => {
    const coordinator = renderNotificationEmail({ template: 'coordinator_review_required', payload: basePayload, requestId, context });
    expect(coordinator.subject).toMatch(/awaiting your review/i);
    expect(coordinator.html).toContain('Open review');

    const dyHod = renderNotificationEmail({ template: 'dy_hod_review_required', payload: { ...basePayload, stage: 'dy_hod' }, requestId, context });
    expect(dyHod.html).toContain('Deputy HoD');

    const forwarded = renderNotificationEmail({ template: 'coordinator_approved', payload: basePayload, requestId, context });
    expect(forwarded.html).toMatch(/not finally approved until the Deputy HoD/i);

    const withdrawn = renderNotificationEmail({ template: 'withdrawn', payload: basePayload, requestId, context });
    expect(withdrawn.subject).toMatch(/withdrawn/i);

    const submitted = renderNotificationEmail({ template: 'request_submitted', payload: basePayload, requestId, context });
    expect(submitted.subject).toMatch(/submitted/i);
  });

  it('renders evidence deletion failure details for administrators', () => {
    const email = renderNotificationEmail({
      template: 'evidence_deletion_failed',
      payload: { job_id: 'job-1', evidence_id: 'ev-1', reason: 'final_approved', error: 'storage unavailable' },
      requestId,
      context,
    });
    expect(email.subject).toMatch(/deletion job failed/i);
    expect(email.text).toContain('Job: job-1');
    expect(email.text).toContain('Final Approved');
    expect(email.text).toContain('storage unavailable');
    expect(email.html).toContain('evidence deletion');
  });

  it('falls back gracefully for unknown templates, null payloads and missing app URL', () => {
    const unknown = renderNotificationEmail({
      template: 'some_new_template',
      payload: null,
      context: { appUrl: '', collegeName: '', timeZone: 'Invalid/Zone' },
    });
    expect(unknown.subject).toContain('[Permission Portal]');
    expect(unknown.html).toContain('Some New Template');
    expect(unknown.text).toContain('Permission Portal');
  });

  it('keeps raw date strings when they are not parseable and omits empty rows', () => {
    const email = renderNotificationEmail({
      template: 'request_rejected',
      payload: { title: 'X', permission_start: 'tomorrow-ish', permission_end: '' },
      context,
    });
    expect(email.text).toContain('Permission period: tomorrow-ish to —');
    expect(email.text).not.toContain('Student:');
  });
});
