-- ============================================================================
-- College Permission & Attendance Management System
-- Migration 0003: Row Level Security, table grants, storage bucket & policies
--
-- Principles:
--   * RLS is enabled on every table in `public`.
--   * Workflow tables (requests, steps, evidence, events, attendance records)
--     are READ-ONLY for API clients; every mutation goes through a narrow
--     SECURITY DEFINER RPC that re-checks identity, role and scope.
--   * Master/configuration tables are writable only by active super admins.
--   * Evidence objects are private; browsers never get public URLs.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Enable RLS on every table
-- ----------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array[
    'departments', 'academic_years', 'sections', 'profiles', 'role_assignments',
    'permission_types', 'permission_type_fields', 'approval_policies', 'app_settings',
    'roster_entries', 'holidays', 'permission_requests', 'approval_steps',
    'request_evidence', 'evidence_reviews', 'request_events', 'evidence_deletion_jobs',
    'notification_outbox', 'admin_audit_logs', 'courses', 'course_offerings',
    'course_enrollments', 'faculty_course_assignments', 'timetable_slots',
    'class_sessions', 'permission_attendance_records'
  ]
  loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end;
$$;

-- ----------------------------------------------------------------------------
-- Table privileges: start from zero, then grant the minimum required
-- ----------------------------------------------------------------------------
revoke all on all tables in schema public from public, anon, authenticated;
revoke all on all sequences in schema public from public, anon, authenticated;

-- Read-only reference data (available to any authenticated user)
grant select on public.departments, public.academic_years, public.sections,
  public.permission_types, public.permission_type_fields, public.approval_policies,
  public.holidays, public.courses to authenticated;

-- Master tables managed directly by super admins (RLS restricts writes)
grant select, insert, update, delete on public.departments, public.academic_years,
  public.sections, public.permission_types, public.permission_type_fields,
  public.approval_policies, public.app_settings, public.roster_entries, public.holidays,
  public.courses, public.course_offerings, public.course_enrollments,
  public.faculty_course_assignments, public.timetable_slots, public.class_sessions
  to authenticated;

-- Scoped / read-only tables for API clients
grant select on public.profiles, public.role_assignments, public.permission_requests,
  public.approval_steps, public.request_evidence, public.evidence_reviews,
  public.request_events, public.evidence_deletion_jobs, public.notification_outbox,
  public.admin_audit_logs, public.permission_attendance_records to authenticated;

-- The service role (Edge Functions) needs full access; it bypasses RLS.
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;

-- ----------------------------------------------------------------------------
-- Reference data policies
-- ----------------------------------------------------------------------------
create policy "departments_select_all" on public.departments for select to authenticated using (true);
create policy "departments_admin_write" on public.departments for all to authenticated
  using (app.is_super_admin()) with check (app.is_super_admin());

create policy "academic_years_select_all" on public.academic_years for select to authenticated using (true);
create policy "academic_years_admin_write" on public.academic_years for all to authenticated
  using (app.is_super_admin()) with check (app.is_super_admin());

create policy "sections_select_all" on public.sections for select to authenticated using (true);
create policy "sections_admin_write" on public.sections for all to authenticated
  using (app.is_super_admin()) with check (app.is_super_admin());

create policy "permission_types_select_all" on public.permission_types for select to authenticated using (true);
create policy "permission_types_admin_write" on public.permission_types for all to authenticated
  using (app.is_super_admin()) with check (app.is_super_admin());

create policy "permission_type_fields_select_all" on public.permission_type_fields for select to authenticated using (true);
create policy "permission_type_fields_admin_write" on public.permission_type_fields for all to authenticated
  using (app.is_super_admin()) with check (app.is_super_admin());

create policy "approval_policies_select_all" on public.approval_policies for select to authenticated using (true);
create policy "approval_policies_admin_write" on public.approval_policies for all to authenticated
  using (app.is_super_admin()) with check (app.is_super_admin());

create policy "holidays_select_all" on public.holidays for select to authenticated using (true);
create policy "holidays_admin_write" on public.holidays for all to authenticated
  using (app.is_super_admin()) with check (app.is_super_admin());

create policy "courses_select_all" on public.courses for select to authenticated using (true);
create policy "courses_admin_write" on public.courses for all to authenticated
  using (app.is_super_admin()) with check (app.is_super_admin());

-- Admin-only tables ----------------------------------------------------------
create policy "app_settings_admin_only" on public.app_settings for all to authenticated
  using (app.is_super_admin()) with check (app.is_super_admin());

create policy "roster_entries_admin_only" on public.roster_entries for all to authenticated
  using (app.is_super_admin()) with check (app.is_super_admin());

-- ----------------------------------------------------------------------------
-- Profiles & role assignments
-- ----------------------------------------------------------------------------
create policy "profiles_select_scoped" on public.profiles for select to authenticated
  using (app.can_view_student_profile(id));

create policy "role_assignments_select_own_or_admin" on public.role_assignments for select to authenticated
  using (user_id = auth.uid() or app.is_super_admin());

-- ----------------------------------------------------------------------------
-- Permission workflow tables (read-only through RLS; writes via RPC only)
-- ----------------------------------------------------------------------------
create policy "permission_requests_select_authorized" on public.permission_requests for select to authenticated
  using (app.can_view_request(id));

create policy "approval_steps_select_authorized" on public.approval_steps for select to authenticated
  using (app.can_view_request(request_id));

create policy "request_evidence_select_authorized" on public.request_evidence for select to authenticated
  using (
    (student_id = auth.uid() and app.is_active_user())
    or app.can_access_evidence(id)
  );

create policy "evidence_reviews_select_authorized" on public.evidence_reviews for select to authenticated
  using (app.can_access_review(request_id));

create policy "request_events_select_authorized" on public.request_events for select to authenticated
  using (app.can_view_request(request_id));

create policy "evidence_deletion_jobs_select_admin" on public.evidence_deletion_jobs for select to authenticated
  using (app.is_super_admin());

create policy "notification_outbox_select_own_or_admin" on public.notification_outbox for select to authenticated
  using ((recipient_id = auth.uid() and app.is_active_user()) or app.is_super_admin());

create policy "admin_audit_logs_select_admin" on public.admin_audit_logs for select to authenticated
  using (app.is_super_admin());

-- ----------------------------------------------------------------------------
-- Timetable & attendance tables
-- ----------------------------------------------------------------------------
create policy "course_offerings_select_scoped" on public.course_offerings for select to authenticated
  using (
    app.is_super_admin()
    or app.faculty_teaches_offering(id)
    or app.is_enrolled_in_offering(id)
    or app.is_dept_staff_for(department_id)
  );
create policy "course_offerings_admin_write" on public.course_offerings for all to authenticated
  using (app.is_super_admin()) with check (app.is_super_admin());

create policy "course_enrollments_select_scoped" on public.course_enrollments for select to authenticated
  using (
    app.is_super_admin()
    or (student_id = auth.uid() and app.is_active_user())
    or app.faculty_teaches_offering(offering_id)
  );
create policy "course_enrollments_admin_write" on public.course_enrollments for all to authenticated
  using (app.is_super_admin()) with check (app.is_super_admin());

create policy "faculty_assignments_select_scoped" on public.faculty_course_assignments for select to authenticated
  using (
    app.is_super_admin()
    or (faculty_id = auth.uid() and app.has_role('faculty'))
  );
create policy "faculty_assignments_admin_write" on public.faculty_course_assignments for all to authenticated
  using (app.is_super_admin()) with check (app.is_super_admin());

create policy "timetable_slots_select_scoped" on public.timetable_slots for select to authenticated
  using (
    app.is_super_admin()
    or app.faculty_teaches_offering(offering_id)
    or app.is_enrolled_in_offering(offering_id)
  );
create policy "timetable_slots_admin_write" on public.timetable_slots for all to authenticated
  using (app.is_super_admin()) with check (app.is_super_admin());

create policy "class_sessions_select_scoped" on public.class_sessions for select to authenticated
  using (
    app.is_super_admin()
    or app.faculty_teaches_session(id)
    or app.is_enrolled_in_offering(offering_id)
  );
create policy "class_sessions_admin_write" on public.class_sessions for all to authenticated
  using (app.is_super_admin()) with check (app.is_super_admin());

create policy "attendance_records_select_scoped" on public.permission_attendance_records for select to authenticated
  using (
    app.is_super_admin()
    or (student_id = auth.uid() and app.is_active_user())
    or app.faculty_teaches_session(session_id)
  );

-- ----------------------------------------------------------------------------
-- Private evidence bucket and storage policies
-- ----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'permission-evidence', 'permission-evidence', false, 5242880,
  array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
)
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "evidence_upload_own_pending_object" on storage.objects;
create policy "evidence_upload_own_pending_object" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'permission-evidence'
    and app.storage_upload_allowed(name)
  );
-- Deliberately NO select / update / delete policies on storage.objects for
-- authenticated users: evidence is only readable through short-lived signed
-- URLs minted by the get-evidence-url Edge Function after an authorization
-- check, and is only deleted server-side by the deletion worker.

-- ----------------------------------------------------------------------------
-- Function privileges
-- ----------------------------------------------------------------------------
do $$
declare
  f record;
begin
  -- app schema: revoke everything first
  for f in
    select p.oid::regprocedure as sig
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'app'
  loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f.sig);
  end loop;

  -- public schema: revoke everything first
  for f in
    select p.oid::regprocedure as sig
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
  loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f.sig);
  end loop;
end;
$$;

-- RLS helper functions evaluated as the calling role inside policies
grant execute on function
  app.is_active_user(),
  app.is_verified(),
  app.is_super_admin(),
  app.has_role(public.app_role),
  app.is_dept_staff_for(uuid),
  app.coordinator_can_review(uuid),
  app.dy_hod_can_review(uuid),
  app.can_view_request(uuid),
  app.can_access_evidence(uuid),
  app.can_access_review(uuid),
  app.can_view_student_profile(uuid),
  app.faculty_teaches_offering(uuid),
  app.faculty_teaches_session(uuid),
  app.faculty_can_view_student(uuid),
  app.is_enrolled_in_offering(uuid),
  app.storage_upload_allowed(text),
  app.get_setting(text, jsonb),
  app.get_setting_text(text, text)
to authenticated, service_role;

-- RPCs callable without authentication (registration + public settings)
grant execute on function
  public.check_registration_eligibility(text),
  public.get_public_settings()
to anon, authenticated, service_role;

-- RPCs callable by any authenticated user (each function performs its own
-- role/ownership checks internally)
grant execute on function
  public.save_permission_draft(jsonb, uuid),
  public.update_permission_request(uuid, jsonb),
  public.submit_permission_request(uuid),
  public.withdraw_permission_request(uuid),
  public.decide_permission_request(uuid, text, text),
  public.admin_override_request(uuid, text, text, text),
  public.authorize_evidence_upload(uuid, text, text, bigint),
  public.get_evidence_access(uuid),
  public.remove_evidence(uuid),
  public.record_attendance_outcome(uuid, uuid, public.attendance_outcome, text),
  public.generate_class_sessions(uuid, date, date),
  public.reassign_offering_faculty(uuid, uuid, uuid, date),
  public.get_my_context(),
  public.mark_notification_read(uuid),
  public.admin_update_profile(uuid, text, uuid, uuid),
  public.admin_set_user_active(uuid, boolean, text),
  public.admin_grant_role(uuid, public.app_role, uuid, uuid),
  public.admin_revoke_role(uuid, text),
  public.admin_import_roster(jsonb),
  public.admin_retry_evidence_deletion(uuid),
  public.admin_retry_notification(uuid),
  public.admin_dashboard_stats()
to authenticated;

-- RPCs callable by the service role (Edge Functions)
grant execute on function
  public.check_registration_eligibility(text),
  public.get_public_settings(),
  public.get_my_context(),
  public.get_evidence_access(uuid),
  public.authorize_evidence_upload(uuid, text, text, bigint),
  public.claim_evidence_deletion_jobs(integer),
  public.complete_evidence_deletion(uuid),
  public.fail_evidence_deletion(uuid, text),
  public.admin_retry_evidence_deletion(uuid),
  public.admin_retry_notification(uuid),
  public.admin_dashboard_stats()
to service_role;

-- bootstrap_college / bootstrap_super_admin intentionally have NO grants:
-- they can only be executed by the database owner (SQL editor / migrations).
