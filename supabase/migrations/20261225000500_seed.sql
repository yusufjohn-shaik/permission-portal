-- ============================================================================
-- College Permission & Attendance Management System
-- Migration 0005: Default application settings & configurable catalogue
--
-- These rows are *configurable defaults* (not hardcoded business rules):
--   * Approval thresholds are examples and can be changed by the super admin.
--   * Attendance treatment defaults to notify_only everywhere.
--   * Every permission category and dynamic field is editable in the admin UI.
-- ============================================================================

insert into public.app_settings (key, value, description, is_public) values
  ('college_name', '"College Permission Portal"'::jsonb, 'College name shown across the application', true),
  ('allowed_email_domains', '[]'::jsonb, 'Email domains permitted for registration (empty = rely on the roster only)', true),
  ('college_timezone', '"Asia/Kolkata"'::jsonb, 'IANA timezone used when generating class sessions from the timetable', true),
  ('max_upload_size_bytes', '5242880'::jsonb, 'Maximum size of a single evidence file in bytes (default 5 MB)', true),
  ('allowed_evidence_mime_types', '["image/jpeg","image/png","image/webp","application/pdf"]'::jsonb, 'Allowed evidence MIME types', true),
  ('max_evidence_files_per_request', '5'::jsonb, 'Global maximum number of evidence files per request', true),
  ('max_permission_duration_hours', '2160'::jsonb, 'Maximum requested permission duration in hours (default 90 days)', true),
  ('ai_analysis_enabled', 'true'::jsonb, 'Whether the analyze-evidence worker calls the configured AI vision provider', true),
  ('rejected_evidence_retention_days', '30'::jsonb, 'Days to keep evidence of rejected requests for appeals before deletion', false),
  ('withdrawn_evidence_retention_days', '30'::jsonb, 'Days to keep evidence of withdrawn requests before deletion', false),
  ('allow_student_edit_while_pending', 'true'::jsonb, 'Whether students may edit a request while it is awaiting the coordinator and no reviewer has acted yet', false)
on conflict (key) do nothing;

-- ----------------------------------------------------------------------------
-- Permission categories (configurable)
-- ----------------------------------------------------------------------------
insert into public.permission_types (code, name, description, requires_evidence, max_evidence_files, sort_order) values
  ('hackathon', 'Hackathon', 'Hackathons, coding contests and innovation challenges.', true, 3, 1),
  ('internship', 'Internship', 'Internships and industrial training with an offer/joining document.', true, 3, 2),
  ('workshop', 'Workshop', 'Workshops, seminars, bootcamps and certification courses.', true, 2, 3),
  ('industrial_visit', 'Industrial Visit', 'College-approved industrial visits and field trips.', true, 2, 4),
  ('sports_event', 'Sports Event', 'Inter-college, university, state or national sports events.', false, 2, 5),
  ('cultural_event', 'Cultural Event', 'Cultural fests, competitions and performances.', false, 2, 6),
  ('personal', 'Personal Permission', 'Personal or family commitments requiring permission.', false, 1, 7),
  ('medical', 'Medical Permission', 'Medical appointments, treatment or recovery.', false, 2, 8),
  ('other', 'Other College-Approved Activity', 'Any other college-approved activity.', false, 2, 9)
on conflict (code) do nothing;

-- ----------------------------------------------------------------------------
-- Dynamic fields per category
-- ----------------------------------------------------------------------------
insert into public.permission_type_fields (permission_type_id, field_key, label, field_type, is_required, options, placeholder, help_text, sort_order)
select pt.id, f.field_key, f.label, f.field_type::public.field_type, f.is_required, f.options, f.placeholder, f.help_text, f.sort_order
from public.permission_types pt
join (values
  ('hackathon', 'registration_url', 'Registration URL', 'url', false, null::jsonb, 'https://', 'Link to your registration or confirmation', 1),
  ('hackathon', 'team_name', 'Team Name', 'text', false, null, null, null, 2),
  ('hackathon', 'travel_requirements', 'Travel Requirements', 'textarea', false, null, null, 'Mention travel dates, transport and stay needs if known', 3),
  ('internship', 'organization', 'Organisation / Company', 'text', true, null, null, null, 1),
  ('internship', 'internship_mode', 'Internship Mode', 'select', true, '["onsite","remote","hybrid"]'::jsonb, null, null, 2),
  ('internship', 'reporting_manager', 'Reporting Manager / Mentor', 'text', false, null, null, null, 3),
  ('workshop', 'registration_confirmation', 'Registration Confirmation', 'text', false, null, 'Registration ID or confirmation reference', null, 1),
  ('workshop', 'mode', 'Mode', 'select', false, '["offline","online","hybrid"]'::jsonb, null, null, 2),
  ('industrial_visit', 'company_name', 'Host Organisation', 'text', false, null, null, null, 1),
  ('industrial_visit', 'transport_required', 'College transport required', 'checkbox', false, null, null, null, 2),
  ('industrial_visit', 'faculty_coordinator', 'Faculty Coordinator', 'text', false, null, null, null, 3),
  ('sports_event', 'sport', 'Sport / Event', 'text', true, null, null, null, 1),
  ('sports_event', 'participation_type', 'Participation Type', 'select', false, '["team","individual"]'::jsonb, null, null, 2),
  ('sports_event', 'competition_level', 'Competition Level', 'select', false, '["college","university","state","national","international"]'::jsonb, null, null, 3),
  ('cultural_event', 'event_role', 'Role', 'select', true, '["participant","performer","organizer","volunteer"]'::jsonb, null, null, 1),
  ('cultural_event', 'club_or_team', 'Club / Team', 'text', false, null, null, null, 2),
  ('personal', 'emergency_contact', 'Emergency Contact Number', 'text', false, null, null, 'Optional. Shared only with authorised approvers.', 1),
  ('medical', 'appointment_type', 'Appointment Type', 'select', false, '["consultation","follow_up","procedure","therapy","preventive"]'::jsonb, null, 'Keep medical details to the minimum necessary.', 1),
  ('other', 'approval_authority', 'Approving Authority / Faculty Reference', 'text', false, null, null, null, 1)
) as f(type_code, field_key, label, field_type, is_required, options, placeholder, help_text, sort_order)
  on f.type_code = pt.code
on conflict (permission_type_id, field_key) do nothing;

-- ----------------------------------------------------------------------------
-- Default approval policies (coordinator always required; D-HOD escalation
-- above the configured threshold; attendance treatment starts at notify_only)
-- ----------------------------------------------------------------------------
insert into public.approval_policies (permission_type_id, coordinator_approval_required, escalation_enabled, dy_hod_threshold_hours, attendance_treatment)
select pt.id, true, true,
  case pt.code
    when 'hackathon' then 48
    when 'internship' then 168
    when 'workshop' then 24
    when 'industrial_visit' then 12
    when 'sports_event' then 48
    when 'cultural_event' then 24
    when 'personal' then 24
    when 'medical' then 48
    else 24
  end,
  'notify_only'::public.attendance_treatment
from public.permission_types pt
on conflict (permission_type_id) do nothing;
