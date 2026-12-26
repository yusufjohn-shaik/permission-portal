import { useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  Clock,
  FileText,
  History,
  MapPin,
  Paperclip,
  Pencil,
  ShieldAlert,
  Trash2,
  Undo2,
  Upload,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  fetchCategories,
  getRequestDetail,
  listAttendanceForRequest,
  removeEvidence,
  uploadEvidenceFile,
  withdrawRequest,
  type RequestDetail,
} from '@/lib/api';
import { useAuth } from '@/context/auth';
import { usePublicSettingsQuery } from '@/hooks/useSettings';
import {
  ATTENDANCE_TREATMENT_DESCRIPTIONS,
  ATTENDANCE_TREATMENT_LABELS,
  STAGE_LABELS,
  APPROVAL_STEP_STATUS_LABELS,
} from '@/lib/format';
import {
  cn,
  errorMessage,
  formatBytes,
  formatDateTime,
  formatDurationHours,
  formatRelative,
  titleCase,
} from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Alert, DetailRow, EmptyState, PageHeader, PageLoader, Spinner } from '@/components/ui/misc';
import { RequestStatusBadge, EvidenceStatusBadge, AttendanceOutcomeBadge } from '@/components/StatusBadges';
import { EvidencePreviewDialog } from '@/components/EvidencePreviewDialog';
import { AiReviewCard } from '@/components/AiReviewCard';
import { ReviewActionDialog } from '@/components/ReviewActionDialog';

const EVENT_LABELS: Record<string, string> = {
  request_submitted: 'Submitted for review',
  coordinator_approved: 'Coordinator approved',
  coordinator_rejected: 'Coordinator rejected',
  dy_hod_approved: 'Deputy HoD approved',
  dy_hod_rejected: 'Deputy HoD rejected',
  request_approved: 'Request finally approved',
  request_rejected: 'Request rejected',
  request_escalated: 'Escalated to Deputy HoD',
  withdrawn: 'Withdrawn by student',
  request_updated: 'Request edited by student',
  evidence_stored: 'Supporting document stored',
  evidence_upload_rejected: 'Upload rejected',
  evidence_removal_requested: 'Removal of a document requested',
  evidence_deleted: 'Supporting document deleted',
  evidence_deletion_failed: 'Evidence deletion failed — retry scheduled',
  attendance_recorded: 'Attendance outcome recorded',
  attendance_updated: 'Attendance outcome updated',
  admin_override: 'Administrative override',
};

function eventTone(type: string) {
  if (/rejected|failed/.test(type)) return 'text-rose-600 bg-rose-50 border-rose-200';
  if (/approved|stored|recorded/.test(type)) return 'text-emerald-600 bg-emerald-50 border-emerald-200';
  if (/escalated/.test(type)) return 'text-violet-600 bg-violet-50 border-violet-200';
  if (/withdraw|updated|requested/.test(type)) return 'text-amber-700 bg-amber-50 border-amber-200';
  return 'text-slate-600 bg-slate-50 border-slate-200';
}

function EventIcon({ type }: { type: string }) {
  if (/rejected|failed|withdraw/.test(type)) return <XCircle className="size-3.5" />;
  if (/approved|stored|recorded|submitted/.test(type)) return <CheckCircle2 className="size-3.5" />;
  if (/escalated/.test(type)) return <ShieldAlert className="size-3.5" />;
  return <Clock className="size-3.5" />;
}

function EvidenceOwnerActions({
  request,
  evidenceId,
  onChanged,
}: {
  request: RequestDetail;
  evidenceId: string;
  onChanged: () => void;
}) {
  const [removing, setRemoving] = useState(false);
  const remove = async () => {
    if (!window.confirm('Remove this document? If it is already stored, the file will be deleted from storage.')) return;
    setRemoving(true);
    try {
      await removeEvidence(evidenceId);
      toast.success('Document removed');
      onChanged();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setRemoving(false);
    }
  };
  if (!(request.status === 'draft' || request.status === 'awaiting_coordinator')) return null;
  const evidence = request.request_evidence.find((e) => e.id === evidenceId);
  if (!evidence || evidence.upload_status === 'deletion_queued' || evidence.upload_status === 'deleted') return null;
  return (
    <Button variant="ghost" size="sm" onClick={() => void remove()} loading={removing} className="text-rose-600 hover:bg-rose-50">
      {!removing ? <Trash2 /> : null} Remove
    </Button>
  );
}

export function RequestDetailPage() {
  const { id } = useParams<{ id: string }>();
  const queryClient = useQueryClient();
  const auth = useAuth();
  const settingsQuery = usePublicSettingsQuery();
  const tz = settingsQuery.data?.collegeTimezone ?? 'Asia/Kolkata';
  const maxSize = settingsQuery.data?.maxUploadSizeBytes ?? 5 * 1024 * 1024;
  const allowedMime = settingsQuery.data?.allowedEvidenceMimeTypes ?? ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

  const [dialogMode, setDialogMode] = useState<'decide' | 'override' | null>(null);
  const [withdrawing, setWithdrawing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const detailQuery = useQuery({
    queryKey: ['request', id],
    queryFn: () => getRequestDetail(id!),
    enabled: Boolean(id),
  });
  const categoriesQuery = useQuery({ queryKey: ['categories', 'all'], queryFn: () => fetchCategories(false), staleTime: 5 * 60_000 });
  const attendanceQuery = useQuery({
    queryKey: ['request-attendance', id],
    queryFn: () => listAttendanceForRequest(id!),
    enabled: Boolean(id),
  });

  const request = detailQuery.data;
  const category = useMemo(() => categoriesQuery.data?.find((c) => c.id === request?.permission_type_id), [categoriesQuery.data, request?.permission_type_id]);

  if (detailQuery.isLoading) return <PageLoader label="Loading request…" />;
  if (detailQuery.isError || !request) {
    return (
      <div className="space-y-4">
        <Alert tone="error" title="Request unavailable">
          {(detailQuery.error as Error | null)?.message ?? 'This request does not exist, or you do not have permission to view it.'}
        </Alert>
        <Button asChild variant="outline">
          <Link to="/">
            <ArrowLeft /> Back
          </Link>
        </Button>
      </div>
    );
  }

  const userId = auth.context?.profile?.id;
  const isOwner = request.student_id === userId;
  const canEdit = isOwner && (request.status === 'draft' || request.status === 'awaiting_coordinator');
  const canWithdraw = isOwner && (request.status === 'draft' || request.status === 'awaiting_coordinator' || request.status === 'awaiting_dy_hod');
  const canReview =
    !isOwner &&
    (request.status === 'awaiting_coordinator' || request.status === 'awaiting_dy_hod') &&
    (auth.hasRole('coordinator', 'dy_hod', 'super_admin'));
  const canOverride =
    auth.hasRole('super_admin') &&
    (request.status === 'awaiting_coordinator' || request.status === 'awaiting_dy_hod');
  const policySnapshot = (request.policy_snapshot ?? {}) as Record<string, any>;
  const treatment = policySnapshot.attendance_treatment as string | undefined;
  // Staff accounts carry the base `faculty` role by default, so a reviewer who
  // also teaches must still be able to inspect evidence for requests they can
  // review. Only a faculty-only viewer is restricted to the privacy-limited
  // session view. The database RPC/RLS remains the authoritative check.
  const isReviewer = auth.hasRole('coordinator', 'dy_hod', 'super_admin');
  const canSeeEvidence = isOwner || isReviewer;
  const visibleEvidence = canSeeEvidence ? request.request_evidence.filter((e) => e.upload_status !== 'invalid') : [];
  const storedCount = request.request_evidence.filter((e) => e.upload_status === 'stored').length;
  const maxFiles = category?.max_evidence_files ?? 5;
  const requiresEvidence = category?.requires_evidence ?? false;
  const canUpload = canEdit;
  const remainingSlots = Math.max(0, maxFiles - storedCount);

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['request', request.id] }),
      queryClient.invalidateQueries({ queryKey: ['requests'] }),
    ]);
  };

  const handleWithdraw = async () => {
    if (!window.confirm('Withdraw this request? Reviewers will no longer act on it and this cannot be undone.')) return;
    setWithdrawing(true);
    try {
      await withdrawRequest(request.id);
      toast.success('Request withdrawn');
      await refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setWithdrawing(false);
    }
  };

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploadError(null);
    const list = Array.from(files);
    if (list.length > remainingSlots) {
      setUploadError(`This category allows at most ${maxFiles} file${maxFiles === 1 ? '' : 's'}. ${remainingSlots} slot${remainingSlots === 1 ? '' : 's'} remaining.`);
      return;
    }
    setUploading(true);
    let uploaded = 0;
    try {
      for (const file of list) {
        if (file.size > maxSize) throw new Error(`“${file.name}” is ${formatBytes(file.size)}. The maximum size is ${formatBytes(maxSize)}.`);
        if (file.type && !allowedMime.includes(file.type)) {
          throw new Error(`“${file.name}” has an unsupported type (${file.type}). Allowed: ${allowedMime.join(', ')}.`);
        }
        const result = await uploadEvidenceFile(request.id, file);
        uploaded += 1;
        if (result.review_status === 'inconclusive') {
          toast.warning(`“${file.name}” uploaded — the automated pre-check was inconclusive and a reviewer will look at it.`);
        } else if (result.review_status === 'failed') {
          toast.warning(`“${file.name}” uploaded, but the automated pre-check could not run.`);
        } else {
          toast.success(`“${file.name}” uploaded`);
        }
      }
    } catch (err) {
      const message = errorMessage(err);
      setUploadError(uploaded > 0 ? `${uploaded} file(s) uploaded. Then: ${message}` : message);
      toast.error(message);
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
      await refresh();
    }
  };

  const customEntries = Object.entries((request.custom_fields ?? {}) as Record<string, unknown>);
  const stepLabel = request.status === 'awaiting_dy_hod' ? 'Deputy HoD' : 'Coordinator';

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2 text-sm text-slate-500">
        <Link to="/" className="inline-flex items-center gap-1 hover:text-slate-800">
          <ArrowLeft className="size-4" /> Back
        </Link>
      </div>

      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-2">
            {request.title || 'Untitled draft'} <RequestStatusBadge status={request.status} />
          </span>
        }
        description={
          <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span>{request.permission_types?.name ?? category?.name ?? 'Permission request'}</span>
            <span aria-hidden>·</span>
            <span>{request.student?.full_name ?? auth.context?.profile?.full_name}{request.student?.roll_number ? ` (${request.student.roll_number})` : ''}</span>
            <span aria-hidden>·</span>
            <span>Updated {formatRelative(request.updated_at)}</span>
          </span>
        }
        actions={
          <>
            {canEdit ? (
              <Button asChild variant="outline">
                <Link to={`/student/requests/${request.id}/edit`}>
                  <Pencil /> Edit
                </Link>
              </Button>
            ) : null}
            {canWithdraw ? (
              <Button variant="outline" onClick={() => void handleWithdraw()} loading={withdrawing} className="text-rose-600 hover:bg-rose-50">
                {!withdrawing ? <Undo2 /> : null} Withdraw
              </Button>
            ) : null}
            {canReview ? (
              <Button onClick={() => setDialogMode('decide')}>
                <CheckCircle2 /> Review request
              </Button>
            ) : null}
            {canOverride ? (
              <Button variant="outline" onClick={() => setDialogMode('override')}>
                <ShieldAlert /> Override
              </Button>
            ) : null}
          </>
        }
      />

      {request.status === 'draft' ? (
        <Alert tone="info" title="This is a draft">
          Drafts are only visible to you. Upload any required supporting documents{requiresEvidence ? ' (at least one is required)' : ''}, then submit the request from the edit page.
        </Alert>
      ) : null}
      {request.status === 'rejected' ? (
        <Alert tone="error" title="This request was rejected">
          {request.approval_steps.find((s) => s.status === 'rejected')?.decision_remarks ?? 'No remarks were recorded.'}
        </Alert>
      ) : null}
      {request.status === 'withdrawn' ? <Alert tone="warning">This request was withdrawn by the student and is closed.</Alert> : null}
      {request.status === 'awaiting_coordinator' && request.approval_steps.length === 0 && !isOwner ? (
        <Alert tone="warning" title="No approval step is configured">
          The request is awaiting coordinator review but no active coordinator step was found for this category. A Super Admin may need to assign a coordinator role.
        </Alert>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="space-y-5">
          <Card>
            <CardHeader>
              <CardTitle>Request details</CardTitle>
              <CardDescription>Submitted {request.submitted_at ? formatDateTime(request.submitted_at, tz) : 'as a draft'}</CardDescription>
            </CardHeader>
            <CardContent>
              <dl className="divide-y divide-slate-100">
                <DetailRow label="Category">{request.permission_types?.name ?? category?.name ?? '—'}</DetailRow>
                <DetailRow label="Reason">
                  <p className="whitespace-pre-wrap leading-relaxed">{request.reason}</p>
                </DetailRow>
                <DetailRow label="Permission period">
                  <p className="font-medium text-slate-900">{formatDateTime(request.permission_start, tz)}</p>
                  <p className="text-slate-500">to {formatDateTime(request.permission_end, tz)}</p>
                  <p className="mt-1 text-xs text-slate-500">Duration: {formatDurationHours(request.requested_duration_hours)}</p>
                </DetailRow>
                {request.event_name ? <DetailRow label="Event / activity">{request.event_name}</DetailRow> : null}
                {request.organizer ? <DetailRow label="Organizer">{request.organizer}</DetailRow> : null}
                {request.venue ? (
                  <DetailRow label="Venue">
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="size-3.5 text-slate-400" /> {request.venue}
                    </span>
                  </DetailRow>
                ) : null}
                {request.event_start_date || request.event_end_date ? (
                  <DetailRow label="Event dates">
                    {request.event_start_date ?? '—'} → {request.event_end_date ?? request.event_start_date}
                  </DetailRow>
                ) : null}
                {request.event_url ? (
                  <DetailRow label="Event website">
                    <a href={request.event_url} target="_blank" rel="noopener noreferrer" className="break-all text-brand-600 hover:underline">
                      {request.event_url}
                    </a>
                  </DetailRow>
                ) : null}
                {customEntries.map(([key, value]) => {
                  const field = category?.fields.find((f) => f.field_key === key);
                  if (value === null || value === undefined || value === '') return null;
                  return (
                    <DetailRow key={key} label={field?.label ?? titleCase(key)}>
                      {typeof value === 'boolean' ? (value ? 'Yes' : 'No') : String(value)}
                    </DetailRow>
                  );
                })}
              </dl>
            </CardContent>
          </Card>

          {/* Evidence */}
          <Card>
            <CardHeader className="flex-row items-start justify-between gap-2">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <Paperclip className="size-4 text-slate-400" /> Supporting documents
                </CardTitle>
                <CardDescription>
                  {requiresEvidence ? 'At least one document is required for this category.' : 'Documents are optional for this category.'} Stored privately; access
                  is logged. Files are deleted automatically after the approval decision{request.status === 'rejected' ? ' or retention period' : ''}.
                </CardDescription>
              </div>
              {requiresEvidence ? (
                <Badge tone={storedCount > 0 ? 'emerald' : request.status === 'draft' ? 'amber' : 'rose'}>
                  {storedCount > 0 ? 'Requirement met' : 'Required'}
                </Badge>
              ) : null}
            </CardHeader>
            <CardContent className="space-y-4">
              {uploadError ? <Alert tone="error">{uploadError}</Alert> : null}

              {canUpload ? (
                <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/60 p-4">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-800">
                        {remainingSlots > 0 ? `Upload a document (${storedCount}/${maxFiles} used)` : `File limit reached (${maxFiles})`}
                      </p>
                      <p className="mt-0.5 text-xs leading-relaxed text-slate-500">
                        {allowedMime.map((m) => m.split('/')[1]?.toUpperCase() ?? m).join(', ')} · up to {formatBytes(maxSize)} per file
                      </p>
                    </div>
                    <input
                      ref={fileInputRef}
                      type="file"
                      multiple
                      accept={allowedMime.join(',')}
                      className="sr-only"
                      onChange={(e) => void handleFiles(e.target.files)}
                      disabled={uploading || remainingSlots === 0}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      disabled={uploading || remainingSlots === 0}
                      loading={uploading}
                      onClick={() => fileInputRef.current?.click()}
                    >
                      {!uploading ? <Upload /> : null}
                      {uploading ? 'Uploading…' : 'Choose files'}
                    </Button>
                  </div>
                  {uploading ? (
                    <p className="mt-3 flex items-center gap-2 text-xs text-slate-500">
                      <Spinner className="size-3.5" /> Uploading and validating your document. This can take a few seconds.
                    </p>
                  ) : null}
                </div>
              ) : null}

              {visibleEvidence.length === 0 ? (
                <EmptyState
                  className="py-8"
                  icon={<FileText className="size-5" />}
                  title={canSeeEvidence ? 'No supporting documents' : 'Supporting documents are private'}
                  description={
                    !canSeeEvidence
                      ? 'Faculty-only access does not include evidence files. The student, assigned reviewers and administrators can open the proof from this page.'
                      : request.request_evidence.length > 0
                        ? 'All previously uploaded documents have been removed or deleted.'
                        : canUpload
                          ? 'Attach the required documents before submitting this request.'
                          : 'No documents were attached to this request.'
                  }
                />
              ) : (
                <ul className="space-y-3">
                  {visibleEvidence.map((ev) => (
                    <li key={ev.id} className="rounded-xl border border-slate-200 bg-white p-3">
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                        <div className="flex min-w-0 items-start gap-3">
                          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-500">
                            <FileText className="size-4" />
                          </span>
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium text-slate-900">{ev.original_filename ?? 'Supporting document'}</p>
                            <p className="mt-0.5 text-xs text-slate-500">
                              {ev.original_filename ? `${ev.declared_mime_type} · ${formatBytes(ev.size_bytes)} · ` : ''}uploaded {formatRelative(ev.created_at)}
                            </p>
                            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                              <EvidenceStatusBadge status={ev.upload_status} />
                              {ev.upload_status === 'deleted' ? <span className="text-[11px] text-slate-400">Deleted {ev.deleted_at ? formatRelative(ev.deleted_at) : ''}</span> : null}
                              {ev.upload_status === 'pending_upload' ? (
                                <span className="text-[11px] text-slate-400">Upload was not completed. It will expire automatically or can be removed.</span>
                              ) : null}
                            </div>
                          </div>
                        </div>
                        <div className="flex shrink-0 flex-wrap items-center gap-1">
                          {ev.upload_status === 'stored' ? (
                            <EvidencePreviewDialog
                              evidenceId={ev.id}
                              filename={ev.original_filename}
                              mimeType={ev.detected_mime_type ?? ev.declared_mime_type}
                              sizeBytes={ev.size_bytes}
                            />
                          ) : null}
                          {isOwner && canUpload ? <EvidenceOwnerActions request={request} evidenceId={ev.id} onChanged={() => void refresh()} /> : null}
                        </div>
                      </div>
                      {request.evidence_reviews
                        .filter((r) => r.evidence_id === ev.id)
                        .slice(0, 1)
                        .map((review) => (
                          <AiReviewCard key={review.id} review={review} />
                        ))}
                      {ev.ai_status !== 'not_started' && !request.evidence_reviews.some((r) => r.evidence_id === ev.id) ? (
                        <p className="mt-2 text-xs text-slate-400">
                          Automated pre-check status: {ev.ai_status}.
                        </p>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}

              {request.request_evidence.some((e) => e.upload_status === 'deleted') && visibleEvidence.some((e) => e.upload_status !== 'deleted') ? (
                <details className="text-xs text-slate-500">
                  <summary className="cursor-pointer select-none font-medium">Previously deleted documents ({request.request_evidence.filter((e) => e.upload_status === 'deleted').length})</summary>
                  <ul className="mt-2 space-y-1 pl-4">
                    {request.request_evidence
                      .filter((e) => e.upload_status === 'deleted')
                      .map((e) => (
                        <li key={e.id} className="list-disc">
                          {e.declared_mime_type} · {formatBytes(e.size_bytes)} · deleted {e.deleted_at ? formatRelative(e.deleted_at) : ''} · metadata retained for audit
                        </li>
                      ))}
                  </ul>
                </details>
              ) : null}
            </CardContent>
          </Card>

          {/* Timeline */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <History className="size-4 text-slate-400" /> History
              </CardTitle>
              <CardDescription>Every workflow event is recorded in an append-only log.</CardDescription>
            </CardHeader>
            <CardContent>
              {request.request_events.length === 0 ? (
                <p className="text-sm text-slate-500">No events recorded yet.</p>
              ) : (
                <ol className="space-y-3">
                  {request.request_events.map((ev) => (
                    <li key={ev.id} className="flex gap-3">
                      <span className={cn('mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full border', eventTone(ev.event_type))}>
                        <EventIcon type={ev.event_type} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-slate-800">{EVENT_LABELS[ev.event_type] ?? titleCase(ev.event_type)}</p>
                        <p className="text-xs text-slate-500">
                          {ev.actor_role ? titleCase(ev.actor_role) : 'System'} · {formatDateTime(ev.created_at, tz)} · {formatRelative(ev.created_at)}
                        </p>
                        {ev.metadata && Object.keys(ev.metadata as object).length > 0 && ev.event_type !== 'evidence_stored' ? (
                          <p className="mt-0.5 break-words text-xs text-slate-400">
                            {Object.entries(ev.metadata as Record<string, unknown>)
                              .filter(([, v]) => v !== null && v !== undefined && typeof v !== 'object')
                              .map(([k, v]) => `${titleCase(k)}: ${String(v)}`)
                              .join(' · ')}
                          </p>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Sidebar */}
        <aside className="space-y-5 lg:sticky lg:top-20 lg:self-start">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <CalendarClock className="size-4 text-slate-400" /> Approval progress
              </CardTitle>
              <CardDescription>
                {request.status === 'draft'
                  ? 'Not submitted yet.'
                  : request.status === 'awaiting_coordinator'
                    ? `Awaiting ${stepLabel} review.`
                    : request.status === 'awaiting_dy_hod'
                      ? 'Awaiting Deputy HoD review.'
                      : request.status === 'withdrawn'
                        ? 'Withdrawn before a final decision.'
                        : `Final decision: ${titleCase(request.status)}.`}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {request.approval_steps.length === 0 ? (
                <p className="text-xs leading-relaxed text-slate-500">Approval steps are created when the request is submitted.</p>
              ) : (
                <ol className="space-y-3">
                  {request.approval_steps.map((step) => (
                    <li key={step.id} className="rounded-lg border border-slate-200 p-3">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-medium text-slate-800">
                          {step.step_number}. {STAGE_LABELS[step.stage] ?? titleCase(step.stage)}
                        </p>
                        <ToneStepBadge status={step.status} />
                      </div>
                      {step.is_override ? (
                        <p className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-amber-700">
                          <ShieldAlert className="size-3" /> Administrative override
                        </p>
                      ) : null}
                      {step.decided_at ? (
                        <p className="mt-1 text-xs text-slate-500">
                          {formatDateTime(step.decided_at, tz)} · {APPROVAL_STEP_STATUS_LABELS[step.status]}
                        </p>
                      ) : null}
                      {step.decision_remarks ? (
                        <p className="mt-1.5 whitespace-pre-wrap rounded bg-slate-50 px-2 py-1.5 text-xs leading-relaxed text-slate-600">{step.decision_remarks}</p>
                      ) : null}
                    </li>
                  ))}
                </ol>
              )}
              <dl className="divide-y divide-slate-100 border-t border-slate-100 pt-1">
                <DetailRow label="Submitted">{request.submitted_at ? formatDateTime(request.submitted_at, tz) : '—'}</DetailRow>
                <DetailRow label="Escalation">
                  {request.requires_dy_hod
                    ? 'Required — duration exceeds the category threshold'
                    : policySnapshot.escalation_enabled
                      ? 'Not required for this duration'
                      : 'Disabled for this category'}
                </DetailRow>
                {request.final_decided_at ? <DetailRow label="Final decision">{formatDateTime(request.final_decided_at, tz)}</DetailRow> : null}
                {request.withdrawn_at ? <DetailRow label="Withdrawn">{formatDateTime(request.withdrawn_at, tz)}</DetailRow> : null}
              </dl>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Attendance treatment</CardTitle>
              <CardDescription>Set by the category policy when you submitted.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {treatment ? (
                <>
                  <Badge tone={treatment === 'od_eligible' ? 'emerald' : treatment === 'excused_absence' ? 'sky' : 'slate'}>
                    {ATTENDANCE_TREATMENT_LABELS[treatment as keyof typeof ATTENDANCE_TREATMENT_LABELS] ?? titleCase(treatment)}
                  </Badge>
                  <p className="text-xs leading-relaxed text-slate-500">
                    {ATTENDANCE_TREATMENT_DESCRIPTIONS[treatment as keyof typeof ATTENDANCE_TREATMENT_DESCRIPTIONS] ?? ''}
                  </p>
                </>
              ) : (
                <p className="text-xs leading-relaxed text-slate-500">
                  A policy snapshot is stored when the request is submitted. Approval never changes attendance automatically.
                </p>
              )}
              {attendanceQuery.data && attendanceQuery.data.length > 0 ? (
                <div className="space-y-2 border-t border-slate-100 pt-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Recorded outcomes</p>
                  {attendanceQuery.data.map((record) => (
                    <div key={record.id} className="rounded-lg border border-slate-200 p-2.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-slate-700">
                          {record.session ? `${record.session.session_date} · Period ${record.session.period_number}` : 'Class session'}
                        </span>
                        <AttendanceOutcomeBadge outcome={record.outcome} />
                      </div>
                      {record.remarks ? <p className="mt-1 text-slate-500">{record.remarks}</p> : null}
                    </div>
                  ))}
                </div>
              ) : null}
            </CardContent>
          </Card>
        </aside>
      </div>

      {dialogMode ? (
        <ReviewActionDialog
          request={request}
          open={Boolean(dialogMode)}
          onOpenChange={(open) => setDialogMode(open ? dialogMode : null)}
          mode={dialogMode}
        />
      ) : null}
    </div>
  );
}

function ToneStepBadge({ status }: { status: string }) {
  const tone = status === 'approved' ? 'emerald' : status === 'rejected' ? 'rose' : status === 'cancelled' ? 'slate' : 'amber';
  return <Badge tone={tone as any}>{APPROVAL_STEP_STATUS_LABELS[status] ?? titleCase(status)}</Badge>;
}
