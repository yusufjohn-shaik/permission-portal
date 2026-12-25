-- ============================================================================
-- College Permission & Attendance Management System
-- Migration 0004: Privacy-limited faculty visibility view
--
-- Faculty must be able to see ONLY approved permissions of students they
-- actually teach, and only the fields listed below. The view deliberately
-- excludes: reason, title, event details, organizer, venue, custom fields,
-- evidence, AI reviews and all contact details.
--
-- The view is owned by the migration role (which bypasses RLS) and applies
-- its own authorisation filter using auth.uid(), so it works independently of
-- the (intentionally absent) faculty read access on permission_requests.
-- ============================================================================

create or replace view public.faculty_permission_visibility
with (security_barrier = true)
as
select
  cs.id as session_id,
  cs.session_date,
  cs.period_number,
  cs.start_time as session_start,
  cs.end_time as session_end,
  cs.room,
  cs.is_replacement,
  cs.offering_id,
  c.code as course_code,
  c.title as course_title,
  co.semester,
  co.term,
  co.section_id,
  sec.name as section_name,
  sec.year_of_study,
  co.department_id,
  d.code as department_code,
  d.name as department_name,
  coalesce(cs.substitute_faculty_id, cs.faculty_id) as faculty_id,
  cs.faculty_id as assigned_faculty_id,
  cs.substitute_faculty_id,
  (cs.substitute_faculty_id is not null) as is_substitute,
  p.id as student_id,
  p.full_name as student_name,
  p.roll_number,
  r.id as permission_request_id,
  pt.id as permission_type_id,
  pt.code as permission_type_code,
  pt.name as permission_type_name,
  r.status as permission_status,
  r.permission_start,
  r.permission_end,
  coalesce((r.policy_snapshot ->> 'attendance_treatment')::public.attendance_treatment, 'notify_only') as attendance_treatment,
  case coalesce((r.policy_snapshot ->> 'attendance_treatment')::public.attendance_treatment, 'notify_only')
    when 'od_eligible' then array['od_marked', 'not_accepted']::text[]
    when 'excused_absence' then array['excused_absence', 'not_accepted']::text[]
    else array[]::text[]
  end as allowed_outcomes,
  par.id as attendance_record_id,
  par.outcome as attendance_outcome,
  par.remarks as attendance_remarks,
  par.recorded_at as attendance_recorded_at,
  par.updated_at as attendance_updated_at
from public.class_sessions cs
join public.course_offerings co on co.id = cs.offering_id
join public.courses c on c.id = co.course_id
join public.sections sec on sec.id = co.section_id
join public.departments d on d.id = co.department_id
join public.course_enrollments ce
  on ce.offering_id = cs.offering_id and ce.is_active
join public.profiles p on p.id = ce.student_id
join public.permission_requests r
  on r.student_id = ce.student_id
 and r.status = 'approved'
 and r.permission_start < cs.end_time
 and r.permission_end > cs.start_time
join public.permission_types pt on pt.id = r.permission_type_id
left join public.permission_attendance_records par
  on par.request_id = r.id and par.session_id = cs.id
where cs.status = 'scheduled'
  and coalesce(cs.substitute_faculty_id, cs.faculty_id) = auth.uid()
  and app.has_role('faculty')
  and app.is_active_user();

revoke all on public.faculty_permission_visibility from public, anon;
grant select on public.faculty_permission_visibility to authenticated, service_role;
