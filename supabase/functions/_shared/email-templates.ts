// Pure notification template renderer used by the send-notification worker and
// by unit tests. Every template is also mirrored as an in-app notification; the
// email is always generated from the outbox row's payload.

export interface NotificationPayload {
  [key: string]: unknown;
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

export interface RenderContext {
  appUrl: string;
  collegeName?: string;
  timeZone?: string;
}

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function text(payload: NotificationPayload, key: string, fallback = ''): string {
  const value = payload[key];
  if (value === null || value === undefined) return fallback;
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return fallback;
}

function formatWhen(value: string, timeZone: string): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone,
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(date);
  } catch {
    return value;
  }
}

function humanize(value: string): string {
  return value
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function treatmentText(value: string): string {
  switch (value) {
    case 'od_eligible':
      return 'This category is On Duty (OD) eligible. Your faculty will decide separately whether to mark OD for each affected class session.';
    case 'excused_absence':
      return 'This category is eligible for excused absence. Your faculty will record the attendance outcome separately for each affected class session.';
    case 'notify_only':
      return 'This category is notify-only. Your faculty will be informed about the approved permission, but no attendance outcome is recorded automatically.';
    default:
      return '';
  }
}

interface BuiltContent {
  subject: string;
  heading: string;
  intro: string;
  rows: Array<[string, string]>;
  notice?: string;
  actionLabel?: string;
  actionPath?: string;
}

function buildContent(template: string, payload: NotificationPayload, requestId: string | null, ctx: RenderContext): BuiltContent {
  const title = text(payload, 'title', 'Permission request');
  const category = text(payload, 'category');
  const student = text(payload, 'student_name');
  const stage = text(payload, 'stage');
  const remarks = text(payload, 'remarks');
  const treatment = text(payload, 'attendance_treatment');
  const requestPath = requestId ? `/requests/${requestId}` : '';
  const tz = ctx.timeZone || 'Asia/Kolkata';

  const baseRows: Array<[string, string]> = [];
  if (student) baseRows.push(['Student', student]);
  if (category) baseRows.push(['Category', category]);
  if (title) baseRows.push(['Request', title]);
  if (stage) baseRows.push(['Decision stage', stage === 'dy_hod' ? 'Deputy HoD' : humanize(stage)]);
  if (remarks) baseRows.push(['Remarks', remarks]);
  if (payload.duration_hours !== undefined && payload.duration_hours !== null) {
    baseRows.push(['Requested duration', `${payload.duration_hours} hours`]);
  }
  const startText = formatWhen(text(payload, 'permission_start'), tz);
  const endText = formatWhen(text(payload, 'permission_end'), tz);
  if (startText || endText) baseRows.push(['Permission period', `${startText || '—'} to ${endText || '—'}`]);

  switch (template) {
    case 'request_submitted':
      return {
        subject: `Request submitted: ${title}`,
        heading: 'Your permission request was submitted',
        intro: `Your request has been sent to the coordinator for review. You will be notified when a decision is recorded.`,
        rows: baseRows,
        notice: 'You can edit or withdraw the request until the coordinator records a decision, if editing while pending is enabled by your college.',
        actionLabel: 'View request',
        actionPath: requestPath,
      };
    case 'coordinator_review_required':
      return {
        subject: `New request awaiting your review: ${title}`,
        heading: 'A new permission request needs coordinator review',
        intro: `${student || 'A student'} submitted a request that is waiting for your decision.`,
        rows: baseRows,
        notice: 'Review the details, supporting documents and automated pre-check findings before approving or rejecting. Rejection remarks are mandatory.',
        actionLabel: 'Open review',
        actionPath: requestPath,
      };
    case 'dy_hod_review_required':
      return {
        subject: `Escalated request awaiting your review: ${title}`,
        heading: 'An escalated request needs Deputy HoD review',
        intro: 'The coordinator approved this request. Its duration exceeds the category threshold, so it now requires your decision.',
        rows: baseRows,
        notice: 'The approval policy snapshot and evidence are available on the request page.',
        actionLabel: 'Open review',
        actionPath: requestPath,
      };
    case 'coordinator_approved':
      return {
        subject: `Coordinator approved — forwarded to Deputy HoD: ${title}`,
        heading: 'Your request was approved by the coordinator',
        intro: 'The coordinator approved your request. Because the requested duration exceeds the category threshold, it has been forwarded to the Deputy HoD for final approval.',
        rows: baseRows,
        notice: 'Your request is not finally approved until the Deputy HoD records a decision.',
        actionLabel: 'Track request',
        actionPath: requestPath,
      };
    case 'final_approved':
      return {
        subject: `Permission approved: ${title}`,
        heading: 'Your permission request was approved',
        intro: 'Your permission request has been finally approved. Supporting documents are removed from private storage after final approval; request metadata and audit history are kept.',
        rows: baseRows,
        notice: treatmentText(treatment) || undefined,
        actionLabel: 'View approved request',
        actionPath: requestPath,
      };
    case 'request_rejected':
      return {
        subject: `Permission request rejected: ${title}`,
        heading: 'Your permission request was rejected',
        intro: 'A reviewer recorded a rejection for your request. The remarks below explain the decision.',
        rows: baseRows,
        notice: 'Supporting documents are retained for a limited appeal window and then deleted automatically.',
        actionLabel: 'View decision',
        actionPath: requestPath,
      };
    case 'withdrawn':
      return {
        subject: `Request withdrawn by student: ${title}`,
        heading: 'A permission request was withdrawn',
        intro: `${student ? `${student} withdrew their` : 'The student withdrew their'} permission request. No further action is needed.`,
        rows: baseRows,
        notice: 'Supporting documents are deleted after the configured retention period.',
        actionLabel: 'View request',
        actionPath: requestPath,
      };
    case 'evidence_deletion_failed':
      return {
        subject: 'Action needed: evidence deletion job failed',
        heading: 'An evidence deletion job needs administrator attention',
        intro: 'A background job to delete private evidence exhausted its automatic retry attempts. The stored object may still exist.',
        rows: [
          ['Job', text(payload, 'job_id', '—')],
          ['Evidence', text(payload, 'evidence_id', '—')],
          ['Reason', humanize(text(payload, 'reason', 'unknown'))],
          ['Last error', text(payload, 'error', 'Unknown error')],
        ],
        notice: 'Check Storage and Edge Function logs, then retry the job from Administration → Evidence deletion. The request timeline records every attempt.',
        actionLabel: 'Open request',
        actionPath: requestPath,
      };
    default:
      return {
        subject: `Permission Portal update: ${title || humanize(template)}`,
        heading: humanize(template || 'Notification'),
        intro: 'There is an update on a permission request.',
        rows: baseRows,
        actionLabel: requestPath ? 'View request' : undefined,
        actionPath: requestPath || undefined,
      };
  }
}

export function renderNotificationEmail(input: {
  template: string;
  payload: NotificationPayload | null | undefined;
  requestId?: string | null;
  context: RenderContext;
}): RenderedEmail {
  const payload = (input.payload ?? {}) as NotificationPayload;
  const requestId = input.requestId ?? (typeof payload.request_id === 'string' ? payload.request_id : null);
  const ctx = input.context;
  const content = buildContent(input.template, payload, requestId, ctx);
  const college = ctx.collegeName || 'Permission Portal';
  const baseUrl = (ctx.appUrl || '').replace(/\/+$/, '');
  const actionUrl = content.actionPath && baseUrl ? `${baseUrl}${content.actionPath}` : '';

  const rowsHtml = content.rows
    .filter(([, value]) => value !== '')
    .map(
      ([label, value]) =>
        `<tr><td style="padding:6px 12px 6px 0;color:#64748b;font-size:13px;vertical-align:top;white-space:nowrap;">${escapeHtml(label)}</td><td style="padding:6px 0;color:#0f172a;font-size:13px;vertical-align:top;">${escapeHtml(value)}</td></tr>`,
    )
    .join('');
  const noticeHtml = content.notice
    ? `<p style="margin:16px 0 0;padding:12px 14px;border-radius:8px;background:#f8fafc;border:1px solid #e2e8f0;color:#475569;font-size:13px;line-height:1.5;">${escapeHtml(content.notice)}</p>`
    : '';
  const buttonHtml =
    actionUrl && content.actionLabel
      ? `<p style="margin:22px 0 0;"><a href="${escapeHtml(actionUrl)}" style="display:inline-block;padding:10px 18px;border-radius:8px;background:#4338ca;color:#ffffff;text-decoration:none;font-size:14px;font-weight:600;">${escapeHtml(content.actionLabel)}</a></p><p style="margin:10px 0 0;color:#94a3b8;font-size:12px;word-break:break-all;">${escapeHtml(actionUrl)}</p>`
      : '';

  const html = `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:0;background:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
    <div style="max-width:560px;margin:0 auto;padding:28px 16px;">
      <p style="margin:0 0 12px;color:#4338ca;font-size:13px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;">${escapeHtml(college)}</p>
      <div style="background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;padding:26px;">
        <h1 style="margin:0 0 10px;color:#0f172a;font-size:20px;line-height:1.3;">${escapeHtml(content.heading)}</h1>
        <p style="margin:0;color:#334155;font-size:14px;line-height:1.6;">${escapeHtml(content.intro)}</p>
        ${rowsHtml ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:18px 0 0;border-top:1px solid #e2e8f0;padding-top:8px;width:100%;">${rowsHtml}</table>` : ''}
        ${noticeHtml}
        ${buttonHtml}
      </div>
      <p style="margin:14px 4px 0;color:#94a3b8;font-size:11px;line-height:1.5;">Automated message from ${escapeHtml(college)}. Decisions and attendance outcomes are made only by authorised staff in the portal.</p>
    </div>
  </body>
</html>`;

  const lines: string[] = [content.heading, '', content.intro];
  const rowsText = content.rows.filter(([, value]) => value !== '').map(([label, value]) => `${label}: ${value}`);
  if (rowsText.length > 0) {
    lines.push('', ...rowsText);
  }
  if (content.notice) lines.push('', content.notice);
  if (actionUrl) lines.push('', `${content.actionLabel || 'Open'}: ${actionUrl}`);
  lines.push('', `— ${college} (automated message)`);

  return {
    subject: `[${college}] ${content.subject}`,
    html,
    text: lines.join('\n'),
  };
}
