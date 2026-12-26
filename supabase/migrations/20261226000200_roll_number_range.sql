-- ============================================================================
-- Migration 0009: Additional student roll-number range
--
-- In addition to the standard 25B11<DEPT><NNN> format, the college also uses
-- the literal range 25B11CSA0 .. 25B11CSA99 (100 roll numbers). Update the
-- authoritative SQL validation helper so eligibility checks, onboarding and
-- roster import accept those IDs.
-- ============================================================================

create or replace function app.is_valid_roll_number(p_value text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select upper(btrim(coalesce(p_value, ''))) ~ '^(25B11[A-Z]{2,4}[0-9]{3}|25B11CSA([0-9]|[1-9][0-9]))$';
$$;

revoke all on function app.is_valid_roll_number(text) from public, anon, authenticated, service_role;
