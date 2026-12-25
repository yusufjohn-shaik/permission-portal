import { Badge, ToneBadge } from '@/components/ui/badge';
import {
  AI_STATUS_LABELS,
  AI_STATUS_TONES,
  ATTENDANCE_OUTCOME_LABELS,
  ATTENDANCE_OUTCOME_TONES,
  ATTENDANCE_TREATMENT_DESCRIPTIONS,
  ATTENDANCE_TREATMENT_LABELS,
  DELETION_JOB_STATUS_LABELS,
  DELETION_JOB_STATUS_TONES,
  EVIDENCE_STATUS_LABELS,
  EVIDENCE_STATUS_TONES,
  REQUEST_STATUS_LABELS,
  REQUEST_STATUS_TONES,
} from '@/lib/format';
import type {
  AiReviewStatus,
  AttendanceOutcome,
  AttendanceTreatment,
  DeletionJobStatus,
  EvidenceUploadStatus,
  RequestStatus,
} from '@/lib/types';

export function RequestStatusBadge({ status }: { status: RequestStatus }) {
  return <ToneBadge tone={REQUEST_STATUS_TONES[status] ?? 'slate'}>{REQUEST_STATUS_LABELS[status] ?? status}</ToneBadge>;
}

export function EvidenceStatusBadge({ status }: { status: EvidenceUploadStatus }) {
  return <ToneBadge tone={EVIDENCE_STATUS_TONES[status] ?? 'slate'}>{EVIDENCE_STATUS_LABELS[status] ?? status}</ToneBadge>;
}

export function AiStatusBadge({ status }: { status: AiReviewStatus }) {
  return <ToneBadge tone={AI_STATUS_TONES[status] ?? 'slate'}>{AI_STATUS_LABELS[status] ?? status}</ToneBadge>;
}

export function AttendanceOutcomeBadge({ outcome }: { outcome: AttendanceOutcome | null | undefined }) {
  if (!outcome) return <Badge tone="slate">Not recorded</Badge>;
  return <ToneBadge tone={ATTENDANCE_OUTCOME_TONES[outcome] ?? 'slate'}>{ATTENDANCE_OUTCOME_LABELS[outcome] ?? outcome}</ToneBadge>;
}

export function TreatmentBadge({ treatment }: { treatment: AttendanceTreatment | null | undefined }) {
  if (!treatment) return <Badge tone="slate">Unknown</Badge>;
  const tone = treatment === 'od_eligible' ? 'emerald' : treatment === 'excused_absence' ? 'sky' : 'slate';
  return (
    <span title={ATTENDANCE_TREATMENT_DESCRIPTIONS[treatment]}>
      <ToneBadge tone={tone}>{ATTENDANCE_TREATMENT_LABELS[treatment] ?? treatment}</ToneBadge>
    </span>
  );
}

export function DeletionJobStatusBadge({ status }: { status: DeletionJobStatus }) {
  return <ToneBadge tone={DELETION_JOB_STATUS_TONES[status] ?? 'slate'}>{DELETION_JOB_STATUS_LABELS[status] ?? status}</ToneBadge>;
}
