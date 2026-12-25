-- ============================================================================
-- College Permission & Attendance Management System
-- Migration 0002: Business logic, security helpers, triggers and RPCs
--
-- All functions are SECURITY DEFINER with an empty search_path and fully
-- qualified identifiers. Execute privileges are locked down in migration 0003.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Settings & email domain helpers
-- ----------------------------------------------------------------------------
create or replace function app.get_setting(p_key text, p_default jsonb default null)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select value from public.app_settings where key = p_key), p_default);
$$;

create or replace function app.get_setting_text(p_key text, p_default text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select value #>> '{}' from public.app_settings where key = p_key), p_default);
$$;

create or replace function app.is_email_domain_allowed(p_email text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_email is null or position('@' in p_email) = 0 then false
    when jsonb_typeof(coalesce(app.get_setting('allowed_email_domains', '[]'::jsonb), '[]'::jsonb)) <> 'array' then false
    when jsonb_array_length(coalesce(app.get_setting('allowed_email_domains', '[]'::jsonb), '[]'::jsonb)) = 0 then true
    else exists (
      select 1
      from jsonb_array_elements_text(app.get_setting('allowed_email_domains', '[]'::jsonb)) d
      where lower(p_email) like '%@' || lower(ltrim(btrim(d), '@'))
    )
  end;
$$;

-- ----------------------------------------------------------------------------
-- Identity / authorisation helpers (used by RLS policies and RPCs)
-- ----------------------------------------------------------------------------
create or replace function app.is_verified()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from auth.users u
    where u.id = auth.uid() and u.email_confirmed_at is not null
  );
$$;

create or replace function app.is_active_user()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null
    and app.is_verified()
    and exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_active);
$$;

create or replace function app.has_role(p_role public.app_role)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select app.is_active_user() and exists (
    select 1 from public.role_assignments ra
    where ra.user_id = auth.uid() and ra.role = p_role and ra.is_active
  );
$$;

create or replace function app.is_super_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select app.has_role('super_admin');
$$;

create or replace function app.is_dept_staff_for(p_department_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select app.is_active_user() and exists (
    select 1 from public.role_assignments ra
    where ra.user_id = auth.uid() and ra.is_active
      and ra.department_id = p_department_id
      and ra.role in ('coordinator', 'dy_hod', 'faculty')
  );
$$;

create or replace function app.coordinator_can_review(p_request_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select app.is_active_user() and exists (
    select 1
    from public.permission_requests r
    join public.profiles s on s.id = r.student_id
    join public.role_assignments ra
      on ra.user_id = auth.uid() and ra.role = 'coordinator' and ra.is_active
    where r.id = p_request_id
      and ra.department_id = s.department_id
      and (ra.permission_type_id is null or ra.permission_type_id = r.permission_type_id)
  );
$$;

create or replace function app.dy_hod_can_review(p_request_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select app.is_active_user() and exists (
    select 1
    from public.permission_requests r
    join public.profiles s on s.id = r.student_id
    join public.role_assignments ra
      on ra.user_id = auth.uid() and ra.role = 'dy_hod' and ra.is_active
    where r.id = p_request_id
      and ra.department_id = s.department_id
      and r.requires_dy_hod
      and exists (
        select 1 from public.approval_steps st
        where st.request_id = r.id and st.stage = 'dy_hod'
      )
  );
$$;

create or replace function app.can_view_request(p_request_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select app.is_active_user() and (
    app.is_super_admin()
    or exists (
      select 1 from public.permission_requests r
      where r.id = p_request_id and r.student_id = auth.uid()
    )
    or (
      exists (select 1 from public.permission_requests r where r.id = p_request_id and r.status <> 'draft')
      and app.coordinator_can_review(p_request_id)
    )
    or app.dy_hod_can_review(p_request_id)
  );
$$;

create or replace function app.can_access_evidence(p_evidence_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select app.is_active_user() and exists (
    select 1
    from public.request_evidence e
    join public.permission_requests r on r.id = e.request_id
    where e.id = p_evidence_id
      and e.upload_status = 'stored'
      and (
        app.is_super_admin()
        or (r.status <> 'withdrawn' and r.student_id = auth.uid())
        or (
          r.status not in ('draft', 'withdrawn')
          and (app.coordinator_can_review(r.id) or app.dy_hod_can_review(r.id))
        )
      )
  );
$$;

create or replace function app.can_access_review(p_request_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select app.is_active_user() and exists (
    select 1 from public.permission_requests r
    where r.id = p_request_id
      and (
        r.student_id = auth.uid()
        or app.is_super_admin()
        or (r.status <> 'draft' and app.coordinator_can_review(r.id))
        or app.dy_hod_can_review(r.id)
      )
  );
$$;

-- Faculty visibility helpers -------------------------------------------------

create or replace function app.faculty_teaches_offering(p_offering_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select app.has_role('faculty') and (
    exists (
      select 1 from public.faculty_course_assignments fca
      where fca.offering_id = p_offering_id and fca.faculty_id = auth.uid() and fca.is_active
    )
    or exists (
      select 1 from public.class_sessions cs
      where cs.offering_id = p_offering_id
        and coalesce(cs.substitute_faculty_id, cs.faculty_id) = auth.uid()
    )
  );
$$;

create or replace function app.faculty_teaches_session(p_session_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select app.has_role('faculty') and exists (
    select 1 from public.class_sessions cs
    where cs.id = p_session_id
      and coalesce(cs.substitute_faculty_id, cs.faculty_id) = auth.uid()
  );
$$;

create or replace function app.is_enrolled_in_offering(p_offering_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select app.is_active_user() and exists (
    select 1 from public.course_enrollments e
    where e.offering_id = p_offering_id and e.student_id = auth.uid() and e.is_active
  );
$$;

create or replace function app.faculty_can_view_student(p_student_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select app.has_role('faculty') and exists (
    select 1
    from public.course_enrollments e
    where e.student_id = p_student_id
      and e.is_active
      and app.faculty_teaches_offering(e.offering_id)
  );
$$;

create or replace function app.can_view_student_profile(p_student_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select app.is_active_user() and (
    p_student_id = auth.uid()
    or app.is_super_admin()
    or app.faculty_can_view_student(p_student_id)
    or exists (
      select 1
      from public.profiles s
      join public.role_assignments ra on ra.user_id = auth.uid() and ra.is_active
      where s.id = p_student_id
        and s.account_type = 'student'
        and (
          (
            ra.role = 'coordinator'
            and ra.department_id = s.department_id
            and (
              ra.permission_type_id is null
              or exists (
                select 1 from public.permission_requests r
                where r.student_id = s.id and r.permission_type_id = ra.permission_type_id
              )
            )
          )
          or (
            ra.role = 'dy_hod'
            and ra.department_id = s.department_id
            and exists (
              select 1
              from public.permission_requests r
              join public.approval_steps st on st.request_id = r.id and st.stage = 'dy_hod'
              where r.student_id = s.id
            )
          )
        )
    )
  );
$$;

-- ----------------------------------------------------------------------------
-- Audit helpers
-- ----------------------------------------------------------------------------
create or replace function app.log_request_event(
  p_request_id uuid,
  p_event_type text,
  p_actor_id uuid,
  p_actor_role text,
  p_metadata jsonb default '{}'::jsonb
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.request_events (request_id, event_type, actor_id, actor_role, metadata)
  values (p_request_id, p_event_type, p_actor_id, p_actor_role, coalesce(p_metadata, '{}'::jsonb));
$$;

create or replace function app.log_admin_audit(
  p_action text,
  p_entity_type text,
  p_entity_id text,
  p_reason text default null,
  p_metadata jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
begin
  if auth.uid() is not null then
    select email into v_email from public.profiles where id = auth.uid();
  end if;
  insert into public.admin_audit_logs (actor_id, actor_email, action, entity_type, entity_id, reason, metadata)
  values (auth.uid(), v_email, p_action, p_entity_type, p_entity_id, p_reason, coalesce(p_metadata, '{}'::jsonb));
end;
$$;

-- Append-only enforcement for audit tables
create or replace function app.prevent_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception '% is append-only; % is not permitted', tg_table_name, tg_op using errcode = '42501';
end;
$$;

create trigger request_events_immutable
  before update or delete on public.request_events
  for each row execute function app.prevent_mutation();

create trigger admin_audit_logs_immutable
  before update or delete on public.admin_audit_logs
  for each row execute function app.prevent_mutation();

-- Generic administrative audit trigger (attached to every admin-managed table)
create or replace function app.audit_admin_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_email text;
  v_entity_id text;
  v_meta jsonb;
  v_changed text[];
begin
  if v_actor is not null then
    select email into v_email from public.profiles where id = v_actor;
  end if;
  if tg_op = 'DELETE' then
    v_entity_id := coalesce(to_jsonb(old) ->> 'id', to_jsonb(old) ->> 'key');
    v_meta := jsonb_build_object('deleted', true);
  elsif tg_op = 'INSERT' then
    v_entity_id := coalesce(to_jsonb(new) ->> 'id', to_jsonb(new) ->> 'key');
    v_meta := jsonb_build_object('created', true);
  else
    v_entity_id := coalesce(to_jsonb(new) ->> 'id', to_jsonb(new) ->> 'key');
    select coalesce(array_agg(n.key order by n.key), '{}')
      into v_changed
      from jsonb_each(to_jsonb(new)) n
      join jsonb_each(to_jsonb(old)) o on o.key = n.key
     where n.value is distinct from o.value;
    v_meta := jsonb_build_object('changed_fields', to_jsonb(v_changed));
  end if;
  insert into public.admin_audit_logs (actor_id, actor_email, action, entity_type, entity_id, metadata)
  values (v_actor, v_email, tg_table_name || '.' || lower(tg_op), tg_table_name, v_entity_id, v_meta);
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

-- ----------------------------------------------------------------------------
-- Onboarding from the college roster
-- ----------------------------------------------------------------------------
create or replace function app.check_registration_eligibility(p_email text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_roster public.roster_entries%rowtype;
begin
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    return jsonb_build_object('eligible', false, 'reason', 'Enter a valid email address.');
  end if;
  if not app.is_email_domain_allowed(v_email) then
    return jsonb_build_object('eligible', false, 'reason', 'Use your official college email address.');
  end if;
  select * into v_roster from public.roster_entries where lower(email) = v_email;
  if not found then
    return jsonb_build_object('eligible', false, 'reason', 'This email is not on the college roster. Contact the administrator if you believe this is a mistake.');
  end if;
  if not v_roster.is_active then
    return jsonb_build_object('eligible', false, 'reason', 'This roster entry is inactive. Contact the administrator.');
  end if;
  if v_roster.claimed_by is not null then
    return jsonb_build_object('eligible', false, 'reason', 'An account has already been registered for this email. Try signing in or resetting your password.');
  end if;
  return jsonb_build_object('eligible', true, 'account_type', v_roster.account_type, 'reason', null);
end;
$$;

create or replace function app.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := lower(btrim(new.email));
  v_roster public.roster_entries%rowtype;
  v_role public.app_role;
begin
  if v_email is null or v_email = '' then
    raise exception 'Email is required for registration' using errcode = '23514';
  end if;
  select * into v_roster
    from public.roster_entries
   where lower(email) = v_email and is_active
   for update;
  if not found then
    raise exception 'Registration is restricted to active college roster entries' using errcode = '42501';
  end if;
  if v_roster.claimed_by is not null then
    raise exception 'This roster entry has already been claimed' using errcode = '23505';
  end if;
  if not app.is_email_domain_allowed(v_email) then
    raise exception 'Email domain is not allowed for registration' using errcode = '42501';
  end if;

  insert into public.profiles (id, email, full_name, account_type, roll_number, staff_id, department_id, section_id)
  values (new.id, v_email, v_roster.full_name, v_roster.account_type, v_roster.roll_number, v_roster.staff_id, v_roster.department_id, v_roster.section_id);

  v_role := case when v_roster.account_type = 'student' then 'student'::public.app_role else 'faculty'::public.app_role end;
  insert into public.role_assignments (user_id, role, department_id)
  values (new.id, v_role, v_roster.department_id);

  update public.roster_entries
     set claimed_by = new.id, claimed_at = now()
   where id = v_roster.id;

  insert into public.admin_audit_logs (actor_id, actor_email, action, entity_type, entity_id, metadata)
  values (new.id, v_email, 'user.onboarded', 'profile', new.id::text,
          jsonb_build_object('account_type', v_roster.account_type, 'role', v_role));

  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function app.handle_new_user();

-- Staff onboarding requires a staff roster entry. If a staff member was
-- pre-assigned as coordinator/DHOD later, admins grant those roles explicitly.
create or replace function app.notify_recipients_by_role(
  p_role public.app_role,
  p_department_id uuid,
  p_permission_type_id uuid,
  p_template text,
  p_payload jsonb,
  p_request_id uuid
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer := 0;
begin
  insert into public.notification_outbox (recipient_id, recipient_email, template, payload, request_id)
  select p.id, p.email, p_template, coalesce(p_payload, '{}'::jsonb), p_request_id
  from public.profiles p
  where p.is_active
    and p.account_type = 'staff'
    and exists (
      select 1 from public.role_assignments ra
      where ra.user_id = p.id and ra.role = p_role and ra.is_active
        and ra.department_id = p_department_id
        and (p_permission_type_id is null or ra.permission_type_id is null or ra.permission_type_id = p_permission_type_id)
    );
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

create or replace function app.enqueue_notification(
  p_recipient_id uuid,
  p_template text,
  p_payload jsonb,
  p_request_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
begin
  if p_recipient_id is null then
    return;
  end if;
  select email into v_email from public.profiles where id = p_recipient_id and is_active;
  if v_email is null then
    return;
  end if;
  insert into public.notification_outbox (recipient_id, recipient_email, template, payload, request_id)
  values (
    p_recipient_id, v_email, p_template,
    coalesce(p_payload, '{}'::jsonb) || jsonb_build_object('request_id', p_request_id),
    p_request_id
  );
end;
$$;

create or replace function app.notify_coordinators(
  p_request_id uuid,
  p_template text,
  p_payload jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_dept uuid;
  v_type uuid;
begin
  select s.department_id, r.permission_type_id into v_dept, v_type
    from public.permission_requests r join public.profiles s on s.id = r.student_id
   where r.id = p_request_id;
  if v_dept is null then
    return;
  end if;
  perform app.notify_recipients_by_role('coordinator', v_dept, v_type, p_template, p_payload, p_request_id);
end;
$$;

create or replace function app.notify_dy_hods(p_request_id uuid, p_template text, p_payload jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_dept uuid;
begin
  select s.department_id into v_dept
    from public.permission_requests r join public.profiles s on s.id = r.student_id
   where r.id = p_request_id;
  if v_dept is null then
    return;
  end if;
  perform app.notify_recipients_by_role('dy_hod', v_dept, null, p_template, p_payload, p_request_id);
end;
$$;

create or replace function app.notify_super_admins(p_template text, p_payload jsonb, p_request_id uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.notification_outbox (recipient_id, recipient_email, template, payload, request_id)
  select p.id, p.email, p_template, coalesce(p_payload, '{}'::jsonb), p_request_id
  from public.profiles p
  where p.is_active
    and exists (
      select 1 from public.role_assignments ra
      where ra.user_id = p.id and ra.role = 'super_admin' and ra.is_active
    );
end;
$$;

-- ----------------------------------------------------------------------------
-- Role assignment integrity triggers
-- ----------------------------------------------------------------------------
create or replace function app.validate_role_assignment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_profile public.profiles%rowtype;
begin
  select * into v_profile from public.profiles where id = new.user_id;
  if not found then
    raise exception 'Profile not found for role assignment' using errcode = '23503';
  end if;
  if new.role in ('coordinator', 'dy_hod', 'super_admin', 'faculty') and v_profile.account_type <> 'staff' then
    raise exception 'Only staff accounts can hold the % role', new.role using errcode = '23514';
  end if;
  if new.role = 'student' and (v_profile.account_type <> 'student' or new.department_id is distinct from v_profile.department_id) then
    raise exception 'The student role must match a student account and its department' using errcode = '23514';
  end if;
  if tg_op = 'UPDATE' then
    if old.user_id <> new.user_id
       or old.role <> new.role
       or old.department_id is distinct from new.department_id
       or old.permission_type_id is distinct from new.permission_type_id then
      raise exception 'Role assignment scope cannot be modified; revoke it and create a new assignment instead' using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

create trigger role_assignments_validate
  before insert or update on public.role_assignments
  for each row execute function app.validate_role_assignment();

create or replace function app.guard_last_super_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.role = 'super_admin' and old.is_active
     and (tg_op = 'DELETE' or new.is_active = false) then
    if not exists (
      select 1
      from public.role_assignments ra
      join public.profiles p on p.id = ra.user_id
      where ra.role = 'super_admin' and ra.is_active and ra.id <> old.id and p.is_active
    ) then
      raise exception 'Cannot remove the last active super admin' using errcode = '23514';
    end if;
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create trigger role_assignments_guard_last_admin
  before update or delete on public.role_assignments
  for each row execute function app.guard_last_super_admin();

-- Equivalent guard on the profile's active flag: deactivating (or deleting) the
-- last active super admin's account must fail even if the caller goes straight
-- to the table (e.g. service role or SQL editor).
create or replace function app.guard_last_super_admin_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_after_active boolean;
begin
  if tg_op = 'DELETE' then
    v_after_active := false;
  else
    v_after_active := new.is_active;
  end if;
  if old.is_active and not v_after_active
     and exists (
       select 1 from public.role_assignments ra
       where ra.user_id = old.id and ra.role = 'super_admin' and ra.is_active
     )
     and not exists (
       select 1
       from public.role_assignments ra
       join public.profiles p on p.id = ra.user_id
       where ra.role = 'super_admin' and ra.is_active and p.is_active and p.id <> old.id
     ) then
    raise exception 'Cannot deactivate the last active super admin' using errcode = '23514';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create trigger profiles_guard_last_admin
  before update or delete on public.profiles
  for each row execute function app.guard_last_super_admin_profile();

-- ----------------------------------------------------------------------------
-- Request payload validation (common fields + dynamic category fields)
-- ----------------------------------------------------------------------------
create or replace function app.sanitize_request_payload(
  p_permission_type_id uuid,
  p_payload jsonb,
  p_strict boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_type public.permission_types%rowtype;
  v_title text;
  v_reason text;
  v_organizer text;
  v_event_name text;
  v_event_url text;
  v_venue text;
  v_event_start date;
  v_event_end date;
  v_start timestamptz;
  v_end timestamptz;
  v_duration numeric(10, 2);
  v_max_hours numeric;
  v_custom jsonb := '{}'::jsonb;
  v_input jsonb := coalesce(p_payload -> 'custom_fields', '{}'::jsonb);
  v_field public.permission_type_fields%rowtype;
  v_raw jsonb;
  v_val text;
  v_errors text[] := '{}';
begin
  select * into v_type from public.permission_types where id = p_permission_type_id;
  if not found then
    raise exception 'Permission category not found' using errcode = 'P0002';
  end if;
  if jsonb_typeof(p_payload) is distinct from 'object' then
    raise exception 'Invalid request payload' using errcode = '22023';
  end if;
  if jsonb_typeof(v_input) is distinct from 'object' then
    raise exception 'custom_fields must be a JSON object' using errcode = '22023';
  end if;

  v_title := btrim(coalesce(p_payload ->> 'title', ''));
  v_reason := btrim(coalesce(p_payload ->> 'reason', ''));
  v_organizer := nullif(btrim(coalesce(p_payload ->> 'organizer', '')), '');
  v_event_name := nullif(btrim(coalesce(p_payload ->> 'event_name', '')), '');
  v_event_url := nullif(btrim(coalesce(p_payload ->> 'event_url', '')), '');
  v_venue := nullif(btrim(coalesce(p_payload ->> 'venue', '')), '');

  if length(v_title) < 1 then v_errors := array_append(v_errors, 'Title is required'); end if;
  if length(v_title) > 150 then v_errors := array_append(v_errors, 'Title must be 150 characters or fewer'); end if;
  if length(v_reason) < 1 then v_errors := array_append(v_errors, 'Reason is required'); end if;
  if length(v_reason) > 3000 then v_errors := array_append(v_errors, 'Reason must be 3000 characters or fewer'); end if;
  if v_organizer is not null and length(v_organizer) > 200 then v_errors := array_append(v_errors, 'Organizer must be 200 characters or fewer'); end if;
  if v_event_name is not null and length(v_event_name) > 200 then v_errors := array_append(v_errors, 'Event name must be 200 characters or fewer'); end if;
  if v_venue is not null and length(v_venue) > 200 then v_errors := array_append(v_errors, 'Venue must be 200 characters or fewer'); end if;
  if v_event_url is not null and (length(v_event_url) > 500 or v_event_url !~* '^https?://[^\s]+$') then
    v_errors := array_append(v_errors, 'Event URL must be a valid http(s) URL');
  end if;

  begin
    v_start := nullif(p_payload ->> 'permission_start', '')::timestamptz;
    v_end := nullif(p_payload ->> 'permission_end', '')::timestamptz;
  exception when others then
    raise exception 'Permission start and end must be valid date-times' using errcode = '22007';
  end;
  if v_start is null or v_end is null then
    raise exception 'Permission start and end date-times are required' using errcode = '23514';
  end if;
  if v_end <= v_start then
    raise exception 'Permission end must be after permission start' using errcode = '23514';
  end if;

  begin
    v_event_start := nullif(p_payload ->> 'event_start_date', '')::date;
    v_event_end := nullif(p_payload ->> 'event_end_date', '')::date;
  exception when others then
    raise exception 'Event dates must be valid dates (YYYY-MM-DD)' using errcode = '22007';
  end;
  if v_event_start is not null and v_event_end is not null and v_event_end < v_event_start then
    raise exception 'Event end date cannot be before event start date' using errcode = '23514';
  end if;

  v_duration := round((extract(epoch from (v_end - v_start)) / 3600.0)::numeric, 2);
  v_max_hours := coalesce(app.get_setting_text('max_permission_duration_hours', '2160')::numeric, 2160);
  if v_duration > v_max_hours then
    raise exception 'Requested permission duration (%.2f hours) exceeds the maximum allowed (%s hours)', v_duration, v_max_hours using errcode = '23514';
  end if;

  -- Dynamic fields: only keys defined for the category are kept.
  for v_field in
    select * from public.permission_type_fields
    where permission_type_id = p_permission_type_id
    order by sort_order, field_key
  loop
    v_raw := v_input -> v_field.field_key;
    if v_raw is null or jsonb_typeof(v_raw) = 'null' then
      if v_field.is_required and p_strict then
        v_errors := array_append(v_errors, v_field.label || ' is required');
      end if;
      continue;
    end if;

    if v_field.field_type = 'checkbox' then
      if jsonb_typeof(v_raw) = 'boolean' then
        v_custom := v_custom || jsonb_build_object(v_field.field_key, v_raw);
      elsif lower(v_raw #>> '{}') in ('true', 'false') then
        v_custom := v_custom || jsonb_build_object(v_field.field_key, (lower(v_raw #>> '{}') = 'true'));
      else
        v_errors := array_append(v_errors, v_field.label || ' must be true or false');
      end if;
      continue;
    end if;

    if jsonb_typeof(v_raw) not in ('string', 'number') then
      v_errors := array_append(v_errors, v_field.label || ' has an invalid value');
      continue;
    end if;
    v_val := btrim(v_raw #>> '{}');
    if v_val = '' then
      if v_field.is_required and p_strict then
        v_errors := array_append(v_errors, v_field.label || ' is required');
      end if;
      continue;
    end if;
    if length(v_val) > 1000 then
      v_errors := array_append(v_errors, v_field.label || ' is too long (max 1000 characters)');
      continue;
    end if;
    case v_field.field_type
      when 'number' then
        if v_val !~ '^-?[0-9]+(\.[0-9]+)?$' then
          v_errors := array_append(v_errors, v_field.label || ' must be a number');
        end if;
      when 'date' then
        begin
          perform v_val::date;
        exception when others then
          v_errors := array_append(v_errors, v_field.label || ' must be a valid date (YYYY-MM-DD)');
        end;
      when 'url' then
        if v_val !~* '^https?://[^\s]+$' then
          v_errors := array_append(v_errors, v_field.label || ' must be a valid http(s) URL');
        end if;
      when 'email' then
        if v_val !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
          v_errors := array_append(v_errors, v_field.label || ' must be a valid email address');
        end if;
      when 'select' then
        if not exists (select 1 from jsonb_array_elements_text(v_field.options) o where o = v_val) then
          v_errors := array_append(v_errors, v_field.label || ' has an invalid option');
        end if;
      else
        null;
    end case;
    v_custom := v_custom || jsonb_build_object(v_field.field_key, v_val);
  end loop;

  if p_strict then
    if length(v_title) < 3 then
      v_errors := array_append(v_errors, 'Title must be at least 3 characters');
    end if;
    if length(v_reason) < 10 then
      v_errors := array_append(v_errors, 'Reason must be at least 10 characters');
    end if;
  end if;

  if coalesce(array_length(v_errors, 1), 0) > 0 then
    raise exception '%', array_to_string(v_errors, '; ') using errcode = '23514';
  end if;

  return jsonb_build_object(
    'title', v_title,
    'reason', v_reason,
    'organizer', v_organizer,
    'event_name', v_event_name,
    'event_url', v_event_url,
    'venue', v_venue,
    'event_start_date', v_event_start,
    'event_end_date', v_event_end,
    'permission_start', v_start,
    'permission_end', v_end,
    'custom_fields', v_custom,
    'requested_duration_hours', v_duration
  );
end;
$$;

-- ----------------------------------------------------------------------------
-- Draft creation / editing / submission
-- ----------------------------------------------------------------------------
create or replace function app.save_request(p_request_id uuid, p_payload jsonb, p_submit boolean)
returns public.permission_requests
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_req public.permission_requests%rowtype;
  v_data jsonb;
  v_type uuid;
  v_no_decision boolean;
begin
  if v_uid is null or not app.is_active_user() or not app.has_role('student') then
    raise exception 'Only verified, active students can save permission requests' using errcode = '42501';
  end if;

  if p_request_id is null then
    v_type := nullif(p_payload ->> 'permission_type_id', '')::uuid;
    if v_type is null then
      raise exception 'Permission category is required' using errcode = '23514';
    end if;
    if not exists (select 1 from public.permission_types where id = v_type and is_active) then
      raise exception 'Permission category is not available' using errcode = 'P0002';
    end if;
    v_data := app.sanitize_request_payload(v_type, p_payload, false);
    insert into public.permission_requests (
      student_id, permission_type_id, title, reason, organizer, event_name, event_url, venue,
      event_start_date, event_end_date, permission_start, permission_end, custom_fields, requested_duration_hours
    ) values (
      v_uid, v_type, v_data ->> 'title', v_data ->> 'reason', v_data ->> 'organizer', v_data ->> 'event_name',
      v_data ->> 'event_url', v_data ->> 'venue',
      nullif(v_data ->> 'event_start_date', '')::date, nullif(v_data ->> 'event_end_date', '')::date,
      (v_data ->> 'permission_start')::timestamptz, (v_data ->> 'permission_end')::timestamptz,
      coalesce(v_data -> 'custom_fields', '{}'::jsonb), (v_data ->> 'requested_duration_hours')::numeric
    ) returning * into v_req;
  else
    select * into v_req from public.permission_requests where id = p_request_id for update;
    if not found then
      raise exception 'Request not found' using errcode = 'P0002';
    end if;
    if v_req.student_id <> v_uid then
      raise exception 'You can only modify your own requests' using errcode = '42501';
    end if;

    if v_req.status = 'draft' then
      v_data := app.sanitize_request_payload(v_req.permission_type_id, p_payload, false);
      update public.permission_requests set
        title = v_data ->> 'title',
        reason = v_data ->> 'reason',
        organizer = v_data ->> 'organizer',
        event_name = v_data ->> 'event_name',
        event_url = v_data ->> 'event_url',
        venue = v_data ->> 'venue',
        event_start_date = nullif(v_data ->> 'event_start_date', '')::date,
        event_end_date = nullif(v_data ->> 'event_end_date', '')::date,
        permission_start = (v_data ->> 'permission_start')::timestamptz,
        permission_end = (v_data ->> 'permission_end')::timestamptz,
        custom_fields = coalesce(v_data -> 'custom_fields', '{}'::jsonb),
        requested_duration_hours = (v_data ->> 'requested_duration_hours')::numeric
      where id = p_request_id returning * into v_req;
    elsif v_req.status = 'awaiting_coordinator' then
      if lower(coalesce(app.get_setting_text('allow_student_edit_while_pending', 'true'), 'true')) <> 'true' then
        raise exception 'Requests cannot be edited after submission' using errcode = '23514';
      end if;
      select not exists (
        select 1 from public.approval_steps st where st.request_id = v_req.id and st.status <> 'pending'
      ) into v_no_decision;
      if not v_no_decision then
        raise exception 'This request can no longer be edited because a reviewer has already acted on it' using errcode = '23514';
      end if;
      v_data := app.sanitize_request_payload(v_req.permission_type_id, p_payload, true);
      -- Policy snapshot is intentionally NOT refreshed: existing requests keep
      -- the policy captured at submission. Escalation is recalculated from it.
      update public.permission_requests set
        title = v_data ->> 'title',
        reason = v_data ->> 'reason',
        organizer = v_data ->> 'organizer',
        event_name = v_data ->> 'event_name',
        event_url = v_data ->> 'event_url',
        venue = v_data ->> 'venue',
        event_start_date = nullif(v_data ->> 'event_start_date', '')::date,
        event_end_date = nullif(v_data ->> 'event_end_date', '')::date,
        permission_start = (v_data ->> 'permission_start')::timestamptz,
        permission_end = (v_data ->> 'permission_end')::timestamptz,
        custom_fields = coalesce(v_data -> 'custom_fields', '{}'::jsonb),
        requested_duration_hours = (v_data ->> 'requested_duration_hours')::numeric,
        requires_dy_hod = (
          coalesce((v_req.policy_snapshot ->> 'escalation_enabled')::boolean, false)
          and (v_data ->> 'requested_duration_hours')::numeric > coalesce((v_req.policy_snapshot ->> 'dy_hod_threshold_hours')::numeric, 0)
        )
      where id = p_request_id returning * into v_req;
      perform app.log_request_event(v_req.id, 'request_updated', v_uid, 'student', jsonb_build_object(
        'requested_duration_hours', v_req.requested_duration_hours,
        'requires_dy_hod', v_req.requires_dy_hod
      ));
    else
      raise exception 'This request can no longer be edited (status: %)', v_req.status using errcode = '23514';
    end if;
  end if;

  if p_submit then
    v_req := app.submit_request(v_req.id);
  end if;
  return v_req;
end;
$$;

create or replace function app.submit_request(p_request_id uuid)
returns public.permission_requests
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_req public.permission_requests%rowtype;
  v_type public.permission_types%rowtype;
  v_policy public.approval_policies%rowtype;
  v_data jsonb;
  v_snapshot jsonb;
  v_requires boolean;
  v_evidence_count integer;
  v_student public.profiles%rowtype;
  v_coord_count integer;
  v_payload jsonb;
begin
  if v_uid is null or not app.is_active_user() or not app.has_role('student') then
    raise exception 'Only verified, active students can submit requests' using errcode = '42501';
  end if;
  select * into v_req from public.permission_requests where id = p_request_id for update;
  if not found then
    raise exception 'Request not found' using errcode = 'P0002';
  end if;
  if v_req.student_id <> v_uid then
    raise exception 'You can only submit your own requests' using errcode = '42501';
  end if;
  if v_req.status <> 'draft' then
    raise exception 'Only draft requests can be submitted (current status: %)', v_req.status using errcode = '23514';
  end if;

  select * into v_type from public.permission_types where id = v_req.permission_type_id;
  if not found or not v_type.is_active then
    raise exception 'This permission category is no longer available' using errcode = '23514';
  end if;

  v_data := app.sanitize_request_payload(v_req.permission_type_id, jsonb_build_object(
    'title', v_req.title, 'reason', v_req.reason, 'organizer', v_req.organizer, 'event_name', v_req.event_name,
    'event_url', v_req.event_url, 'venue', v_req.venue, 'event_start_date', v_req.event_start_date,
    'event_end_date', v_req.event_end_date, 'permission_start', v_req.permission_start,
    'permission_end', v_req.permission_end, 'custom_fields', v_req.custom_fields
  ), true);

  select * into v_policy from public.approval_policies where permission_type_id = v_req.permission_type_id;
  if not found then
    raise exception 'No approval policy is configured for this category. Please contact the administrator.' using errcode = 'P0002';
  end if;

  if exists (select 1 from public.request_evidence where request_id = v_req.id and upload_status = 'pending_upload') then
    raise exception 'A supporting document is still uploading or awaiting verification. Wait for it to finish or remove it before submitting.' using errcode = '23514';
  end if;
  select count(*) into v_evidence_count
    from public.request_evidence where request_id = v_req.id and upload_status = 'stored';
  if v_type.requires_evidence and v_evidence_count = 0 then
    raise exception 'At least one verified supporting document is required before submitting this request' using errcode = '23514';
  end if;

  select * into v_student from public.profiles where id = v_req.student_id;
  select count(*) into v_coord_count
    from public.role_assignments ra
    join public.profiles p on p.id = ra.user_id
   where ra.role = 'coordinator' and ra.is_active and p.is_active and p.account_type = 'staff'
     and ra.department_id = v_student.department_id
     and (ra.permission_type_id is null or ra.permission_type_id = v_req.permission_type_id);
  if v_coord_count = 0 then
    raise exception 'No permission coordinator is currently assigned for this category in your department. Please contact the administrator.' using errcode = 'P0002';
  end if;

  v_snapshot := jsonb_build_object(
    'policy_id', v_policy.id,
    'permission_type_id', v_policy.permission_type_id,
    'permission_type_code', v_type.code,
    'coordinator_approval_required', v_policy.coordinator_approval_required,
    'escalation_enabled', v_policy.escalation_enabled,
    'dy_hod_threshold_hours', v_policy.dy_hod_threshold_hours,
    'attendance_treatment', v_policy.attendance_treatment,
    'captured_at', now()
  );
  v_requires := v_policy.escalation_enabled
    and (v_data ->> 'requested_duration_hours')::numeric > v_policy.dy_hod_threshold_hours;

  update public.permission_requests set
    title = v_data ->> 'title',
    reason = v_data ->> 'reason',
    organizer = v_data ->> 'organizer',
    event_name = v_data ->> 'event_name',
    event_url = v_data ->> 'event_url',
    venue = v_data ->> 'venue',
    event_start_date = nullif(v_data ->> 'event_start_date', '')::date,
    event_end_date = nullif(v_data ->> 'event_end_date', '')::date,
    custom_fields = coalesce(v_data -> 'custom_fields', '{}'::jsonb),
    requested_duration_hours = (v_data ->> 'requested_duration_hours')::numeric,
    policy_snapshot = v_snapshot,
    requires_dy_hod = v_requires,
    status = 'awaiting_coordinator',
    current_step = 1,
    submitted_at = now()
  where id = v_req.id returning * into v_req;

  insert into public.approval_steps (request_id, step_number, stage, approver_role, status)
  values (v_req.id, 1, 'coordinator', 'coordinator', 'pending');

  perform app.log_request_event(v_req.id, 'request_submitted', v_uid, 'student', jsonb_build_object(
    'requested_duration_hours', v_req.requested_duration_hours,
    'requires_dy_hod', v_req.requires_dy_hod,
    'permission_type_code', v_type.code,
    'dy_hod_threshold_hours', v_policy.dy_hod_threshold_hours,
    'escalation_enabled', v_policy.escalation_enabled
  ));

  v_payload := jsonb_build_object(
    'category', v_type.name,
    'title', v_req.title,
    'student_name', v_student.full_name,
    'duration_hours', v_req.requested_duration_hours
  );
  perform app.enqueue_notification(v_uid, 'request_submitted', jsonb_build_object('category', v_type.name, 'title', v_req.title), v_req.id);
  perform app.notify_coordinators(v_req.id, 'coordinator_review_required', v_payload);
  return v_req;
end;
$$;

create or replace function app.withdraw_request(p_request_id uuid)
returns public.permission_requests
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_req public.permission_requests%rowtype;
  v_was_draft boolean;
  v_days numeric;
  v_type_name text;
  v_student_name text;
begin
  if v_uid is null or not app.is_active_user() or not app.has_role('student') then
    raise exception 'Only verified, active students can withdraw requests' using errcode = '42501';
  end if;
  select * into v_req from public.permission_requests where id = p_request_id for update;
  if not found then
    raise exception 'Request not found' using errcode = 'P0002';
  end if;
  if v_req.student_id <> v_uid then
    raise exception 'You can only withdraw your own requests' using errcode = '42501';
  end if;
  if v_req.status not in ('draft', 'awaiting_coordinator') then
    raise exception 'Only draft requests or requests still awaiting the coordinator can be withdrawn (current status: %)', v_req.status using errcode = '23514';
  end if;
  if v_req.status = 'awaiting_coordinator'
     and exists (select 1 from public.approval_steps where request_id = v_req.id and status <> 'pending') then
    raise exception 'This request can no longer be withdrawn because a reviewer has already acted on it' using errcode = '23514';
  end if;

  v_was_draft := v_req.status = 'draft';

  if not v_was_draft then
    update public.approval_steps
       set status = 'cancelled', decision_remarks = 'Withdrawn by the student'
     where request_id = v_req.id and status = 'pending';
  end if;

  update public.permission_requests
     set status = 'withdrawn', withdrawn_at = now()
   where id = v_req.id returning * into v_req;

  perform app.log_request_event(v_req.id, case when v_was_draft then 'draft_discarded' else 'withdrawn' end,
    v_uid, 'student', jsonb_build_object('previous_status', case when v_was_draft then 'draft' else 'awaiting_coordinator' end));

  v_days := coalesce(app.get_setting_text('withdrawn_evidence_retention_days', '30')::numeric, 30);
  perform app.queue_evidence_deletion(v_req.id, 'withdrawn_retention', now() + make_interval(secs => v_days * 86400), false, v_uid, 'student');

  if not v_was_draft then
    select name into v_type_name from public.permission_types where id = v_req.permission_type_id;
    select full_name into v_student_name from public.profiles where id = v_req.student_id;
    perform app.notify_coordinators(v_req.id, 'withdrawn', jsonb_build_object(
      'category', v_type_name, 'title', v_req.title, 'student_name', v_student_name
    ));
  end if;
  return v_req;
end;
$$;

-- ----------------------------------------------------------------------------
-- Evidence lifecycle helpers
-- ----------------------------------------------------------------------------
create or replace function app.queue_evidence_deletion(
  p_request_id uuid,
  p_reason public.deletion_reason,
  p_run_after timestamptz,
  p_mark_queued boolean,
  p_actor uuid,
  p_actor_role text
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ev public.request_evidence%rowtype;
  v_count integer := 0;
  v_reason public.deletion_reason;
  v_run timestamptz;
begin
  for v_ev in
    select * from public.request_evidence
    where request_id = p_request_id and upload_status in ('stored', 'pending_upload')
    for update
  loop
    if v_ev.upload_status = 'pending_upload' then
      -- An abandoned upload: the client may or may not have written the object,
      -- so queue it for deletion as well (the worker treats "not found" as success).
      update public.request_evidence
         set upload_status = 'invalid', original_filename = null
       where id = v_ev.id;
      v_reason := 'abandoned_upload';
      v_run := now();
    else
      if p_mark_queued then
        update public.request_evidence set upload_status = 'deletion_queued' where id = v_ev.id;
      end if;
      v_reason := p_reason;
      v_run := p_run_after;
    end if;

    if not exists (
      select 1 from public.evidence_deletion_jobs
      where evidence_id = v_ev.id and status in ('pending', 'processing')
    ) then
      insert into public.evidence_deletion_jobs (evidence_id, request_id, storage_path, reason, run_after)
      values (v_ev.id, p_request_id, v_ev.storage_path, v_reason, v_run);
      v_count := v_count + 1;
      perform app.log_request_event(p_request_id, 'evidence_deletion_queued', p_actor, p_actor_role, jsonb_build_object(
        'evidence_id', v_ev.id, 'reason', v_reason, 'run_after', v_run
      ));
    end if;
  end loop;
  return v_count;
end;
$$;

create or replace function public.authorize_evidence_upload(
  p_request_id uuid,
  p_filename text,
  p_mime_type text,
  p_size_bytes bigint
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_req public.permission_requests%rowtype;
  v_type public.permission_types%rowtype;
  v_max_size bigint;
  v_allowed jsonb;
  v_max_files integer;
  v_count integer;
  v_ext text;
  v_path text;
  v_id uuid;
  v_name text;
  v_stale public.request_evidence%rowtype;
begin
  if v_uid is null or not app.is_active_user() or not app.has_role('student') then
    raise exception 'Only verified, active students can upload evidence' using errcode = '42501';
  end if;
  select * into v_req from public.permission_requests where id = p_request_id for update;
  if not found then
    raise exception 'Request not found' using errcode = 'P0002';
  end if;
  if v_req.student_id <> v_uid then
    raise exception 'You can only upload evidence to your own requests' using errcode = '42501';
  end if;

  if v_req.status = 'awaiting_coordinator' then
    if lower(coalesce(app.get_setting_text('allow_student_edit_while_pending', 'true'), 'true')) <> 'true'
       or exists (select 1 from public.approval_steps where request_id = v_req.id and status <> 'pending') then
      raise exception 'Evidence can no longer be changed because the request is locked' using errcode = '23514';
    end if;
  elsif v_req.status <> 'draft' then
    raise exception 'Evidence cannot be added to a request with status %', v_req.status using errcode = '23514';
  end if;

  select * into v_type from public.permission_types where id = v_req.permission_type_id;

  -- Expire stale pending uploads (> 60 min) and queue any orphaned object for deletion.
  for v_stale in
    select * from public.request_evidence
    where request_id = v_req.id and upload_status = 'pending_upload' and created_at < now() - interval '60 minutes'
    for update
  loop
    update public.request_evidence set upload_status = 'invalid', original_filename = null where id = v_stale.id;
    insert into public.evidence_deletion_jobs (evidence_id, request_id, storage_path, reason, run_after)
    values (v_stale.id, v_req.id, v_stale.storage_path, 'abandoned_upload', now());
  end loop;

  v_max_size := coalesce(app.get_setting_text('max_upload_size_bytes', '5242880')::bigint, 5242880);
  v_allowed := coalesce(app.get_setting('allowed_evidence_mime_types', '["image/jpeg","image/png","image/webp","application/pdf"]'::jsonb), '[]'::jsonb);
  if p_size_bytes is null or p_size_bytes <= 0 or p_size_bytes > v_max_size then
    raise exception 'File size must be between 1 byte and % bytes', v_max_size using errcode = '23514';
  end if;
  if not exists (select 1 from jsonb_array_elements_text(v_allowed) a where a = lower(coalesce(p_mime_type, ''))) then
    raise exception 'File type "%" is not allowed. Allowed types: %', coalesce(p_mime_type, ''),
      (select string_agg(x, ', ') from jsonb_array_elements_text(v_allowed) x) using errcode = '23514';
  end if;

  v_max_files := least(v_type.max_evidence_files, coalesce(app.get_setting_text('max_evidence_files_per_request', '5')::integer, 5));
  select count(*) into v_count
    from public.request_evidence
   where request_id = v_req.id and upload_status in ('pending_upload', 'stored', 'deletion_queued');
  if v_count >= v_max_files then
    raise exception 'Maximum of % supporting document(s) allowed for this request', v_max_files using errcode = '23514';
  end if;

  v_ext := case lower(p_mime_type)
    when 'image/jpeg' then 'jpg'
    when 'image/png' then 'png'
    when 'image/webp' then 'webp'
    when 'application/pdf' then 'pdf'
    else 'bin'
  end;
  v_path := v_uid::text || '/' || v_req.id::text || '/' || replace(gen_random_uuid()::text, '-', '') || '.' || v_ext;
  v_name := left(regexp_replace(coalesce(nullif(btrim(p_filename), ''), 'evidence.' || v_ext), '^.*[\\/]', ''), 200);

  insert into public.request_evidence (request_id, student_id, storage_path, original_filename, declared_mime_type, size_bytes)
  values (v_req.id, v_uid, v_path, v_name, lower(p_mime_type), p_size_bytes)
  returning id into v_id;

  return jsonb_build_object('evidence_id', v_id, 'storage_path', v_path, 'max_size_bytes', v_max_size);
end;
$$;

create or replace function public.get_evidence_access(p_evidence_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row record;
begin
  if not app.can_access_evidence(p_evidence_id) then
    raise exception 'You are not authorised to access this evidence' using errcode = '42501';
  end if;
  select e.id, e.storage_path, e.declared_mime_type, e.original_filename, e.size_bytes
    into v_row from public.request_evidence e where e.id = p_evidence_id;
  return jsonb_build_object(
    'evidence_id', v_row.id,
    'storage_path', v_row.storage_path,
    'mime_type', v_row.declared_mime_type,
    'original_filename', v_row.original_filename,
    'size_bytes', v_row.size_bytes
  );
end;
$$;

create or replace function public.remove_evidence(p_evidence_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_ev public.request_evidence%rowtype;
  v_req public.permission_requests%rowtype;
begin
  if v_uid is null or not app.is_active_user() or not app.has_role('student') then
    raise exception 'Only verified, active students can remove evidence' using errcode = '42501';
  end if;
  select * into v_ev from public.request_evidence where id = p_evidence_id for update;
  if not found then
    raise exception 'Evidence not found' using errcode = 'P0002';
  end if;
  if v_ev.student_id <> v_uid then
    raise exception 'You can only remove evidence from your own requests' using errcode = '42501';
  end if;
  select * into v_req from public.permission_requests where id = v_ev.request_id for update;
  if v_req.status = 'awaiting_coordinator' then
    if lower(coalesce(app.get_setting_text('allow_student_edit_while_pending', 'true'), 'true')) <> 'true'
       or exists (select 1 from public.approval_steps where request_id = v_req.id and status <> 'pending') then
      raise exception 'Evidence can no longer be changed because the request is locked' using errcode = '23514';
    end if;
  elsif v_req.status <> 'draft' then
    raise exception 'Evidence cannot be removed from a request with status %', v_req.status using errcode = '23514';
  end if;
  if v_ev.upload_status not in ('stored', 'pending_upload') then
    raise exception 'This evidence can no longer be removed' using errcode = '23514';
  end if;

  if v_ev.upload_status = 'pending_upload' then
    update public.request_evidence set upload_status = 'invalid', original_filename = null where id = v_ev.id;
  else
    update public.request_evidence set upload_status = 'deletion_queued' where id = v_ev.id;
  end if;
  if not exists (
    select 1 from public.evidence_deletion_jobs where evidence_id = v_ev.id and status in ('pending', 'processing')
  ) then
    insert into public.evidence_deletion_jobs (evidence_id, request_id, storage_path, reason, run_after)
    values (
      v_ev.id, v_req.id, v_ev.storage_path,
      case when v_ev.upload_status = 'pending_upload' then 'abandoned_upload'::public.deletion_reason
           else 'student_removed'::public.deletion_reason end,
      now()
    );
  end if;
  perform app.log_request_event(v_req.id, 'evidence_removal_requested', v_uid, 'student', jsonb_build_object(
    'evidence_id', v_ev.id,
    'previous_status', v_ev.upload_status
  ));
end;
$$;

-- Worker-facing functions (execute granted to service_role only) ---------------

create or replace function public.claim_evidence_deletion_jobs(p_limit integer default 10)
returns setof public.evidence_deletion_jobs
language plpgsql
security definer
set search_path = ''
as $$
begin
  return query
  update public.evidence_deletion_jobs j
     set status = 'processing', locked_at = now(), updated_at = now()
   where j.id in (
     select id from public.evidence_deletion_jobs
      where (status = 'pending' and run_after <= now())
         or (status = 'processing' and locked_at < now() - interval '15 minutes')
      order by run_after
      limit greatest(1, least(coalesce(p_limit, 10), 100))
      for update skip locked
   )
  returning j.*;
end;
$$;

create or replace function public.complete_evidence_deletion(p_job_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_job public.evidence_deletion_jobs%rowtype;
  v_ev public.request_evidence%rowtype;
begin
  select * into v_job from public.evidence_deletion_jobs where id = p_job_id for update;
  if not found then
    raise exception 'Deletion job not found' using errcode = 'P0002';
  end if;
  if v_job.status = 'completed' then
    return jsonb_build_object('job_id', v_job.id, 'status', 'completed', 'already_completed', true);
  end if;
  update public.evidence_deletion_jobs
     set status = 'completed', completed_at = now(), locked_at = null, last_error = null
   where id = v_job.id;

  select * into v_ev from public.request_evidence where id = v_job.evidence_id for update;
  if found then
    -- Scrub identifying metadata, keep non-sensitive audit metadata + AI summaries.
    update public.request_evidence
       set upload_status = 'deleted',
           deleted_at = coalesce(deleted_at, now()),
           original_filename = null,
           sha256 = null,
           storage_path = 'deleted/' || id::text
     where id = v_ev.id;
  end if;

  perform app.log_request_event(v_job.request_id, 'evidence_deleted', null, 'system', jsonb_build_object(
    'evidence_id', v_job.evidence_id, 'job_id', v_job.id, 'reason', v_job.reason
  ));
  perform app.log_admin_audit('evidence.deleted', 'request_evidence', v_job.evidence_id::text, null, jsonb_build_object(
    'job_id', v_job.id, 'reason', v_job.reason, 'request_id', v_job.request_id
  ));
  return jsonb_build_object('job_id', v_job.id, 'evidence_id', v_job.evidence_id, 'status', 'completed');
end;
$$;

create or replace function public.fail_evidence_deletion(p_job_id uuid, p_error text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_job public.evidence_deletion_jobs%rowtype;
  v_attempts integer;
  v_exhausted boolean;
  v_delay interval;
begin
  select * into v_job from public.evidence_deletion_jobs where id = p_job_id for update;
  if not found then
    raise exception 'Deletion job not found' using errcode = 'P0002';
  end if;
  v_attempts := v_job.attempts + 1;
  v_exhausted := v_attempts >= v_job.max_attempts;
  v_delay := make_interval(secs => least(3600, (60 * power(2, v_attempts))::integer));

  update public.evidence_deletion_jobs
     set attempts = v_attempts,
         status = case when v_exhausted then 'failed'::public.deletion_job_status else 'pending'::public.deletion_job_status end,
         run_after = case when v_exhausted then run_after else now() + v_delay end,
         locked_at = null,
         last_error = left(coalesce(p_error, 'unknown error'), 500)
   where id = v_job.id;

  perform app.log_request_event(v_job.request_id, 'evidence_deletion_failed', null, 'system', jsonb_build_object(
    'evidence_id', v_job.evidence_id, 'job_id', v_job.id, 'attempts', v_attempts, 'will_retry', not v_exhausted
  ));
  if v_exhausted then
    perform app.notify_super_admins('evidence_deletion_failed', jsonb_build_object(
      'evidence_id', v_job.evidence_id, 'job_id', v_job.id, 'reason', v_job.reason,
      'error', left(coalesce(p_error, 'unknown error'), 200)
    ), v_job.request_id);
  end if;
  return jsonb_build_object(
    'job_id', v_job.id, 'attempts', v_attempts,
    'status', case when v_exhausted then 'failed' else 'pending' end,
    'will_retry', not v_exhausted
  );
end;
$$;

-- ----------------------------------------------------------------------------
-- Approval decisions (transactional, row-locked, stage-validated)
-- ----------------------------------------------------------------------------
create or replace function app.decide_request(
  p_request_id uuid,
  p_decision text,
  p_remarks text,
  p_override boolean,
  p_override_reason text
)
returns public.permission_requests
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_req public.permission_requests%rowtype;
  v_step public.approval_steps%rowtype;
  v_decision public.approval_step_status;
  v_remarks text;
  v_reason text;
  v_actor_role public.app_role;
  v_type public.permission_types%rowtype;
  v_student public.profiles%rowtype;
  v_payload jsonb;
  v_days numeric;
begin
  if v_uid is null or not app.is_active_user() then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if p_decision is null or p_decision not in ('approved', 'rejected') then
    raise exception 'Decision must be approved or rejected' using errcode = '22023';
  end if;
  v_decision := p_decision::public.approval_step_status;
  v_remarks := nullif(btrim(coalesce(p_remarks, '')), '');
  v_reason := nullif(btrim(coalesce(p_override_reason, '')), '');
  if length(v_remarks) > 2000 then
    raise exception 'Remarks must be 2000 characters or fewer' using errcode = '23514';
  end if;

  -- Lock the request row: concurrent decisions serialise here and the second
  -- caller then sees the updated status / step and is rejected.
  select * into v_req from public.permission_requests where id = p_request_id for update;
  if not found then
    raise exception 'Request not found' using errcode = 'P0002';
  end if;
  if v_req.status not in ('awaiting_coordinator', 'awaiting_dy_hod') then
    raise exception 'This request is not awaiting a decision (current status: %)', v_req.status using errcode = '23514';
  end if;
  if v_decision = 'rejected' and (v_remarks is null or length(v_remarks) < 3) then
    raise exception 'Rejection remarks are mandatory (at least 3 characters)' using errcode = '23514';
  end if;

  select * into v_step
    from public.approval_steps
   where request_id = v_req.id and status = 'pending'
   order by step_number
   limit 1
   for update;
  if not found then
    raise exception 'No pending approval step exists for this request' using errcode = '23514';
  end if;
  if (v_req.status = 'awaiting_coordinator' and v_step.stage <> 'coordinator')
     or (v_req.status = 'awaiting_dy_hod' and v_step.stage <> 'dy_hod') then
    raise exception 'Workflow state mismatch; the request cannot be processed' using errcode = '23514';
  end if;

  if p_override then
    if not app.is_super_admin() then
      raise exception 'Only a super admin can override a decision' using errcode = '42501';
    end if;
    if v_reason is null or length(v_reason) < 5 then
      raise exception 'An override reason of at least 5 characters is required' using errcode = '23514';
    end if;
    v_actor_role := 'super_admin';
  elsif v_step.stage = 'coordinator' then
    if not app.coordinator_can_review(v_req.id) then
      raise exception 'You are not an assigned coordinator for this request' using errcode = '42501';
    end if;
    v_actor_role := 'coordinator';
  else
    if not app.dy_hod_can_review(v_req.id) then
      raise exception 'You are not an authorised Deputy HOD for this request' using errcode = '42501';
    end if;
    v_actor_role := 'dy_hod';
  end if;

  select * into v_student from public.profiles where id = v_req.student_id;
  select * into v_type from public.permission_types where id = v_req.permission_type_id;
  v_payload := jsonb_build_object(
    'category', v_type.name, 'title', v_req.title, 'student_name', v_student.full_name
  );

  update public.approval_steps
     set status = v_decision,
         decision_remarks = v_remarks,
         decided_by = v_uid,
         decided_by_role = v_actor_role,
         decided_at = now(),
         is_override = p_override
   where id = v_step.id;

  perform app.log_request_event(
    v_req.id,
    'step_' || v_step.stage::text || '_' || v_decision::text,
    v_uid, v_actor_role::text,
    jsonb_strip_nulls(jsonb_build_object(
      'step_number', v_step.step_number, 'stage', v_step.stage,
      'is_override', p_override, 'override_reason', v_reason
    ))
  );

  if v_decision = 'rejected' then
    update public.permission_requests
       set status = 'rejected', final_decided_at = now(), final_decided_by = v_uid,
           final_decision_stage = v_step.stage, last_decided_at = now(), current_step = v_step.step_number
     where id = v_req.id returning * into v_req;

    perform app.log_request_event(v_req.id, 'request_rejected', v_uid, v_actor_role::text, jsonb_build_object(
      'stage', v_step.stage, 'is_override', p_override
    ));

    v_days := coalesce(app.get_setting_text('rejected_evidence_retention_days', '30')::numeric, 30);
    perform app.queue_evidence_deletion(v_req.id, 'rejected_retention',
      now() + make_interval(secs => v_days * 86400), false, v_uid, v_actor_role::text);

    perform app.enqueue_notification(v_req.student_id, 'request_rejected',
      v_payload || jsonb_build_object('stage', v_step.stage, 'remarks', v_remarks), v_req.id);

    if p_override then
      perform app.log_admin_audit('request.override_rejected', 'permission_request', v_req.id::text, v_reason,
        jsonb_build_object('stage', v_step.stage, 'step_number', v_step.step_number));
    end if;
  else
    if v_step.stage = 'coordinator' and v_req.requires_dy_hod and not p_override then
      update public.permission_requests
         set status = 'awaiting_dy_hod', current_step = 2, last_decided_at = now()
       where id = v_req.id returning * into v_req;

      insert into public.approval_steps (request_id, step_number, stage, approver_role, status)
      values (v_req.id, 2, 'dy_hod', 'dy_hod', 'pending');

      perform app.log_request_event(v_req.id, 'request_escalated', v_uid, v_actor_role::text, jsonb_build_object(
        'to_stage', 'dy_hod', 'step_number', 2
      ));
      perform app.enqueue_notification(v_req.student_id, 'coordinator_approved', v_payload, v_req.id);
      perform app.notify_dy_hods(v_req.id, 'dy_hod_review_required',
        v_payload || jsonb_build_object('duration_hours', v_req.requested_duration_hours));
    else
      update public.permission_requests
         set status = 'approved', final_decided_at = now(), final_decided_by = v_uid,
             final_decision_stage = v_step.stage, last_decided_at = now()
       where id = v_req.id returning * into v_req;

      perform app.log_request_event(v_req.id, 'request_approved', v_uid, v_actor_role::text, jsonb_build_object(
        'stage', v_step.stage, 'is_override', p_override
      ));

      -- Final approval: queue immediate deletion of all supporting evidence in
      -- the same transaction. The worker performs the actual storage deletion.
      perform app.queue_evidence_deletion(v_req.id, 'final_approved', now(), true, v_uid, v_actor_role::text);

      perform app.enqueue_notification(v_req.student_id, 'final_approved',
        v_payload || jsonb_build_object(
          'stage', v_step.stage,
          'attendance_treatment', v_req.policy_snapshot ->> 'attendance_treatment'
        ), v_req.id);

      if p_override then
        perform app.log_admin_audit('request.override_approved', 'permission_request', v_req.id::text, v_reason,
          jsonb_build_object('stage', v_step.stage, 'step_number', v_step.step_number));
      end if;
    end if;
  end if;
  return v_req;
end;
$$;

-- ----------------------------------------------------------------------------
-- Attendance outcomes (faculty, per class session)
-- ----------------------------------------------------------------------------
create or replace function public.record_attendance_outcome(
  p_request_id uuid,
  p_session_id uuid,
  p_outcome public.attendance_outcome,
  p_remarks text default null
)
returns public.permission_attendance_records
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_req public.permission_requests%rowtype;
  v_session public.class_sessions%rowtype;
  v_existing public.permission_attendance_records%rowtype;
  v_treatment public.attendance_treatment;
  v_remarks text := nullif(btrim(coalesce(p_remarks, '')), '');
  v_record public.permission_attendance_records%rowtype;
begin
  if v_uid is null or not app.is_active_user() or not app.has_role('faculty') then
    raise exception 'Only verified, active faculty can record attendance outcomes' using errcode = '42501';
  end if;
  if p_outcome is null then
    raise exception 'Attendance outcome is required' using errcode = '23514';
  end if;
  if length(v_remarks) > 1000 then
    raise exception 'Remarks must be 1000 characters or fewer' using errcode = '23514';
  end if;

  select * into v_session from public.class_sessions where id = p_session_id for share;
  if not found then
    raise exception 'Class session not found' using errcode = 'P0002';
  end if;
  if coalesce(v_session.substitute_faculty_id, v_session.faculty_id) <> v_uid or not app.faculty_teaches_session(p_session_id) then
    raise exception 'You can only record attendance outcomes for class sessions you teach' using errcode = '42501';
  end if;
  if v_session.status <> 'scheduled' then
    raise exception 'Attendance cannot be recorded for a % class session', v_session.status using errcode = '23514';
  end if;

  select * into v_req from public.permission_requests where id = p_request_id for share;
  if not found then
    raise exception 'Permission request not found' using errcode = 'P0002';
  end if;
  if v_req.status <> 'approved' then
    raise exception 'Attendance outcomes can only be recorded for approved permissions' using errcode = '23514';
  end if;
  if not exists (
    select 1 from public.course_enrollments ce
    where ce.offering_id = v_session.offering_id and ce.student_id = v_req.student_id and ce.is_active
  ) then
    raise exception 'The student is not actively enrolled in this class' using errcode = '42501';
  end if;
  if not (v_req.permission_start < v_session.end_time and v_req.permission_end > v_session.start_time) then
    raise exception 'The approved permission period does not overlap this class session' using errcode = '23514';
  end if;

  v_treatment := coalesce((v_req.policy_snapshot ->> 'attendance_treatment')::public.attendance_treatment, 'notify_only');
  if v_treatment = 'notify_only' then
    raise exception 'This permission is configured as notify-only; attendance outcomes cannot be recorded' using errcode = '23514';
  elsif v_treatment = 'od_eligible' and p_outcome not in ('od_marked', 'not_accepted') then
    raise exception 'For OD-eligible permissions only "od_marked" or "not_accepted" can be recorded' using errcode = '23514';
  elsif v_treatment = 'excused_absence' and p_outcome not in ('excused_absence', 'not_accepted') then
    raise exception 'For excused-absence permissions only "excused_absence" or "not_accepted" can be recorded' using errcode = '23514';
  end if;

  if p_outcome = 'not_accepted' and (v_remarks is null or length(v_remarks) < 3) then
    raise exception 'Remarks are mandatory when marking a permission as not accepted' using errcode = '23514';
  end if;

  select * into v_existing from public.permission_attendance_records
   where request_id = p_request_id and session_id = p_session_id for update;

  if found then
    if v_existing.outcome = p_outcome then
      raise exception 'An attendance outcome has already been recorded for this permission and class session' using errcode = '23505';
    end if;
    update public.permission_attendance_records
       set outcome = p_outcome, remarks = v_remarks, faculty_id = v_uid, updated_at = now()
     where id = v_existing.id returning * into v_record;
    perform app.log_request_event(p_request_id, 'attendance_updated', v_uid, 'faculty', jsonb_build_object(
      'record_id', v_record.id, 'session_id', p_session_id, 'previous_outcome', v_existing.outcome, 'outcome', p_outcome
    ));
  else
    begin
      insert into public.permission_attendance_records (request_id, session_id, student_id, faculty_id, outcome, remarks)
      values (p_request_id, p_session_id, v_req.student_id, v_uid, p_outcome, v_remarks)
      returning * into v_record;
    exception when unique_violation then
      raise exception 'An attendance outcome has already been recorded for this permission and class session' using errcode = '23505';
    end;
    perform app.log_request_event(p_request_id, 'attendance_recorded', v_uid, 'faculty', jsonb_build_object(
      'record_id', v_record.id, 'session_id', p_session_id, 'outcome', p_outcome
    ));
  end if;
  return v_record;
end;
$$;

-- ----------------------------------------------------------------------------
-- Timetable validation / synchronisation triggers
-- ----------------------------------------------------------------------------
create or replace function app.sync_offering_scope()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_dept uuid;
  v_year smallint;
begin
  select department_id, year_of_study into v_dept, v_year
    from public.sections where id = new.section_id;
  if v_dept is null then
    raise exception 'Section not found' using errcode = '23503';
  end if;
  new.department_id := v_dept;
  new.year_of_study := v_year;
  return new;
end;
$$;

create trigger course_offerings_sync_scope
  before insert or update of section_id on public.course_offerings
  for each row execute function app.sync_offering_scope();

create or replace function app.validate_enrollment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.profiles where id = new.student_id and account_type = 'student') then
    raise exception 'Only student accounts can be enrolled in course offerings' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger course_enrollments_validate
  before insert or update of student_id on public.course_enrollments
  for each row execute function app.validate_enrollment();

create or replace function app.validate_faculty_assignment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.profiles where id = new.faculty_id and account_type = 'staff') then
    raise exception 'Only staff accounts can be assigned to teach course offerings' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger faculty_assignments_validate
  before insert or update of faculty_id on public.faculty_course_assignments
  for each row execute function app.validate_faculty_assignment();

create or replace function app.validate_timetable_slot()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_section uuid;
  v_year uuid;
begin
  if not new.is_active then
    return new;
  end if;
  if not exists (
    select 1 from public.faculty_course_assignments fca
    where fca.offering_id = new.offering_id and fca.faculty_id = new.faculty_id and fca.is_active
  ) then
    raise exception 'Faculty member is not actively assigned to this course offering' using errcode = '23514';
  end if;
  select section_id, academic_year_id into v_section, v_year
    from public.course_offerings where id = new.offering_id;
  if v_section is null then
    raise exception 'Course offering not found' using errcode = '23503';
  end if;

  if exists (
    select 1
    from public.timetable_slots s
    join public.course_offerings o on o.id = s.offering_id
    where s.is_active and s.id <> new.id
      and s.day_of_week = new.day_of_week and s.period_number = new.period_number
      and o.section_id = v_section and o.academic_year_id = v_year
      and daterange(coalesce(s.valid_from, '-infinity'::date), coalesce(s.valid_to, 'infinity'::date), '[]')
          && daterange(coalesce(new.valid_from, '-infinity'::date), coalesce(new.valid_to, 'infinity'::date), '[]')
  ) then
    raise exception 'Timetable clash: this section already has an active class in that day and period' using errcode = '23505';
  end if;

  if exists (
    select 1
    from public.timetable_slots s
    where s.is_active and s.id <> new.id
      and s.day_of_week = new.day_of_week and s.period_number = new.period_number
      and s.faculty_id = new.faculty_id
      and daterange(coalesce(s.valid_from, '-infinity'::date), coalesce(s.valid_to, 'infinity'::date), '[]')
          && daterange(coalesce(new.valid_from, '-infinity'::date), coalesce(new.valid_to, 'infinity'::date), '[]')
  ) then
    raise exception 'Timetable clash: this faculty member already teaches another class in that day and period' using errcode = '23505';
  end if;
  return new;
end;
$$;

create trigger timetable_slots_validate
  before insert or update on public.timetable_slots
  for each row execute function app.validate_timetable_slot();

create or replace function app.validate_class_session()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.profiles where id = new.faculty_id and account_type = 'staff') then
    raise exception 'Class sessions must be assigned to a staff member' using errcode = '23514';
  end if;
  if new.substitute_faculty_id is not null
     and not exists (select 1 from public.profiles where id = new.substitute_faculty_id and account_type = 'staff') then
    raise exception 'Substitute faculty must be a staff member' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger class_sessions_validate
  before insert or update on public.class_sessions
  for each row execute function app.validate_class_session();

create or replace function app.handle_holiday_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.class_sessions cs
     set status = 'holiday', cancellation_reason = 'Holiday: ' || new.name
   where cs.session_date = new.holiday_date
     and cs.status = 'scheduled'
     and (
       new.department_id is null
       or exists (select 1 from public.course_offerings o where o.id = cs.offering_id and o.department_id = new.department_id)
     );
  return new;
end;
$$;

create trigger holidays_cancel_sessions
  after insert or update of holiday_date, department_id on public.holidays
  for each row execute function app.handle_holiday_change();

create or replace function public.generate_class_sessions(p_offering_id uuid, p_from date, p_to date)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_offering public.course_offerings%rowtype;
  v_tz text;
  v_count integer := 0;
begin
  if not app.is_super_admin() then
    raise exception 'Only super admins can generate class sessions' using errcode = '42501';
  end if;
  select * into v_offering from public.course_offerings where id = p_offering_id;
  if not found then
    raise exception 'Course offering not found' using errcode = 'P0002';
  end if;
  if p_from is null or p_to is null or p_to < p_from then
    raise exception 'A valid date range is required' using errcode = '23514';
  end if;
  if p_to - p_from > 366 then
    raise exception 'Date range cannot exceed 366 days' using errcode = '23514';
  end if;
  v_tz := coalesce(app.get_setting_text('college_timezone', 'Asia/Kolkata'), 'Asia/Kolkata');

  insert into public.class_sessions (offering_id, session_date, period_number, start_time, end_time, faculty_id, room)
  select v_offering.id, d.d, s.period_number,
         ((d.d + s.start_time) at time zone v_tz),
         ((d.d + s.end_time) at time zone v_tz),
         s.faculty_id, s.room
  from public.timetable_slots s
  cross join lateral (
    select gs::date as d from generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') gs
  ) d
  where s.offering_id = v_offering.id and s.is_active
    and extract(isodow from d.d) = s.day_of_week
    and (s.valid_from is null or d.d >= s.valid_from)
    and (s.valid_to is null or d.d <= s.valid_to)
    and not exists (
      select 1 from public.holidays h
      where h.holiday_date = d.d and (h.department_id is null or h.department_id = v_offering.department_id)
    )
    and not exists (
      select 1 from public.class_sessions cs
      where cs.offering_id = v_offering.id and cs.session_date = d.d and cs.period_number = s.period_number
    );
  get diagnostics v_count = row_count;

  perform app.log_admin_audit('class_sessions.generated', 'course_offering', v_offering.id::text, null,
    jsonb_build_object('from', p_from, 'to', p_to, 'created', v_count));
  return v_count;
end;
$$;

create or replace function public.reassign_offering_faculty(
  p_offering_id uuid,
  p_from_faculty_id uuid,
  p_to_faculty_id uuid,
  p_effective_from date
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_slots integer := 0;
  v_sessions integer := 0;
begin
  if not app.is_super_admin() then
    raise exception 'Only super admins can reassign faculty' using errcode = '42501';
  end if;
  if p_from_faculty_id = p_to_faculty_id then
    raise exception 'Choose two different faculty members' using errcode = '23514';
  end if;
  if p_effective_from is null then
    raise exception 'Effective date is required' using errcode = '23514';
  end if;
  if not exists (select 1 from public.course_offerings where id = p_offering_id) then
    raise exception 'Course offering not found' using errcode = 'P0002';
  end if;
  if not exists (select 1 from public.profiles where id = p_from_faculty_id and account_type = 'staff')
     or not exists (select 1 from public.profiles where id = p_to_faculty_id and account_type = 'staff') then
    raise exception 'Both faculty members must be staff accounts' using errcode = '23514';
  end if;
  if not exists (
    select 1 from public.faculty_course_assignments
    where offering_id = p_offering_id and faculty_id = p_from_faculty_id and is_active
  ) then
    raise exception 'The outgoing faculty member is not actively assigned to this offering' using errcode = '23514';
  end if;

  if exists (select 1 from public.faculty_course_assignments where offering_id = p_offering_id and faculty_id = p_to_faculty_id and is_active) then
    null;
  elsif exists (select 1 from public.faculty_course_assignments where offering_id = p_offering_id and faculty_id = p_to_faculty_id and not is_active) then
    update public.faculty_course_assignments
       set is_active = true, unassigned_at = null, assigned_at = now()
     where offering_id = p_offering_id and faculty_id = p_to_faculty_id and not is_active;
  else
    insert into public.faculty_course_assignments (offering_id, faculty_id, is_primary)
    values (p_offering_id, p_to_faculty_id, false);
  end if;

  update public.faculty_course_assignments
     set is_active = false, unassigned_at = now()
   where offering_id = p_offering_id and faculty_id = p_from_faculty_id and is_active;

  update public.timetable_slots
     set faculty_id = p_to_faculty_id
   where offering_id = p_offering_id and faculty_id = p_from_faculty_id and is_active;
  get diagnostics v_slots = row_count;

  update public.class_sessions
     set faculty_id = p_to_faculty_id
   where offering_id = p_offering_id and faculty_id = p_from_faculty_id
     and session_date >= p_effective_from and status = 'scheduled';
  get diagnostics v_sessions = row_count;

  perform app.log_admin_audit('offering.faculty_reassigned', 'course_offering', p_offering_id::text, null, jsonb_build_object(
    'from_faculty_id', p_from_faculty_id, 'to_faculty_id', p_to_faculty_id,
    'effective_from', p_effective_from, 'slots_updated', v_slots, 'sessions_updated', v_sessions
  ));
  return jsonb_build_object('slots_updated', v_slots, 'sessions_updated', v_sessions);
end;
$$;

-- ----------------------------------------------------------------------------
-- Admin RPCs
-- ----------------------------------------------------------------------------
create or replace function public.get_my_context()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_profile public.profiles%rowtype;
  v_roles jsonb;
  v_verified boolean;
  v_dept_name text;
  v_section_name text;
begin
  if auth.uid() is null then
    return jsonb_build_object('authenticated', false, 'verified', false, 'profile', null, 'roles', '[]'::jsonb,
      'is_super_admin', false, 'is_active_user', false);
  end if;
  v_verified := app.is_verified();
  select * into v_profile from public.profiles where id = auth.uid();
  if v_profile.id is not null then
    select name into v_dept_name from public.departments where id = v_profile.department_id;
    select name into v_section_name from public.sections where id = v_profile.section_id;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', ra.id, 'role', ra.role, 'department_id', ra.department_id, 'department_name', d.name,
      'department_code', d.code, 'permission_type_id', ra.permission_type_id,
      'permission_type_name', pt.name
    ) order by ra.role, d.name, pt.name), '[]'::jsonb)
    into v_roles
    from public.role_assignments ra
    left join public.departments d on d.id = ra.department_id
    left join public.permission_types pt on pt.id = ra.permission_type_id
   where ra.user_id = auth.uid() and ra.is_active;

  return jsonb_build_object(
    'authenticated', true,
    'verified', v_verified,
    'profile', case when v_profile.id is null then null else jsonb_build_object(
      'id', v_profile.id, 'email', v_profile.email, 'full_name', v_profile.full_name,
      'account_type', v_profile.account_type, 'roll_number', v_profile.roll_number,
      'staff_id', v_profile.staff_id, 'department_id', v_profile.department_id,
      'department_name', v_dept_name, 'section_id', v_profile.section_id,
      'section_name', v_section_name, 'is_active', v_profile.is_active
    ) end,
    'roles', v_roles,
    'is_super_admin', app.is_super_admin(),
    'is_active_user', app.is_active_user()
  );
end;
$$;

create or replace function public.get_public_settings()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_object_agg(key, value), '{}'::jsonb) from public.app_settings where is_public;
$$;

create or replace function public.mark_notification_read(p_notification_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not app.is_active_user() then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  update public.notification_outbox
     set is_read = true, read_at = coalesce(read_at, now())
   where id = p_notification_id and recipient_id = auth.uid();
  if not found then
    raise exception 'Notification not found' using errcode = 'P0002';
  end if;
end;
$$;

create or replace function public.admin_update_profile(
  p_profile_id uuid,
  p_full_name text,
  p_department_id uuid,
  p_section_id uuid
)
returns public.profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_profile public.profiles%rowtype;
  v_name text := btrim(coalesce(p_full_name, ''));
begin
  if not app.is_super_admin() then
    raise exception 'Only super admins can update profiles' using errcode = '42501';
  end if;
  if length(v_name) < 2 or length(v_name) > 120 then
    raise exception 'Full name must be between 2 and 120 characters' using errcode = '23514';
  end if;
  select * into v_profile from public.profiles where id = p_profile_id for update;
  if not found then
    raise exception 'Profile not found' using errcode = 'P0002';
  end if;
  if not exists (select 1 from public.departments where id = p_department_id) then
    raise exception 'Department not found' using errcode = 'P0002';
  end if;
  if v_profile.account_type = 'student' then
    if p_section_id is null or not exists (
      select 1 from public.sections where id = p_section_id and department_id = p_department_id
    ) then
      raise exception 'Students must be assigned to a valid section in their department' using errcode = '23514';
    end if;
  else
    p_section_id := null;
  end if;
  update public.profiles
     set full_name = v_name, department_id = p_department_id, section_id = p_section_id
   where id = p_profile_id returning * into v_profile;
  perform app.log_admin_audit('profile.updated', 'profile', p_profile_id::text, null,
    jsonb_build_object('department_id', p_department_id, 'section_id', p_section_id));
  return v_profile;
end;
$$;

create or replace function public.admin_set_user_active(p_user_id uuid, p_is_active boolean, p_reason text)
returns public.profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_profile public.profiles%rowtype;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if not app.is_super_admin() then
    raise exception 'Only super admins can change account status' using errcode = '42501';
  end if;
  if p_is_active is null then
    raise exception 'Active flag is required' using errcode = '23514';
  end if;
  if v_reason is null or length(v_reason) < 3 then
    raise exception 'A reason of at least 3 characters is required' using errcode = '23514';
  end if;
  if p_user_id = auth.uid() and not p_is_active then
    raise exception 'You cannot deactivate your own account' using errcode = '23514';
  end if;
  select * into v_profile from public.profiles where id = p_user_id for update;
  if not found then
    raise exception 'Profile not found' using errcode = 'P0002';
  end if;
  if not p_is_active and exists (
    select 1 from public.role_assignments ra
    where ra.user_id = p_user_id and ra.role = 'super_admin' and ra.is_active
  ) and not exists (
    select 1 from public.role_assignments ra
    join public.profiles p on p.id = ra.user_id
    where ra.role = 'super_admin' and ra.is_active and ra.user_id <> p_user_id and p.is_active
  ) then
    raise exception 'Cannot deactivate the last active super admin' using errcode = '23514';
  end if;
  update public.profiles set is_active = p_is_active where id = p_user_id returning * into v_profile;
  perform app.log_admin_audit(case when p_is_active then 'user.activated' else 'user.deactivated' end,
    'profile', p_user_id::text, v_reason, jsonb_build_object('is_active', p_is_active));
  return v_profile;
end;
$$;

create or replace function public.admin_grant_role(
  p_user_id uuid,
  p_role public.app_role,
  p_department_id uuid default null,
  p_permission_type_id uuid default null
)
returns public.role_assignments
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_profile public.profiles%rowtype;
  v_row public.role_assignments%rowtype;
  v_dept uuid := p_department_id;
  v_type uuid := p_permission_type_id;
begin
  if not app.is_super_admin() then
    raise exception 'Only super admins can grant roles' using errcode = '42501';
  end if;
  select * into v_profile from public.profiles where id = p_user_id;
  if not found then
    raise exception 'User not found' using errcode = 'P0002';
  end if;
  if p_role is null then
    raise exception 'Role is required' using errcode = '23514';
  end if;

  if p_role = 'super_admin' then
    v_dept := null;
    v_type := null;
  elsif p_role = 'student' then
    v_dept := v_profile.department_id;
    v_type := null;
  elsif p_role = 'faculty' then
    v_dept := coalesce(v_dept, v_profile.department_id);
    v_type := null;
  elsif p_role = 'dy_hod' then
    v_type := null;
    if v_dept is null or not exists (select 1 from public.departments where id = v_dept) then
      raise exception 'A valid department is required for the Deputy HOD role' using errcode = '23514';
    end if;
  elsif p_role = 'coordinator' then
    if v_dept is null or not exists (select 1 from public.departments where id = v_dept) then
      raise exception 'A valid department is required for the coordinator role' using errcode = '23514';
    end if;
    if v_type is not null and not exists (select 1 from public.permission_types where id = v_type) then
      raise exception 'Permission category not found' using errcode = 'P0002';
    end if;
  end if;

  begin
    insert into public.role_assignments (user_id, role, department_id, permission_type_id, assigned_by)
    values (p_user_id, p_role, v_dept, v_type, auth.uid())
    returning * into v_row;
  exception when unique_violation then
    raise exception 'This user already holds that active role assignment' using errcode = '23505';
  end;

  perform app.log_admin_audit('role.granted', 'role_assignment', v_row.id::text, null, jsonb_build_object(
    'user_id', p_user_id, 'role', p_role, 'department_id', v_dept, 'permission_type_id', v_type
  ));
  return v_row;
end;
$$;

create or replace function public.admin_revoke_role(p_assignment_id uuid, p_reason text default null)
returns public.role_assignments
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.role_assignments%rowtype;
begin
  if not app.is_super_admin() then
    raise exception 'Only super admins can revoke roles' using errcode = '42501';
  end if;
  select * into v_row from public.role_assignments where id = p_assignment_id for update;
  if not found then
    raise exception 'Role assignment not found' using errcode = 'P0002';
  end if;
  if not v_row.is_active then
    raise exception 'This role assignment is already revoked' using errcode = '23514';
  end if;
  update public.role_assignments
     set is_active = false, revoked_at = now(), revoked_by = auth.uid()
   where id = p_assignment_id returning * into v_row;
  perform app.log_admin_audit('role.revoked', 'role_assignment', v_row.id::text, nullif(btrim(coalesce(p_reason, '')), ''),
    jsonb_build_object('user_id', v_row.user_id, 'role', v_row.role));
  return v_row;
end;
$$;

create or replace function public.admin_import_roster(p_entries jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item jsonb;
  v_idx integer := 0;
  v_inserted integer := 0;
  v_updated integer := 0;
  v_skipped integer := 0;
  v_errors jsonb := '[]'::jsonb;
  v_email text;
  v_name text;
  v_type public.account_type;
  v_roll text;
  v_staff text;
  v_dept uuid;
  v_section uuid;
  v_active boolean;
  v_existing public.roster_entries%rowtype;
begin
  if not app.is_super_admin() then
    raise exception 'Only super admins can import the roster' using errcode = '42501';
  end if;
  if p_entries is null or jsonb_typeof(p_entries) <> 'array' then
    raise exception 'entries must be a JSON array' using errcode = '22023';
  end if;
  if jsonb_array_length(p_entries) > 2000 then
    raise exception 'Too many roster entries in one import (maximum 2000)' using errcode = '23514';
  end if;

  for v_item in select value from jsonb_array_elements(p_entries) loop
    v_idx := v_idx + 1;
    begin
      if jsonb_typeof(v_item) <> 'object' then
        raise exception 'entry must be an object';
      end if;
      v_email := lower(btrim(coalesce(v_item ->> 'email', '')));
      v_name := btrim(coalesce(v_item ->> 'full_name', ''));
      if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
        raise exception 'invalid email address';
      end if;
      if length(v_name) < 2 or length(v_name) > 120 then
        raise exception 'full_name must be between 2 and 120 characters';
      end if;
      if coalesce(v_item ->> 'account_type', '') not in ('student', 'staff') then
        raise exception 'account_type must be student or staff';
      end if;
      v_type := (v_item ->> 'account_type')::public.account_type;
      v_dept := nullif(v_item ->> 'department_id', '')::uuid;
      v_section := nullif(v_item ->> 'section_id', '')::uuid;
      if v_dept is null or not exists (select 1 from public.departments where id = v_dept) then
        raise exception 'invalid department_id';
      end if;
      v_roll := nullif(btrim(coalesce(v_item ->> 'roll_number', '')), '');
      v_staff := nullif(btrim(coalesce(v_item ->> 'staff_id', '')), '');
      v_active := coalesce((v_item ->> 'is_active')::boolean, true);
      if v_type = 'student' then
        if v_roll is null then
          raise exception 'roll_number is required for students';
        end if;
        if v_section is null or not exists (
          select 1 from public.sections where id = v_section and department_id = v_dept
        ) then
          raise exception 'a valid section_id for the department is required for students';
        end if;
        v_staff := null;
      else
        if v_staff is null then
          raise exception 'staff_id is required for staff';
        end if;
        v_roll := null;
        v_section := null;
      end if;

      select * into v_existing from public.roster_entries where lower(email) = v_email for update;
      if found then
        if v_existing.claimed_by is not null then
          raise exception 'already claimed by a registered user; edit via SQL if identity fields must change';
        end if;
        update public.roster_entries
           set full_name = v_name, account_type = v_type, roll_number = v_roll, staff_id = v_staff,
               department_id = v_dept, section_id = v_section, is_active = v_active
         where id = v_existing.id;
        v_updated := v_updated + 1;
      else
        insert into public.roster_entries (email, full_name, account_type, roll_number, staff_id, department_id, section_id, is_active, created_by)
        values (v_email, v_name, v_type, v_roll, v_staff, v_dept, v_section, v_active, auth.uid());
        v_inserted := v_inserted + 1;
      end if;
    exception when others then
      v_skipped := v_skipped + 1;
      v_errors := v_errors || jsonb_build_object('row', v_idx, 'email', coalesce(v_item ->> 'email', ''), 'error', sqlerrm);
    end;
  end loop;

  perform app.log_admin_audit('roster.imported', 'roster_entries', null, null, jsonb_build_object(
    'inserted', v_inserted, 'updated', v_updated, 'skipped', v_skipped
  ));
  return jsonb_build_object('inserted', v_inserted, 'updated', v_updated, 'skipped', v_skipped, 'errors', v_errors);
end;
$$;

create or replace function public.admin_retry_evidence_deletion(p_job_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_job public.evidence_deletion_jobs%rowtype;
begin
  if not app.is_super_admin() then
    raise exception 'Only super admins can retry deletion jobs' using errcode = '42501';
  end if;
  select * into v_job from public.evidence_deletion_jobs where id = p_job_id for update;
  if not found then
    raise exception 'Deletion job not found' using errcode = 'P0002';
  end if;
  if v_job.status = 'completed' then
    raise exception 'This deletion job is already completed' using errcode = '23514';
  end if;
  update public.evidence_deletion_jobs
     set status = 'pending', attempts = 0, run_after = now(), last_error = null, locked_at = null
   where id = p_job_id returning * into v_job;
  perform app.log_admin_audit('evidence.deletion_retry_requested', 'evidence_deletion_job', v_job.id::text, null,
    jsonb_build_object('evidence_id', v_job.evidence_id));
  return jsonb_build_object('job_id', v_job.id, 'status', v_job.status, 'run_after', v_job.run_after);
end;
$$;

create or replace function public.admin_retry_notification(p_notification_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.notification_outbox%rowtype;
begin
  if not app.is_super_admin() then
    raise exception 'Only super admins can retry notifications' using errcode = '42501';
  end if;
  select * into v_row from public.notification_outbox where id = p_notification_id for update;
  if not found then
    raise exception 'Notification not found' using errcode = 'P0002';
  end if;
  if v_row.status = 'sent' then
    raise exception 'This notification was already sent' using errcode = '23514';
  end if;
  update public.notification_outbox
     set status = 'pending', attempts = 0, next_attempt_at = now(), last_error = null
   where id = p_notification_id;
  perform app.log_admin_audit('notification.retry_requested', 'notification_outbox', p_notification_id::text);
end;
$$;

create or replace function public.admin_dashboard_stats()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  if not app.is_super_admin() then
    raise exception 'Only super admins can view college-wide statistics' using errcode = '42501';
  end if;
  select jsonb_build_object(
    'requests', jsonb_build_object(
      'total', (select count(*) from public.permission_requests where status <> 'draft'),
      'drafts', (select count(*) from public.permission_requests where status = 'draft'),
      'awaiting_coordinator', (select count(*) from public.permission_requests where status = 'awaiting_coordinator'),
      'awaiting_dy_hod', (select count(*) from public.permission_requests where status = 'awaiting_dy_hod'),
      'approved', (select count(*) from public.permission_requests where status = 'approved'),
      'rejected', (select count(*) from public.permission_requests where status = 'rejected'),
      'withdrawn', (select count(*) from public.permission_requests where status = 'withdrawn')
    ),
    'users', jsonb_build_object(
      'total', (select count(*) from public.profiles),
      'active', (select count(*) from public.profiles where is_active),
      'students', (select count(*) from public.profiles where account_type = 'student'),
      'staff', (select count(*) from public.profiles where account_type = 'staff'),
      'unclaimed_roster_entries', (select count(*) from public.roster_entries where claimed_by is null and is_active)
    ),
    'directory', jsonb_build_object(
      'departments', (select count(*) from public.departments where is_active),
      'permission_types', (select count(*) from public.permission_types where is_active),
      'active_offerings', (select count(*) from public.course_offerings where is_active)
    ),
    'evidence', jsonb_build_object(
      'stored', (select count(*) from public.request_evidence where upload_status = 'stored'),
      'pending_deletion', (select count(*) from public.evidence_deletion_jobs where status in ('pending', 'processing')),
      'failed_deletion', (select count(*) from public.evidence_deletion_jobs where status = 'failed')
    ),
    'notifications', jsonb_build_object(
      'pending', (select count(*) from public.notification_outbox where status = 'pending'),
      'failed', (select count(*) from public.notification_outbox where status = 'failed')
    )
  ) into v_result;
  return v_result;
end;
$$;

-- ----------------------------------------------------------------------------
-- First-time bootstrap (run manually by the database owner; never exposed)
-- ----------------------------------------------------------------------------
create or replace function public.bootstrap_college(
  p_college_name text,
  p_admin_email text,
  p_admin_name text,
  p_dept_name text,
  p_dept_code text,
  p_ay_name text,
  p_ay_start date,
  p_ay_end date
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_dept uuid;
  v_year uuid;
  v_email text := lower(btrim(p_admin_email));
  v_domain text;
begin
  if exists (select 1 from public.departments) or exists (select 1 from public.roster_entries) then
    raise exception 'Bootstrap can only run on an empty installation';
  end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'A valid administrator email is required';
  end if;
  v_domain := split_part(v_email, '@', 2);

  insert into public.departments (name, code) values (p_dept_name, upper(p_dept_code)) returning id into v_dept;
  insert into public.academic_years (name, start_date, end_date, is_current)
  values (p_ay_name, p_ay_start, p_ay_end, true) returning id into v_year;
  insert into public.roster_entries (email, full_name, account_type, staff_id, department_id)
  values (v_email, p_admin_name, 'staff', 'ADMIN-0001', v_dept);

  insert into public.app_settings (key, value, description, is_public) values
    ('college_name', to_jsonb(p_college_name), 'College name shown across the application', true),
    ('allowed_email_domains', jsonb_build_array(v_domain), 'Email domains permitted for registration', true)
  on conflict (key) do update set value = excluded.value, description = excluded.description, is_public = excluded.is_public;

  return jsonb_build_object('department_id', v_dept, 'academic_year_id', v_year, 'admin_email', v_email);
end;
$$;

create or replace function public.bootstrap_super_admin(p_email text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_profile public.profiles%rowtype;
  v_row public.role_assignments%rowtype;
begin
  if exists (
    select 1 from public.role_assignments ra join public.profiles p on p.id = ra.user_id
    where ra.role = 'super_admin' and ra.is_active and p.is_active
  ) then
    raise exception 'A super admin already exists; use the admin console to grant further roles';
  end if;
  select * into v_profile from public.profiles where lower(email) = lower(btrim(p_email));
  if not found then
    raise exception 'No registered profile found for that email. Register and verify the email first.';
  end if;
  if not app.is_email_domain_allowed(v_profile.email) then
    raise exception 'Email domain is not allowed';
  end if;
  if not exists (select 1 from auth.users where id = v_profile.id and email_confirmed_at is not null) then
    raise exception 'The account email must be verified first';
  end if;
  if v_profile.account_type <> 'staff' then
    raise exception 'The super admin must be a staff account';
  end if;
  insert into public.role_assignments (user_id, role) values (v_profile.id, 'super_admin') returning * into v_row;
  insert into public.admin_audit_logs (actor_id, actor_email, action, entity_type, entity_id, metadata)
  values (null, null, 'bootstrap.super_admin_granted', 'role_assignment', v_row.id::text,
          jsonb_build_object('email', v_profile.email));
  return jsonb_build_object('user_id', v_profile.id, 'role_assignment_id', v_row.id);
end;
$$;

-- ----------------------------------------------------------------------------
-- Attach the administrative audit trigger to every admin-managed table
-- ----------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array[
    'departments', 'academic_years', 'sections', 'permission_types', 'permission_type_fields',
    'approval_policies', 'app_settings', 'roster_entries', 'profiles', 'role_assignments',
    'holidays', 'courses', 'course_offerings', 'course_enrollments',
    'faculty_course_assignments', 'timetable_slots', 'class_sessions'
  ]
  loop
    execute format(
      'create trigger %I_audit after insert or update or delete on public.%I for each row execute function app.audit_admin_change()',
      t, t
    );
  end loop;
end;
$$;

-- ----------------------------------------------------------------------------
-- Public RPC wrappers (exposed through PostgREST)
-- ----------------------------------------------------------------------------
create or replace function public.check_registration_eligibility(p_email text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select app.check_registration_eligibility(p_email);
$$;

create or replace function public.save_permission_draft(p_payload jsonb, p_request_id uuid default null)
returns public.permission_requests
language sql
security definer
set search_path = ''
as $$
  select app.save_request(p_request_id, p_payload, false);
$$;

create or replace function public.update_permission_request(p_request_id uuid, p_payload jsonb)
returns public.permission_requests
language sql
security definer
set search_path = ''
as $$
  select app.save_request(p_request_id, p_payload, false);
$$;

create or replace function public.submit_permission_request(p_request_id uuid)
returns public.permission_requests
language sql
security definer
set search_path = ''
as $$
  select app.submit_request(p_request_id);
$$;

create or replace function public.withdraw_permission_request(p_request_id uuid)
returns public.permission_requests
language sql
security definer
set search_path = ''
as $$
  select app.withdraw_request(p_request_id);
$$;

create or replace function public.decide_permission_request(p_request_id uuid, p_decision text, p_remarks text default null)
returns public.permission_requests
language sql
security definer
set search_path = ''
as $$
  select app.decide_request(p_request_id, p_decision, p_remarks, false, null);
$$;

create or replace function public.admin_override_request(
  p_request_id uuid,
  p_decision text,
  p_override_reason text,
  p_remarks text default null
)
returns public.permission_requests
language sql
security definer
set search_path = ''
as $$
  select app.decide_request(p_request_id, p_decision, p_remarks, true, p_override_reason);
$$;

-- Storage upload authorisation check used by the storage.objects INSERT policy.
create or replace function app.storage_upload_allowed(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select app.is_active_user() and exists (
    select 1 from public.request_evidence e
    where e.storage_path = p_name
      and e.student_id = auth.uid()
      and e.upload_status = 'pending_upload'
      and (storage.foldername(p_name))[1] = auth.uid()::text
  );
$$;
