import type {
  AiReviewStatus,
  AttendanceOutcome,
  AttendanceTreatment,
  DeletionJobStatus,
  EvidenceUploadStatus,
  RequestStatus,
} from './types';

export const REQUEST_STATUS_LABELS: Record<RequestStatus, string> = {
  draft: 'Draft',
  awaiting_coordinator: 'Awaiting Coordinator',
  awaiting_dy_hod: 'Awaiting Deputy HoD',
  approved: 'Approved',
  rejected: 'Rejected',
  withdrawn: 'Withdrawn',
};

export type BadgeTone = 'slate' | 'amber' | 'violet' | 'emerald' | 'rose' | 'sky' | 'indigo';

export const REQUEST_STATUS_TONES: Record<RequestStatus, BadgeTone> = {
  draft: 'slate',
  awaiting_coordinator: 'amber',
  awaiting_dy_hod: 'violet',
  approved: 'emerald',
  rejected: 'rose',
  withdrawn: 'slate',
};

export const EVIDENCE_STATUS_LABELS: Record<EvidenceUploadStatus, string> = {
  pending_upload: 'Uploading…',
  stored: 'Stored',
  invalid: 'Invalid',
  deletion_queued: 'Deletion queued',
  deleted: 'Deleted',
};

export const EVIDENCE_STATUS_TONES: Record<EvidenceUploadStatus, BadgeTone> = {
  pending_upload: 'amber',
  stored: 'emerald',
  invalid: 'rose',
  deletion_queued: 'amber',
  deleted: 'slate',
};

export const AI_STATUS_LABELS: Record<AiReviewStatus, string> = {
  not_started: 'Not analysed',
  pending: 'Analysis pending',
  completed: 'Automated pre-check done',
  failed: 'Pre-check failed',
  inconclusive: 'Pre-check inconclusive',
};

export const AI_STATUS_TONES: Record<AiReviewStatus, BadgeTone> = {
  not_started: 'slate',
  pending: 'sky',
  completed: 'emerald',
  failed: 'rose',
  inconclusive: 'amber',
};

export const ATTENDANCE_TREATMENT_LABELS: Record<AttendanceTreatment, string> = {
  notify_only: 'Notify only',
  od_eligible: 'OD eligible',
  excused_absence: 'Excused absence',
};

export const ATTENDANCE_TREATMENT_DESCRIPTIONS: Record<AttendanceTreatment, string> = {
  notify_only:
    'Faculty are informed that the student is on approved permission. No attendance outcome can be recorded.',
  od_eligible:
    'Faculty may mark the student On Duty (OD) or record that the OD was not accepted, with remarks.',
  excused_absence:
    'Faculty may record the absence as excused or not accepted, with remarks.',
};

export const ATTENDANCE_OUTCOME_LABELS: Record<AttendanceOutcome, string> = {
  od_marked: 'On Duty marked',
  excused_absence: 'Excused absence',
  not_accepted: 'Not accepted',
};

export const ATTENDANCE_OUTCOME_TONES: Record<AttendanceOutcome, BadgeTone> = {
  od_marked: 'emerald',
  excused_absence: 'sky',
  not_accepted: 'rose',
};

export const DELETION_JOB_STATUS_LABELS: Record<DeletionJobStatus, string> = {
  pending: 'Pending',
  processing: 'Processing',
  completed: 'Completed',
  failed: 'Failed',
  abandoned: 'Abandoned',
};

export const DELETION_JOB_STATUS_TONES: Record<DeletionJobStatus, BadgeTone> = {
  pending: 'amber',
  processing: 'sky',
  completed: 'emerald',
  failed: 'rose',
  abandoned: 'slate',
};

export const DELETION_REASON_LABELS: Record<string, string> = {
  final_approved: 'Final approval',
  rejected_retention: 'Rejected (retention expired)',
  withdrawn_retention: 'Withdrawn (retention expired)',
  student_removed: 'Removed by student',
  abandoned_upload: 'Abandoned / invalid upload',
};

export const NOTIFICATION_TEMPLATE_LABELS: Record<string, string> = {
  coordinator_review_required: 'New request awaiting your review',
  dy_hod_review_required: 'Escalated request awaiting your review',
  coordinator_approved: 'Coordinator approved — forwarded to Deputy HoD',
  final_approved: 'Permission request approved',
  request_rejected: 'Permission request rejected',
  withdrawn: 'Request withdrawn by student',
  evidence_deletion_failed: 'Evidence deletion failed',
};

export const NOTIFICATION_STATUS_LABELS: Record<string, string> = {
  pending: 'Pending',
  sending: 'Sending',
  sent: 'Sent',
  failed: 'Failed',
  cancelled: 'Cancelled',
};

export const STAGE_LABELS: Record<string, string> = {
  coordinator: 'Coordinator review',
  dy_hod: 'Deputy HoD review',
};

export const APPROVAL_STEP_STATUS_LABELS: Record<string, string> = {
  pending: 'Pending',
  approved: 'Approved',
  rejected: 'Rejected',
  cancelled: 'Cancelled',
};

export const FIELD_TYPE_LABELS: Record<string, string> = {
  text: 'Short text',
  textarea: 'Long text',
  number: 'Number',
  date: 'Date',
  url: 'URL',
  select: 'Dropdown',
  checkbox: 'Checkbox',
  email: 'Email',
};

export const ALLOWED_ATTENDANCE_OUTCOMES: Record<AttendanceTreatment, AttendanceOutcome[]> = {
  notify_only: [],
  od_eligible: ['od_marked', 'not_accepted'],
  excused_absence: ['excused_absence', 'not_accepted'],
};
