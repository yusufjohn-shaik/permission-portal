-- ============================================================================
-- College Permission & Attendance Management System
-- Migration 0001: Foundation (schemas, enums, tables, constraints, indexes)
--
-- Conventions:
--   * All application tables live in `public` (exposed through PostgREST).
--   * Helper / security functions live in the non-exposed `app` schema.
--   * Every table has RLS enabled (see migration 0003).
--   * Workflow tables are written ONLY through SECURITY DEFINER functions.
-- ============================================================================

create schema if not exists app;
revoke all on schema app from public;
grant usage on schema app to authenticated, service_role;

-- ----------------------------------------------------------------------------
-- Enumerated types
-- ----------------------------------------------------------------------------
create type public.app_role as enum ('student', 'faculty', 'coordinator', 'dy_hod', 'super_admin');
create type public.account_type as enum ('student', 'staff');
create type public.request_status as enum ('draft', 'awaiting_coordinator', 'awaiting_dy_hod', 'approved', 'rejected', 'withdrawn');
create type public.approval_stage as enum ('coordinator', 'dy_hod');
create type public.approval_step_status as enum ('pending', 'approved', 'rejected', 'cancelled');
create type public.evidence_upload_status as enum ('pending_upload', 'stored', 'invalid', 'deletion_queued', 'deleted');
create type public.ai_review_status as enum ('not_started', 'pending', 'completed', 'failed', 'inconclusive');
create type public.deletion_job_status as enum ('pending', 'processing', 'completed', 'failed', 'abandoned');
create type public.deletion_reason as enum ('final_approved', 'rejected_retention', 'withdrawn_retention', 'student_removed', 'abandoned_upload');
create type public.notification_status as enum ('pending', 'sending', 'sent', 'failed', 'cancelled');
create type public.attendance_treatment as enum ('notify_only', 'od_eligible', 'excused_absence');
create type public.attendance_outcome as enum ('od_marked', 'excused_absence', 'not_accepted');
create type public.class_session_status as enum ('scheduled', 'cancelled', 'holiday');
create type public.field_type as enum ('text', 'textarea', 'number', 'date', 'url', 'select', 'checkbox', 'email');

-- ----------------------------------------------------------------------------
-- Generic trigger helpers
-- ----------------------------------------------------------------------------
create or replace function app.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ----------------------------------------------------------------------------
-- Departments, academic years, sections
-- ----------------------------------------------------------------------------
create table public.departments (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  code text not null,
  hod_name text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint departments_name_key unique (name),
  constraint departments_code_key unique (code),
  constraint departments_code_format check (code ~ '^[A-Z0-9_-]{1,16}$'),
  constraint departments_name_len check (length(btrim(name)) between 2 and 120)
);

create table public.academic_years (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  start_date date not null,
  end_date date not null,
  is_current boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint academic_years_name_key unique (name),
  constraint academic_years_dates check (end_date > start_date),
  constraint academic_years_name_len check (length(btrim(name)) between 4 and 40)
);
create unique index academic_years_one_current_idx on public.academic_years ((is_current)) where is_current;

create table public.sections (
  id uuid primary key default gen_random_uuid(),
  department_id uuid not null references public.departments(id) on delete restrict,
  academic_year_id uuid not null references public.academic_years(id) on delete restrict,
  year_of_study smallint not null,
  name text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint sections_year_check check (year_of_study between 1 and 6),
  constraint sections_name_len check (length(btrim(name)) between 1 and 40),
  constraint sections_unique unique (department_id, academic_year_id, year_of_study, name)
);

-- ----------------------------------------------------------------------------
-- Permission categories (defined before role assignments, which can be
-- scoped to a category for coordinators)
-- ----------------------------------------------------------------------------
create table public.permission_types (
  id uuid primary key default gen_random_uuid(),
  code text not null,
  name text not null,
  description text,
  is_active boolean not null default true,
  requires_evidence boolean not null default false,
  max_evidence_files smallint not null default 3,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint permission_types_code_key unique (code),
  constraint permission_types_code_format check (code ~ '^[a-z][a-z0-9_]{1,40}$'),
  constraint permission_types_max_files check (max_evidence_files between 0 and 10)
);

-- ----------------------------------------------------------------------------
-- Profiles and role assignments
-- (Profiles are created by the onboarding trigger; never written by clients.)
-- ----------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  full_name text not null,
  account_type public.account_type not null,
  roll_number text,
  staff_id text,
  department_id uuid not null references public.departments(id) on delete restrict,
  section_id uuid references public.sections(id) on delete set null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profiles_email_lower check (email = lower(btrim(email))),
  constraint profiles_student_roll check (account_type <> 'student' or (roll_number is not null and length(btrim(roll_number)) > 0)),
  constraint profiles_staff_id check (account_type <> 'staff' or (staff_id is not null and length(btrim(staff_id)) > 0)),
  constraint profiles_name_len check (length(btrim(full_name)) between 2 and 120)
);
create unique index profiles_email_key on public.profiles (lower(email));
create unique index profiles_roll_number_key on public.profiles (department_id, roll_number) where roll_number is not null;
create unique index profiles_staff_id_key on public.profiles (staff_id) where staff_id is not null;
create index profiles_department_idx on public.profiles (department_id);
create index profiles_section_idx on public.profiles (section_id) where section_id is not null;

create table public.role_assignments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  role public.app_role not null,
  department_id uuid references public.departments(id) on delete restrict,
  permission_type_id uuid references public.permission_types(id) on delete cascade,
  is_active boolean not null default true,
  assigned_by uuid references public.profiles(id) on delete set null,
  revoked_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  constraint role_assignments_scope check (
    (role = 'super_admin' and department_id is null and permission_type_id is null)
    or (role in ('student', 'faculty', 'dy_hod') and department_id is not null and permission_type_id is null)
    or (role = 'coordinator' and department_id is not null)
  ),
  constraint role_assignments_revoked check (is_active = (revoked_at is null))
);
create unique index role_assignments_active_key on public.role_assignments (
  user_id, role,
  coalesce(department_id, '00000000-0000-0000-0000-000000000000'::uuid),
  coalesce(permission_type_id, '00000000-0000-0000-0000-000000000000'::uuid)
) where is_active;
create index role_assignments_user_idx on public.role_assignments (user_id) where is_active;
create index role_assignments_dept_idx on public.role_assignments (department_id, role) where is_active;

-- ----------------------------------------------------------------------------
-- Dynamic fields, approval policies & app settings
-- ----------------------------------------------------------------------------
create table public.permission_type_fields (
  id uuid primary key default gen_random_uuid(),
  permission_type_id uuid not null references public.permission_types(id) on delete cascade,
  field_key text not null,
  label text not null,
  field_type public.field_type not null default 'text',
  is_required boolean not null default false,
  options jsonb,
  placeholder text,
  help_text text,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint permission_type_fields_key unique (permission_type_id, field_key),
  constraint permission_type_fields_key_format check (field_key ~ '^[a-z][a-z0-9_]{1,40}$'),
  constraint permission_type_fields_reserved check (field_key not in (
    'title', 'reason', 'organizer', 'event_name', 'event_url', 'venue',
    'event_start_date', 'event_end_date', 'permission_start', 'permission_end'
  )),
  constraint permission_type_fields_select_options check (
    field_type <> 'select' or (options is not null and jsonb_typeof(options) = 'array' and jsonb_array_length(options) > 0)
  )
);

create table public.approval_policies (
  id uuid primary key default gen_random_uuid(),
  permission_type_id uuid not null references public.permission_types(id) on delete cascade,
  coordinator_approval_required boolean not null default true,
  escalation_enabled boolean not null default true,
  dy_hod_threshold_hours numeric(8, 2) not null default 24,
  attendance_treatment public.attendance_treatment not null default 'notify_only',
  updated_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint approval_policies_type_key unique (permission_type_id),
  constraint approval_policies_threshold check (dy_hod_threshold_hours >= 0 and dy_hod_threshold_hours <= 8760),
  -- Coordinator approval is always the first mandatory stage of the workflow.
  constraint approval_policies_coordinator_required check (coordinator_approval_required)
);

-- ----------------------------------------------------------------------------
-- Application settings (key/value, JSONB)
-- ----------------------------------------------------------------------------
create table public.app_settings (
  key text primary key,
  value jsonb not null,
  description text,
  is_public boolean not null default false,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint app_settings_key_format check (key ~ '^[a-z][a-z0-9_.]{1,60}$')
);

-- ----------------------------------------------------------------------------
-- College roster (source of truth for onboarding eligibility)
-- ----------------------------------------------------------------------------
create table public.roster_entries (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  full_name text not null,
  account_type public.account_type not null,
  roll_number text,
  staff_id text,
  department_id uuid not null references public.departments(id) on delete restrict,
  section_id uuid references public.sections(id) on delete restrict,
  is_active boolean not null default true,
  claimed_by uuid references auth.users(id) on delete set null,
  claimed_at timestamptz,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint roster_email_lower check (email = lower(btrim(email))),
  constraint roster_full_name_len check (length(btrim(full_name)) between 2 and 120),
  constraint roster_student_fields check (
    account_type <> 'student' or (
      roll_number is not null and length(btrim(roll_number)) > 0 and section_id is not null
    )
  ),
  constraint roster_staff_fields check (account_type <> 'staff' or (staff_id is not null and length(btrim(staff_id)) > 0)),
  constraint roster_claim_consistency check ((claimed_by is null) = (claimed_at is null))
);
create unique index roster_entries_email_key on public.roster_entries (lower(email));

create table public.holidays (
  id uuid primary key default gen_random_uuid(),
  holiday_date date not null,
  name text not null,
  department_id uuid references public.departments(id) on delete cascade,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint holidays_name_len check (length(btrim(name)) between 2 and 120)
);
create unique index holidays_unique_idx on public.holidays (holiday_date, department_id) nulls not distinct;

-- ----------------------------------------------------------------------------
-- Permission requests & approval workflow
-- ----------------------------------------------------------------------------
create table public.permission_requests (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id) on delete restrict,
  permission_type_id uuid not null references public.permission_types(id) on delete restrict,
  title text not null,
  reason text not null,
  organizer text,
  event_name text,
  event_url text,
  venue text,
  event_start_date date,
  event_end_date date,
  permission_start timestamptz not null,
  permission_end timestamptz not null,
  custom_fields jsonb not null default '{}'::jsonb,
  requested_duration_hours numeric(10, 2) not null default 0,
  status public.request_status not null default 'draft',
  requires_dy_hod boolean not null default false,
  policy_snapshot jsonb,
  current_step smallint not null default 0,
  submitted_at timestamptz,
  last_decided_at timestamptz,
  final_decided_at timestamptz,
  final_decided_by uuid references public.profiles(id) on delete set null,
  final_decision_stage public.approval_stage,
  withdrawn_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint permission_requests_title_len check (length(btrim(title)) between 1 and 150),
  constraint permission_requests_reason_len check (length(btrim(reason)) between 1 and 3000),
  constraint permission_requests_period check (permission_end > permission_start),
  constraint permission_requests_event_dates check (
    event_end_date is null or event_start_date is null or event_end_date >= event_start_date
  ),
  constraint permission_requests_url_format check (event_url is null or event_url ~* '^https?://'),
  constraint permission_requests_submitted_snapshot check (status = 'draft' or policy_snapshot is not null or (status = 'withdrawn' and submitted_at is null)),
  constraint permission_requests_custom_fields_object check (jsonb_typeof(custom_fields) = 'object')
);
create index permission_requests_student_idx on public.permission_requests (student_id, created_at desc);
create index permission_requests_status_idx on public.permission_requests (status, created_at);
create index permission_requests_type_idx on public.permission_requests (permission_type_id);
create index permission_requests_period_idx on public.permission_requests (permission_start, permission_end) where status = 'approved';

create table public.approval_steps (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.permission_requests(id) on delete cascade,
  step_number smallint not null,
  stage public.approval_stage not null,
  approver_role public.app_role not null,
  status public.approval_step_status not null default 'pending',
  decision_remarks text,
  decided_by uuid references public.profiles(id) on delete set null,
  decided_by_role public.app_role,
  decided_at timestamptz,
  is_override boolean not null default false,
  created_at timestamptz not null default now(),
  constraint approval_steps_step_check check (step_number between 1 and 5),
  constraint approval_steps_role_check check (approver_role in ('coordinator', 'dy_hod', 'super_admin')),
  constraint approval_steps_request_step_key unique (request_id, step_number),
  constraint approval_steps_decision_fields check (
    (status = 'pending' and decided_by is null and decided_at is null and decided_by_role is null and decision_remarks is null)
    or (status = 'cancelled' and decided_by is null and decided_at is null and decided_by_role is null)
    or (status in ('approved', 'rejected') and decided_by is not null and decided_at is not null and decided_by_role is not null)
  ),
  constraint approval_steps_rejection_remarks check (
    status <> 'rejected' or (decision_remarks is not null and length(btrim(decision_remarks)) >= 3)
  ),
  constraint approval_steps_override_role check (not is_override or decided_by_role = 'super_admin')
);
create unique index approval_steps_one_pending_idx on public.approval_steps (request_id) where status = 'pending';
create index approval_steps_request_idx on public.approval_steps (request_id, step_number);
create index approval_steps_decided_by_idx on public.approval_steps (decided_by) where decided_by is not null;

create table public.request_evidence (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.permission_requests(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete restrict,
  storage_path text not null,
  original_filename text,
  declared_mime_type text not null,
  detected_mime_type text,
  size_bytes bigint not null,
  sha256 text,
  upload_status public.evidence_upload_status not null default 'pending_upload',
  ai_status public.ai_review_status not null default 'not_started',
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint request_evidence_path_key unique (storage_path),
  constraint request_evidence_size check (size_bytes > 0 and size_bytes <= 26214400),
  constraint request_evidence_deleted_scrub check (upload_status <> 'deleted' or deleted_at is not null),
  constraint request_evidence_status_scrub check (upload_status not in ('deleted') or original_filename is null)
);
create index request_evidence_request_idx on public.request_evidence (request_id);
create index request_evidence_student_idx on public.request_evidence (student_id);
create index request_evidence_pending_idx on public.request_evidence (created_at) where upload_status = 'pending_upload';

create table public.evidence_reviews (
  id uuid primary key default gen_random_uuid(),
  evidence_id uuid not null references public.request_evidence(id) on delete cascade,
  request_id uuid not null references public.permission_requests(id) on delete cascade,
  provider text not null,
  model text not null,
  status public.ai_review_status not null,
  extracted_details jsonb not null default '{}'::jsonb,
  field_matches jsonb not null default '[]'::jsonb,
  field_mismatches jsonb not null default '[]'::jsonb,
  inconclusive_fields jsonb not null default '[]'::jsonb,
  suspicious_signals jsonb not null default '[]'::jsonb,
  image_analysis jsonb not null default '{}'::jsonb,
  manual_review_recommended boolean not null default true,
  summary text,
  error_message text,
  created_at timestamptz not null default now(),
  constraint evidence_reviews_status_check check (status in ('completed', 'failed', 'inconclusive'))
);
create index evidence_reviews_evidence_idx on public.evidence_reviews (evidence_id, created_at desc);
create index evidence_reviews_request_idx on public.evidence_reviews (request_id);

-- Append-only audit trail for every request (immutability enforced by trigger in 0002).
create table public.request_events (
  id bigint generated always as identity primary key,
  request_id uuid not null references public.permission_requests(id) on delete restrict,
  event_type text not null,
  actor_id uuid references public.profiles(id) on delete set null,
  actor_role text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index request_events_request_idx on public.request_events (request_id, created_at);
create index request_events_type_idx on public.request_events (event_type, created_at desc);

create table public.evidence_deletion_jobs (
  id uuid primary key default gen_random_uuid(),
  evidence_id uuid not null references public.request_evidence(id) on delete cascade,
  request_id uuid not null references public.permission_requests(id) on delete cascade,
  storage_path text not null,
  reason public.deletion_reason not null,
  status public.deletion_job_status not null default 'pending',
  attempts integer not null default 0,
  max_attempts integer not null default 5,
  run_after timestamptz not null default now(),
  locked_at timestamptz,
  last_error text,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint evidence_deletion_jobs_attempts check (attempts >= 0 and max_attempts between 1 and 20)
);
create unique index evidence_deletion_jobs_one_open_idx on public.evidence_deletion_jobs (evidence_id)
  where status in ('pending', 'processing');
create index evidence_deletion_jobs_due_idx on public.evidence_deletion_jobs (run_after) where status = 'pending';
create index evidence_deletion_jobs_status_idx on public.evidence_deletion_jobs (status);

create table public.notification_outbox (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid references public.profiles(id) on delete set null,
  recipient_email text not null,
  template text not null,
  payload jsonb not null default '{}'::jsonb,
  request_id uuid references public.permission_requests(id) on delete set null,
  status public.notification_status not null default 'pending',
  attempts integer not null default 0,
  max_attempts integer not null default 5,
  next_attempt_at timestamptz not null default now(),
  last_error text,
  provider_message_id text,
  is_read boolean not null default false,
  read_at timestamptz,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);
create index notification_outbox_due_idx on public.notification_outbox (next_attempt_at) where status = 'pending';
create index notification_outbox_recipient_idx on public.notification_outbox (recipient_id, created_at desc);
create index notification_outbox_request_idx on public.notification_outbox (request_id);

-- General administrative audit log (append-only, enforced by trigger in 0002).
create table public.admin_audit_logs (
  id bigint generated always as identity primary key,
  actor_id uuid references public.profiles(id) on delete set null,
  actor_email text,
  action text not null,
  entity_type text not null,
  entity_id text,
  reason text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index admin_audit_logs_created_idx on public.admin_audit_logs (created_at desc);
create index admin_audit_logs_entity_idx on public.admin_audit_logs (entity_type, entity_id);

-- ----------------------------------------------------------------------------
-- Timetable, courses, enrolment and attendance coordination
-- ----------------------------------------------------------------------------
create table public.courses (
  id uuid primary key default gen_random_uuid(),
  department_id uuid not null references public.departments(id) on delete restrict,
  code text not null,
  title text not null,
  credits numeric(4, 1),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint courses_code_key unique (department_id, code),
  constraint courses_code_len check (length(btrim(code)) between 2 and 24),
  constraint courses_title_len check (length(btrim(title)) between 2 and 160)
);

create table public.course_offerings (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses(id) on delete restrict,
  academic_year_id uuid not null references public.academic_years(id) on delete restrict,
  section_id uuid not null references public.sections(id) on delete restrict,
  department_id uuid not null references public.departments(id) on delete restrict,
  year_of_study smallint not null,
  semester smallint not null,
  term text not null default 'full',
  is_elective boolean not null default false,
  elective_group text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint course_offerings_year_check check (year_of_study between 1 and 6),
  constraint course_offerings_semester_check check (semester between 1 and 12),
  constraint course_offerings_term_check check (term in ('odd', 'even', 'full', 'summer', 'winter')),
  constraint course_offerings_unique unique (course_id, academic_year_id, section_id, semester, term)
);
create index course_offerings_section_idx on public.course_offerings (section_id, academic_year_id);
create index course_offerings_dept_idx on public.course_offerings (department_id);

create table public.course_enrollments (
  id uuid primary key default gen_random_uuid(),
  offering_id uuid not null references public.course_offerings(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  is_active boolean not null default true,
  enrolled_at timestamptz not null default now(),
  unenrolled_at timestamptz,
  created_at timestamptz not null default now(),
  constraint course_enrollments_unique unique (offering_id, student_id),
  constraint course_enrollments_dates check (is_active = (unenrolled_at is null))
);
create index course_enrollments_student_idx on public.course_enrollments (student_id) where is_active;

create table public.faculty_course_assignments (
  id uuid primary key default gen_random_uuid(),
  offering_id uuid not null references public.course_offerings(id) on delete cascade,
  faculty_id uuid not null references public.profiles(id) on delete cascade,
  is_primary boolean not null default false,
  is_active boolean not null default true,
  assigned_at timestamptz not null default now(),
  unassigned_at timestamptz,
  created_at timestamptz not null default now(),
  constraint faculty_assignments_dates check (is_active = (unassigned_at is null))
);
create unique index faculty_assignments_active_key on public.faculty_course_assignments (offering_id, faculty_id) where is_active;
create index faculty_assignments_faculty_idx on public.faculty_course_assignments (faculty_id) where is_active;

create table public.timetable_slots (
  id uuid primary key default gen_random_uuid(),
  offering_id uuid not null references public.course_offerings(id) on delete cascade,
  day_of_week smallint not null,
  period_number smallint not null,
  start_time time not null,
  end_time time not null,
  room text,
  faculty_id uuid not null references public.profiles(id) on delete restrict,
  is_active boolean not null default true,
  valid_from date,
  valid_to date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint timetable_slots_day_check check (day_of_week between 1 and 7),
  constraint timetable_slots_period_check check (period_number between 1 and 15),
  constraint timetable_slots_time_check check (end_time > start_time),
  constraint timetable_slots_valid_range check (valid_to is null or valid_from is null or valid_to >= valid_from)
);
create unique index timetable_slots_active_key on public.timetable_slots (offering_id, day_of_week, period_number) where is_active;
create index timetable_slots_faculty_idx on public.timetable_slots (faculty_id, day_of_week) where is_active;
create index timetable_slots_offering_idx on public.timetable_slots (offering_id);

create table public.class_sessions (
  id uuid primary key default gen_random_uuid(),
  offering_id uuid not null references public.course_offerings(id) on delete cascade,
  session_date date not null,
  period_number smallint not null,
  start_time timestamptz not null,
  end_time timestamptz not null,
  faculty_id uuid not null references public.profiles(id) on delete restrict,
  substitute_faculty_id uuid references public.profiles(id) on delete set null,
  room text,
  status public.class_session_status not null default 'scheduled',
  cancellation_reason text,
  is_replacement boolean not null default false,
  replaces_session_id uuid references public.class_sessions(id) on delete set null,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint class_sessions_period_check check (period_number between 1 and 15),
  constraint class_sessions_time_check check (end_time > start_time),
  constraint class_sessions_cancel_reason check (status = 'scheduled' or cancellation_reason is not null)
);
create unique index class_sessions_scheduled_slot_key on public.class_sessions (offering_id, session_date, period_number) where status = 'scheduled';
create index class_sessions_date_idx on public.class_sessions (session_date, start_time);
create index class_sessions_effective_faculty_idx on public.class_sessions (coalesce(substitute_faculty_id, faculty_id), session_date);
create index class_sessions_offering_idx on public.class_sessions (offering_id, session_date);

create table public.permission_attendance_records (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.permission_requests(id) on delete cascade,
  session_id uuid not null references public.class_sessions(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  faculty_id uuid not null references public.profiles(id) on delete restrict,
  outcome public.attendance_outcome not null,
  remarks text,
  recorded_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint permission_attendance_unique unique (request_id, session_id),
  constraint permission_attendance_remarks check (outcome <> 'not_accepted' or (remarks is not null and length(btrim(remarks)) >= 3))
);
create index permission_attendance_session_idx on public.permission_attendance_records (session_id);
create index permission_attendance_student_idx on public.permission_attendance_records (student_id);
create index permission_attendance_faculty_idx on public.permission_attendance_records (faculty_id);

-- ----------------------------------------------------------------------------
-- updated_at triggers
-- ----------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array[
    'departments', 'academic_years', 'sections', 'profiles', 'permission_types',
    'permission_type_fields', 'approval_policies', 'roster_entries',
    'permission_requests', 'request_evidence', 'evidence_deletion_jobs',
    'courses', 'course_offerings', 'timetable_slots', 'class_sessions',
    'permission_attendance_records'
  ]
  loop
    execute format(
      'create trigger %I_set_updated_at before update on public.%I for each row execute function app.set_updated_at()',
      t, t
    );
  end loop;
end;
$$;
