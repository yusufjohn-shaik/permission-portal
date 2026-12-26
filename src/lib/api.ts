import { supabase, EVIDENCE_BUCKET } from './supabase';
import type { RequestStatus, Tables, Views } from './types';
import { edgeFunctionError, errorMessage } from './utils';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function unwrap<T>(result: { data: T | null; error: any }): T {
  if (result.error) throw new Error(errorMessage(result.error));
  return result.data as T;
}

async function callFunction<T>(name: string, body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke(name, { body });
  if (error) {
    const msg = await edgeFunctionError(error);
    throw new Error(msg);
  }
  if (data && typeof data === 'object' && 'error' in (data as Record<string, unknown>)) {
    throw new Error(String((data as Record<string, unknown>).error));
  }
  return data as T;
}

// ---------------------------------------------------------------------------
// Shared types for joined queries
// ---------------------------------------------------------------------------
export interface StudentBrief {
  full_name: string;
  roll_number: string | null;
  email: string;
}

export interface RequestListRow extends Tables<'permission_requests'> {
  permission_types: { name: string; code: string } | null;
  student: StudentBrief | null;
}

export interface RequestDetail extends Omit<RequestListRow, 'permission_types'> {
  permission_types: Tables<'permission_types'> | null;
  approval_steps: Tables<'approval_steps'>[];
  request_evidence: Tables<'request_evidence'>[];
  evidence_reviews: Tables<'evidence_reviews'>[];
  request_events: Tables<'request_events'>[];
}

export type CategoryField = Tables<'permission_type_fields'>;
export type ApprovalPolicy = Tables<'approval_policies'>;

export interface Category extends Tables<'permission_types'> {
  fields: CategoryField[];
  policy: ApprovalPolicy | null;
}

export interface AuthorizedUpload {
  evidence_id: string;
  storage_path: string;
  max_size_bytes: number;
}

export interface EvidenceUploadResult {
  ok: boolean;
  evidence_id: string;
  upload_status: string;
  ai_status?: string;
  review_status?: string;
}

export interface AttendanceRecordDetail extends Tables<'permission_attendance_records'> {
  session: { session_date: string; period_number: number; start_time: string; end_time: string; room: string | null } | null;
}

export async function listAttendanceForRequest(requestId: string): Promise<AttendanceRecordDetail[]> {
  const res = await supabase
    .from('permission_attendance_records')
    .select('*, session:class_sessions!permission_attendance_records_session_id_fkey(session_date, period_number, start_time, end_time, room)')
    .eq('request_id', requestId)
    .order('updated_at', { ascending: false });
  return unwrap(res) as unknown as AttendanceRecordDetail[];
}

export interface AttendanceRecordWithRelations extends Tables<'permission_attendance_records'> {
  student: { full_name: string; roll_number: string | null } | null;
  request: { title: string; permission_start: string; permission_end: string; permission_type_id: string } | null;
  session: { session_date: string; period_number: number; start_time: string; end_time: string } | null;
}

// ---------------------------------------------------------------------------
// Categories & policies
// ---------------------------------------------------------------------------
const REQUEST_LIST_SELECT =
  '*, permission_types(name, code), student:profiles!permission_requests_student_id_fkey(full_name, roll_number, email)';

const REQUEST_DETAIL_SELECT =
  '*, permission_types(*), student:profiles!permission_requests_student_id_fkey(full_name, roll_number, email), approval_steps(*), request_evidence(*), evidence_reviews(*), request_events(*)';

export async function fetchCategories(activeOnly = false): Promise<Category[]> {
  const [typesRes, fieldsRes, policiesRes] = await Promise.all([
    supabase.from('permission_types').select('*').order('sort_order').order('name'),
    supabase.from('permission_type_fields').select('*').order('sort_order').order('field_key'),
    supabase.from('approval_policies').select('*'),
  ]);
  const types = unwrap(typesRes) as Tables<'permission_types'>[];
  const fields = unwrap(fieldsRes) as CategoryField[];
  const policies = unwrap(policiesRes) as ApprovalPolicy[];
  return types
    .filter((t) => (activeOnly ? t.is_active : true))
    .map((t) => ({
      ...t,
      fields: fields.filter((f) => f.permission_type_id === t.id),
      policy: policies.find((p) => p.permission_type_id === t.id) ?? null,
    }));
}

// ---------------------------------------------------------------------------
// Student requests
// ---------------------------------------------------------------------------
export async function listMyRequests(): Promise<RequestListRow[]> {
  const res = await supabase
    .from('permission_requests')
    .select(REQUEST_LIST_SELECT)
    .order('created_at', { ascending: false })
    .limit(200);
  return unwrap(res) as unknown as RequestListRow[];
}

export async function listRequests(options: { statuses?: RequestStatus[]; limit?: number } = {}): Promise<RequestListRow[]> {
  let query = supabase
    .from('permission_requests')
    .select(REQUEST_LIST_SELECT)
    .neq('status', 'draft')
    .order('submitted_at', { ascending: false })
    .limit(options.limit ?? 200);
  if (options.statuses && options.statuses.length > 0) query = query.in('status', options.statuses);
  const res = await query;
  return unwrap(res) as unknown as RequestListRow[];
}

export async function listReviewQueue(): Promise<RequestListRow[]> {
  const res = await supabase
    .from('permission_requests')
    .select(REQUEST_LIST_SELECT)
    .in('status', ['awaiting_coordinator', 'awaiting_dy_hod'])
    .order('submitted_at', { ascending: true })
    .limit(200);
  return unwrap(res) as unknown as RequestListRow[];
}

export async function getRequestDetail(id: string): Promise<RequestDetail> {
  const res = await supabase.from('permission_requests').select(REQUEST_DETAIL_SELECT).eq('id', id).maybeSingle();
  const row = unwrap(res) as unknown as RequestDetail | null;
  if (!row) throw new Error('Request not found, or you do not have access to it.');
  row.approval_steps = [...(row.approval_steps ?? [])].sort((a, b) => a.step_number - b.step_number);
  row.request_evidence = [...(row.request_evidence ?? [])].sort(
    (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
  );
  row.evidence_reviews = [...(row.evidence_reviews ?? [])].sort(
    (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
  );
  row.request_events = [...(row.request_events ?? [])].sort(
    (a, b) => Number(a.id) - Number(b.id),
  );
  return row;
}

export async function saveDraft(payload: Record<string, unknown>, requestId?: string): Promise<Tables<'permission_requests'>> {
  const res = await supabase.rpc('save_permission_draft', {
    p_payload: payload as any,
    ...(requestId ? { p_request_id: requestId } : {}),
  });
  return unwrap(res) as Tables<'permission_requests'>;
}

export async function updateRequest(requestId: string, payload: Record<string, unknown>): Promise<Tables<'permission_requests'>> {
  const res = await supabase.rpc('update_permission_request', { p_request_id: requestId, p_payload: payload as any });
  return unwrap(res) as Tables<'permission_requests'>;
}

export async function submitRequest(requestId: string): Promise<Tables<'permission_requests'>> {
  const res = await supabase.rpc('submit_permission_request', { p_request_id: requestId });
  return unwrap(res) as Tables<'permission_requests'>;
}

export async function withdrawRequest(requestId: string): Promise<Tables<'permission_requests'>> {
  const res = await supabase.rpc('withdraw_permission_request', { p_request_id: requestId });
  return unwrap(res) as Tables<'permission_requests'>;
}

export async function decideRequest(
  requestId: string,
  decision: 'approved' | 'rejected',
  remarks: string | null,
): Promise<Tables<'permission_requests'>> {
  const res = await supabase.rpc('decide_permission_request', {
    p_request_id: requestId,
    p_decision: decision,
    p_remarks: remarks ?? undefined,
  });
  return unwrap(res) as Tables<'permission_requests'>;
}

export async function adminOverrideRequest(
  requestId: string,
  decision: 'approved' | 'rejected',
  overrideReason: string,
  remarks: string | null,
): Promise<Tables<'permission_requests'>> {
  const res = await supabase.rpc('admin_override_request', {
    p_request_id: requestId,
    p_decision: decision,
    p_override_reason: overrideReason,
    p_remarks: remarks ?? undefined,
  });
  return unwrap(res) as Tables<'permission_requests'>;
}

// ---------------------------------------------------------------------------
// Evidence
// ---------------------------------------------------------------------------
export async function authorizeEvidenceUpload(
  requestId: string,
  file: { name: string; type: string; size: number },
): Promise<AuthorizedUpload> {
  const res = await supabase.rpc('authorize_evidence_upload', {
    p_request_id: requestId,
    p_filename: file.name,
    p_mime_type: file.type || 'application/octet-stream',
    p_size_bytes: file.size,
  });
  return unwrap(res) as unknown as AuthorizedUpload;
}

export async function removeEvidence(evidenceId: string): Promise<void> {
  const res = await supabase.rpc('remove_evidence', { p_evidence_id: evidenceId });
  if (res.error) throw new Error(errorMessage(res.error));
}

/**
 * Full upload flow:
 *   1. DB authorises the upload and reserves a private random storage path
 *   2. create-upload-url Edge Function returns a short-lived signed upload token
 *   3. Browser uploads directly to Supabase Storage
 *   4. analyze-evidence Edge Function validates the content, marks it stored and
 *      runs the optional advisory AI pre-check
 */
export async function uploadEvidenceFile(requestId: string, file: File): Promise<EvidenceUploadResult> {
  const auth = await authorizeEvidenceUpload(requestId, file);
  let uploadPath = auth.storage_path;
  try {
    const signed = await callFunction<{ path: string; token: string }>('create-upload-url', {
      evidence_id: auth.evidence_id,
    });
    uploadPath = signed.path;
    const { error } = await supabase.storage
      .from(EVIDENCE_BUCKET)
      .uploadToSignedUrl(signed.path, signed.token, file, { contentType: file.type, upsert: false });
    if (error) throw new Error(`Upload failed: ${errorMessage(error)}`);
    const analysis = await callFunction<EvidenceUploadResult>('analyze-evidence', { evidence_id: auth.evidence_id });
    return analysis;
  } catch (err) {
    // Best-effort cleanup: removes the pending row and queues any stored object for deletion.
    try {
      await removeEvidence(auth.evidence_id);
    } catch {
      // the stale-pending sweeper will clean it up after 60 minutes anyway
    }
    void uploadPath;
    throw err;
  }
}

export async function getEvidenceSignedUrl(
  evidenceId: string,
): Promise<{ url: string; expires_in: number; filename: string; mime_type: string }> {
  return callFunction('get-evidence-url', { evidence_id: evidenceId });
}

export async function markNotificationRead(id: string): Promise<void> {
  const res = await supabase.rpc('mark_notification_read', { p_notification_id: id });
  if (res.error) throw new Error(errorMessage(res.error));
}

// ---------------------------------------------------------------------------
// Notifications
// ---------------------------------------------------------------------------
export async function listMyNotifications(): Promise<Tables<'notification_outbox'>[]> {
  const res = await supabase
    .from('notification_outbox')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(50);
  return unwrap(res) as Tables<'notification_outbox'>[];
}

// ---------------------------------------------------------------------------
// Faculty
// ---------------------------------------------------------------------------
export async function listFacultyVisibility(): Promise<Views<'faculty_permission_visibility'>[]> {
  const res = await supabase
    .from('faculty_permission_visibility')
    .select('*')
    .order('session_start', { ascending: false })
    .limit(500);
  return unwrap(res) as Views<'faculty_permission_visibility'>[];
}

export async function recordAttendanceOutcome(input: {
  requestId: string;
  sessionId: string;
  outcome: 'od_marked' | 'excused_absence' | 'not_accepted';
  remarks?: string | null;
}): Promise<Tables<'permission_attendance_records'>> {
  const res = await supabase.rpc('record_attendance_outcome', {
    p_request_id: input.requestId,
    p_session_id: input.sessionId,
    p_outcome: input.outcome,
    p_remarks: input.remarks ?? undefined,
  });
  return unwrap(res) as Tables<'permission_attendance_records'>;
}

// ---------------------------------------------------------------------------
// Admin
// ---------------------------------------------------------------------------
export async function adminDashboardStats(): Promise<Record<string, any>> {
  const res = await supabase.rpc('admin_dashboard_stats');
  return unwrap(res) as Record<string, any>;
}

export async function listProfiles(): Promise<Tables<'profiles'>[]> {
  const res = await supabase.from('profiles').select('*').order('full_name');
  return unwrap(res) as Tables<'profiles'>[];
}

export async function listRoleAssignments(): Promise<Tables<'role_assignments'>[]> {
  const res = await supabase
    .from('role_assignments')
    .select('*')
    .order('created_at', { ascending: false });
  return unwrap(res) as Tables<'role_assignments'>[];
}

export async function listRoster(): Promise<Tables<'roster_entries'>[]> {
  const res = await supabase.from('roster_entries').select('*').order('full_name').limit(2000);
  return unwrap(res) as Tables<'roster_entries'>[];
}

export async function adminGrantRole(input: {
  userId: string;
  role: 'student' | 'faculty' | 'coordinator' | 'dy_hod' | 'super_admin';
  departmentId?: string | null;
  permissionTypeId?: string | null;
}) {
  const res = await supabase.rpc('admin_grant_role', {
    p_user_id: input.userId,
    p_role: input.role,
    p_department_id: input.departmentId ?? undefined,
    p_permission_type_id: input.permissionTypeId ?? undefined,
  });
  return unwrap(res);
}

export async function adminRevokeRole(assignmentId: string, reason?: string) {
  const res = await supabase.rpc('admin_revoke_role', { p_assignment_id: assignmentId, p_reason: reason ?? '' });
  return unwrap(res);
}

export async function adminSetUserActive(userId: string, isActive: boolean, reason?: string) {
  const res = await supabase.rpc('admin_set_user_active', { p_user_id: userId, p_is_active: isActive, p_reason: reason ?? '' });
  return unwrap(res);
}

export async function adminUpdateProfile(input: {
  profileId: string;
  fullName: string;
  departmentId: string;
  sectionId: string | null;
}) {
  const res = await supabase.rpc('admin_update_profile', {
    p_profile_id: input.profileId,
    p_full_name: input.fullName,
    p_department_id: input.departmentId,
    p_section_id: input.sectionId as string,
  });
  return unwrap(res);
}

export async function registerAccount(portalId: string, password: string) {
  return callFunction<{ ok: true; portal_id: string; account_type: 'student' | 'staff' | null; full_name: string | null }>(
    'register-account',
    { portal_id: portalId, password },
  );
}

export async function adminImportRoster(entries: Record<string, unknown>[]) {
  const res = await supabase.rpc('admin_import_roster', { p_entries: entries as any });
  return unwrap(res) as {
    inserted: number;
    updated: number;
    skipped: number;
    errors: Array<{ row: number; portal_id?: string; email?: string; error: string }>;
  };
}

export async function adminRetryEvidenceDeletion(jobId: string) {
  const res = await supabase.rpc('admin_retry_evidence_deletion', { p_job_id: jobId });
  return unwrap(res);
}

export async function adminRetryNotification(id: string) {
  const res = await supabase.rpc('admin_retry_notification', { p_notification_id: id });
  if (res.error) throw new Error(errorMessage(res.error));
}

// Master data helpers (direct table access governed by RLS for super admins)
export async function listDepartments() {
  const res = await supabase.from('departments').select('*').order('name');
  return unwrap(res) as Tables<'departments'>[];
}
export async function listAcademicYears() {
  const res = await supabase.from('academic_years').select('*').order('start_date', { ascending: false });
  return unwrap(res) as Tables<'academic_years'>[];
}
export async function listSections() {
  const res = await supabase.from('sections').select('*').order('year_of_study').order('name');
  return unwrap(res) as Tables<'sections'>[];
}
export async function listHolidays() {
  const res = await supabase.from('holidays').select('*').order('holiday_date');
  return unwrap(res) as Tables<'holidays'>[];
}
export async function listCourses() {
  const res = await supabase.from('courses').select('*').order('code');
  return unwrap(res) as Tables<'courses'>[];
}
export async function listOfferings() {
  const res = await supabase
    .from('course_offerings')
    .select('*')
    .order('created_at', { ascending: false });
  return unwrap(res) as Tables<'course_offerings'>[];
}
export async function listAllEnrollments() {
  const res = await supabase.from('course_enrollments').select('*').order('enrolled_at', { ascending: false }).limit(2000);
  return unwrap(res) as Tables<'course_enrollments'>[];
}
export async function listAllFacultyAssignments() {
  const res = await supabase.from('faculty_course_assignments').select('*').limit(2000);
  return unwrap(res) as Tables<'faculty_course_assignments'>[];
}
export async function listAllSessions() {
  const res = await supabase.from('class_sessions').select('*').order('start_time', { ascending: false }).limit(1000);
  return unwrap(res) as Tables<'class_sessions'>[];
}
export async function listAllAttendanceRecords() {
  const res = await supabase
    .from('permission_attendance_records')
    .select('*, student:profiles!permission_attendance_records_student_id_fkey(full_name, roll_number), request:permission_requests!permission_attendance_records_request_id_fkey(title, permission_start, permission_end, permission_type_id), session:class_sessions!permission_attendance_records_session_id_fkey(session_date, period_number, start_time, end_time)')
    .order('updated_at', { ascending: false })
    .limit(300);
  return unwrap(res) as unknown as AttendanceRecordWithRelations[];
}
export async function listEvidenceJobs() {
  const res = await supabase.from('evidence_deletion_jobs').select('*').order('created_at', { ascending: false }).limit(300);
  return unwrap(res) as Tables<'evidence_deletion_jobs'>[];
}
export async function listAdminNotifications() {
  const res = await supabase
    .from('notification_outbox')
    .select('*, recipient:profiles!notification_outbox_recipient_id_fkey(full_name, email)')
    .order('created_at', { ascending: false })
    .limit(300);
  return unwrap(res) as unknown as Array<Tables<'notification_outbox'> & { recipient: { full_name: string; email: string } | null }>;
}
export async function listAuditLogs(limit = 300) {
  const res = await supabase.from('admin_audit_logs').select('*').order('created_at', { ascending: false }).limit(limit);
  return unwrap(res) as Tables<'admin_audit_logs'>[];
}
export async function listAppSettings() {
  const res = await supabase.from('app_settings').select('*').order('key');
  return unwrap(res) as Tables<'app_settings'>[];
}
export async function fetchPublicSettingsRaw() {
  const res = await supabase.rpc('get_public_settings');
  return unwrap(res) as Record<string, unknown>;
}
export async function generateClassSessions(offeringId: string, from: string, to: string): Promise<number> {
  const res = await supabase.rpc('generate_class_sessions', { p_offering_id: offeringId, p_from: from, p_to: to });
  return unwrap(res) as number;
}
export async function reassignOfferingFaculty(offeringId: string, fromFacultyId: string, toFacultyId: string, effectiveFrom: string) {
  const res = await supabase.rpc('reassign_offering_faculty', {
    p_offering_id: offeringId,
    p_from_faculty_id: fromFacultyId,
    p_to_faculty_id: toFacultyId,
    p_effective_from: effectiveFrom,
  });
  return unwrap(res) as { slots_updated: number; sessions_updated: number };
}
