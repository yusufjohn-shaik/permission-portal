-- ============================================================================
-- Migration 0008: Portal-ID identity (student roll number / employee ID)
--
-- The portal no longer uses email as a user-facing identity:
--   * Students register and sign in with their roll number: 25B11<DEPT><NNN>
--   * Staff register and sign in with a 1-4 digit employee ID
--
-- Supabase Auth still stores a deterministic, non-deliverable identifier
-- (`<id>@portal.internal`) so the password provider works. The onboarding
-- trigger resolves the roster entry from the portal ID in the signup metadata
-- (or from the derived email) instead of matching an email address.
--
-- The legacy email-roster path is kept for backwards compatibility with
-- existing installations/tests.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Helpers
-- ----------------------------------------------------------------------------
create or replace function app.portal_auth_email(p_portal_id text)
returns text
language sql
immutable
set search_path = ''
as $$
  select regexp_replace(lower(btrim(coalesce(p_portal_id, ''))), '[^a-z0-9._-]', '-', 'g') || '@portal.internal';
$$;

create or replace function app.is_valid_roll_number(p_value text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select upper(btrim(coalesce(p_value, ''))) ~ '^25B11[A-Z]{2,4}[0-9]{3}$';
$$;

create or replace function app.is_valid_staff_id(p_value text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select btrim(coalesce(p_value, '')) ~ '^[0-9]{1,4}$';
$$;

-- Login looks up roster entries by roll number / employee ID, so each must be
-- unique across the roster.
create unique index if not exists roster_entries_roll_number_key
  on public.roster_entries (upper(roll_number))
  where roll_number is not null;

create unique index if not exists roster_entries_staff_id_key
  on public.roster_entries (upper(staff_id))
  where staff_id is not null;

-- Migrate the default bootstrap administrator from the legacy ADMIN-0001
-- staff ID / email to the numeric employee ID + internal portal identifier.
update public.roster_entries
   set staff_id = '0001',
       email = app.portal_auth_email('0001')
 where account_type = 'staff'
   and upper(coalesce(staff_id, '')) = 'ADMIN-0001'
   and claimed_by is null
   and not exists (
     select 1
       from public.roster_entries r2
      where lower(r2.email) = app.portal_auth_email('0001')
         or upper(coalesce(r2.staff_id, '')) = '0001'
   );

-- ----------------------------------------------------------------------------
-- Public pre-flight eligibility check by roll number / employee ID
-- ----------------------------------------------------------------------------
create or replace function app.check_portal_id_eligibility(p_identifier text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_id text := upper(btrim(coalesce(p_identifier, '')));
  v_roster public.roster_entries%rowtype;
begin
  if v_id = '' then
    return jsonb_build_object('eligible', false, 'reason', 'Enter your roll number or employee ID.');
  end if;
  if not app.is_valid_roll_number(v_id) and not app.is_valid_staff_id(v_id) then
    return jsonb_build_object(
      'eligible', false,
      'reason', 'Enter a valid roll number (for example 25B11CS000) or a 1-4 digit employee ID.'
    );
  end if;

  select * into v_roster
    from public.roster_entries r
   where upper(coalesce(r.roll_number, '')) = v_id
      or upper(coalesce(r.staff_id, '')) = v_id
   order by case when upper(coalesce(r.roll_number, '')) = v_id then 0 else 1 end
   limit 1;

  if not found then
    return jsonb_build_object(
      'eligible', false,
      'reason', 'This roll number or employee ID is not on the college roster. Contact the administrator if you believe this is a mistake.'
    );
  end if;
  if v_roster.account_type = 'student' and not app.is_valid_roll_number(coalesce(v_roster.roll_number, '')) then
    return jsonb_build_object(
      'eligible', false,
      'reason', 'This roster entry needs a valid roll number (25B11...) before it can register. Contact the administrator.'
    );
  end if;
  if v_roster.account_type = 'staff' and not app.is_valid_staff_id(coalesce(v_roster.staff_id, '')) then
    return jsonb_build_object(
      'eligible', false,
      'reason', 'This roster entry needs a valid 1-4 digit employee ID before it can register. Contact the administrator.'
    );
  end if;
  if not v_roster.is_active then
    return jsonb_build_object('eligible', false, 'reason', 'This roster entry is inactive. Contact the administrator.');
  end if;
  if v_roster.claimed_by is not null then
    return jsonb_build_object('eligible', false, 'reason', 'An account has already been created for this ID. Try signing in instead.');
  end if;

  return jsonb_build_object(
    'eligible', true,
    'account_type', v_roster.account_type,
    'full_name', v_roster.full_name,
    'reason', null
  );
end;
$$;

create or replace function public.check_portal_id_eligibility(p_identifier text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select app.check_portal_id_eligibility(p_identifier);
$$;

-- ----------------------------------------------------------------------------
-- Onboarding trigger: resolve roster by portal ID for portal.internal accounts
-- ----------------------------------------------------------------------------
create or replace function app.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := lower(btrim(new.email));
  v_portal_id text;
  v_is_portal boolean;
  v_roster public.roster_entries%rowtype;
  v_role public.app_role;
begin
  if v_email is null or v_email = '' then
    raise exception 'Email is required for registration' using errcode = '23514';
  end if;

  v_is_portal := v_email like '%@portal.internal';

  if v_is_portal then
    v_portal_id := upper(btrim(coalesce(new.raw_user_meta_data ->> 'portal_id', '')));
    if v_portal_id = '' then
      v_portal_id := upper(split_part(v_email, '@', 1));
    end if;
    if app.portal_auth_email(v_portal_id) <> v_email then
      raise exception 'Portal ID does not match the sign-in identifier' using errcode = '42501';
    end if;
    if not app.is_valid_roll_number(v_portal_id) and not app.is_valid_staff_id(v_portal_id) then
      raise exception 'Enter a valid roll number (25B11...) or 1-4 digit employee ID' using errcode = '23514';
    end if;

    select * into v_roster
      from public.roster_entries
     where upper(coalesce(roll_number, '')) = v_portal_id
        or upper(coalesce(staff_id, '')) = v_portal_id
     for update;
    if not found then
      raise exception 'This roll number or employee ID is not on the college roster' using errcode = '42501';
    end if;
    if not v_roster.is_active then
      raise exception 'Registration is restricted to active college roster entries' using errcode = '42501';
    end if;
    if v_roster.claimed_by is not null then
      raise exception 'This roster entry has already been claimed' using errcode = '23505';
    end if;
    if (v_roster.account_type = 'student' and upper(coalesce(v_roster.roll_number, '')) <> v_portal_id)
       or (v_roster.account_type = 'staff' and upper(coalesce(v_roster.staff_id, '')) <> v_portal_id) then
      raise exception 'Roster entry does not match this roll number or employee ID' using errcode = '42501';
    end if;
  else
    -- Legacy email-roster path (kept for existing installations and tests).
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
  end if;

  insert into public.profiles (id, email, full_name, account_type, roll_number, staff_id, department_id, section_id)
  values (new.id, v_email, v_roster.full_name, v_roster.account_type, v_roster.roll_number, v_roster.staff_id, v_roster.department_id, v_roster.section_id);

  v_role := case when v_roster.account_type = 'student' then 'student'::public.app_role else 'faculty'::public.app_role end;
  insert into public.role_assignments (user_id, role, department_id)
  values (new.id, v_role, v_roster.department_id);

  update public.roster_entries
     set claimed_by = new.id,
         claimed_at = now(),
         email = case when v_is_portal then v_email else email end
   where id = v_roster.id;

  insert into public.admin_audit_logs (actor_id, actor_email, action, entity_type, entity_id, metadata)
  values (new.id, v_email, 'user.onboarded', 'profile', new.id::text,
          jsonb_build_object('account_type', v_roster.account_type, 'role', v_role, 'portal_id', coalesce(v_roster.roll_number, v_roster.staff_id)));

  return new;
end;
$$;

-- ----------------------------------------------------------------------------
-- Admin roster import: derive identity from roll number / employee ID
-- ----------------------------------------------------------------------------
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
  v_portal_id text;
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
    v_portal_id := '';
    v_email := '';
    begin
      if jsonb_typeof(v_item) <> 'object' then
        raise exception 'entry must be an object';
      end if;
      v_name := btrim(coalesce(v_item ->> 'full_name', ''));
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
      v_roll := nullif(upper(btrim(coalesce(v_item ->> 'roll_number', ''))), '');
      v_staff := nullif(upper(btrim(coalesce(v_item ->> 'staff_id', v_item ->> 'employee_id', ''))), '');
      v_active := coalesce((v_item ->> 'is_active')::boolean, true);

      if v_type = 'student' then
        if v_roll is null then
          raise exception 'roll_number is required for students';
        end if;
        if not app.is_valid_roll_number(v_roll) then
          raise exception 'roll_number must match 25B11<DEPT><NNN> (for example 25B11CS000)';
        end if;
        if v_section is null or not exists (
          select 1 from public.sections where id = v_section and department_id = v_dept
        ) then
          raise exception 'a valid section_id for the department is required for students';
        end if;
        v_portal_id := v_roll;
        v_staff := null;
      else
        if v_staff is null then
          raise exception 'staff_id is required for staff';
        end if;
        if not app.is_valid_staff_id(v_staff) then
          raise exception 'staff_id must be a 1-4 digit employee ID';
        end if;
        v_portal_id := v_staff;
        v_roll := null;
        v_section := null;
      end if;

      v_email := app.portal_auth_email(v_portal_id);

      select * into v_existing
        from public.roster_entries r
       where upper(coalesce(r.roll_number, '')) = v_portal_id
          or upper(coalesce(r.staff_id, '')) = v_portal_id
          or lower(r.email) = v_email
       for update;
      if found then
        if v_existing.claimed_by is not null then
          raise exception 'already claimed by a registered user; edit via SQL if identity fields must change';
        end if;
        update public.roster_entries
           set email = v_email,
               full_name = v_name,
               account_type = v_type,
               roll_number = v_roll,
               staff_id = v_staff,
               department_id = v_dept,
               section_id = v_section,
               is_active = v_active
         where id = v_existing.id;
        v_updated := v_updated + 1;
      else
        insert into public.roster_entries (email, full_name, account_type, roll_number, staff_id, department_id, section_id, is_active, created_by)
        values (v_email, v_name, v_type, v_roll, v_staff, v_dept, v_section, v_active, auth.uid());
        v_inserted := v_inserted + 1;
      end if;
    exception when others then
      v_skipped := v_skipped + 1;
      v_errors := v_errors || jsonb_build_object(
        'row', v_idx,
        'portal_id', v_portal_id,
        'email', v_email,
        'error', sqlerrm
      );
    end;
  end loop;

  perform app.log_admin_audit('roster.imported', 'roster_entries', null, null, jsonb_build_object(
    'inserted', v_inserted, 'updated', v_updated, 'skipped', v_skipped
  ));
  return jsonb_build_object('inserted', v_inserted, 'updated', v_updated, 'skipped', v_skipped, 'errors', v_errors);
end;
$$;

-- ----------------------------------------------------------------------------
-- Bootstrap functions (owner-only; no API grants)
-- ----------------------------------------------------------------------------
drop function if exists public.bootstrap_college(text, text, text, text, text, text, date, date);
create function public.bootstrap_college(
  p_college_name text,
  p_admin_name text,
  p_admin_staff_id text,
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
  v_staff_id text := upper(btrim(coalesce(p_admin_staff_id, '0001')));
  v_email text;
begin
  if exists (select 1 from public.departments) or exists (select 1 from public.roster_entries) then
    raise exception 'Bootstrap can only run on an empty installation';
  end if;
  if not app.is_valid_staff_id(v_staff_id) then
    raise exception 'A 1-4 digit administrator employee ID is required';
  end if;
  v_email := app.portal_auth_email(v_staff_id);

  insert into public.departments (name, code) values (p_dept_name, upper(p_dept_code)) returning id into v_dept;
  insert into public.academic_years (name, start_date, end_date, is_current)
  values (p_ay_name, p_ay_start, p_ay_end, true) returning id into v_year;
  insert into public.roster_entries (email, full_name, account_type, staff_id, department_id)
  values (v_email, p_admin_name, 'staff', v_staff_id, v_dept);

  insert into public.app_settings (key, value, description, is_public) values
    ('college_name', to_jsonb(p_college_name), 'College name shown across the application', true),
    ('allowed_email_domains', jsonb_build_array('portal.internal'), 'Legacy email-domain allow-list (portal ID registration is always enabled)', true)
  on conflict (key) do update set value = excluded.value, description = excluded.description, is_public = excluded.is_public;

  return jsonb_build_object(
    'department_id', v_dept,
    'academic_year_id', v_year,
    'admin_staff_id', v_staff_id,
    'admin_email', v_email
  );
end;
$$;

drop function if exists public.bootstrap_super_admin(text);
create function public.bootstrap_super_admin(p_identifier text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_profile public.profiles%rowtype;
  v_row public.role_assignments%rowtype;
  v_ident text := btrim(coalesce(p_identifier, ''));
begin
  if exists (
    select 1 from public.role_assignments ra join public.profiles p on p.id = ra.user_id
    where ra.role = 'super_admin' and ra.is_active and p.is_active
  ) then
    raise exception 'A super admin already exists; use the admin console to grant further roles';
  end if;
  if v_ident = '' then
    raise exception 'An employee ID (or legacy email) is required';
  end if;
  if position('@' in v_ident) > 0 then
    select * into v_profile from public.profiles where lower(email) = lower(v_ident);
  else
    select * into v_profile
      from public.profiles
     where upper(coalesce(staff_id, '')) = upper(v_ident)
        or upper(coalesce(roll_number, '')) = upper(v_ident)
     limit 1;
  end if;
  if not found then
    raise exception 'No registered profile found for that employee ID. Register the account first.';
  end if;
  if v_profile.email not like '%@portal.internal' and not app.is_email_domain_allowed(v_profile.email) then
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
          jsonb_build_object('email', v_profile.email, 'staff_id', v_profile.staff_id));
  return jsonb_build_object('user_id', v_profile.id, 'role_assignment_id', v_row.id);
end;
$$;

-- ----------------------------------------------------------------------------
-- Privileges for the new functions
-- ----------------------------------------------------------------------------
revoke all on function app.portal_auth_email(text) from public, anon, authenticated, service_role;
revoke all on function app.is_valid_roll_number(text) from public, anon, authenticated, service_role;
revoke all on function app.is_valid_staff_id(text) from public, anon, authenticated, service_role;
revoke all on function app.check_portal_id_eligibility(text) from public, anon, authenticated, service_role;
revoke all on function public.check_portal_id_eligibility(text) from public, anon, authenticated, service_role;
revoke all on function public.bootstrap_college(text, text, text, text, text, text, date, date) from public, anon, authenticated, service_role;
revoke all on function public.bootstrap_super_admin(text) from public, anon, authenticated, service_role;

grant execute on function public.check_portal_id_eligibility(text) to anon, authenticated, service_role;
