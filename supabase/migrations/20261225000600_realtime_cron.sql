-- ============================================================================
-- College Permission & Attendance Management System
-- Migration 0006: Realtime publication, Edge Function invoker & pg_cron jobs
--
-- Everything in this migration is guarded so it can run on a plain PostgreSQL
-- instance (CI / local tests) where the Supabase platform extensions are not
-- installed. On a Supabase project it configures:
--   * Realtime for the workflow tables (RLS applies to postgres_changes)
--   * public.invoke_edge_function() reading project_url + cron secret from Vault
--   * cron jobs that drain the evidence-deletion queue (every 5 min) and the
--     notification outbox (every minute)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Realtime
-- ----------------------------------------------------------------------------
do $$
declare
  t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array[
      'permission_requests', 'approval_steps', 'request_evidence', 'evidence_reviews',
      'notification_outbox', 'request_events', 'permission_attendance_records'
    ]
    loop
      execute format('alter table public.%I replica identity full', t);
      if not exists (
        select 1 from pg_publication_tables
        where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
      ) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  else
    raise notice 'Publication supabase_realtime not found; skipping realtime configuration';
  end if;
end;
$$;

-- ----------------------------------------------------------------------------
-- Edge Function invoker (called by pg_cron)
-- Required Vault secrets (see docs/DEPLOYMENT.md):
--   project_url                  e.g. https://<project-ref>.supabase.co
--   permission_portal_cron_secret  the CRON_SECRET configured on the functions
-- ----------------------------------------------------------------------------
create or replace function public.invoke_edge_function(p_function text, p_payload jsonb default '{}'::jsonb)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_secret text;
  v_request_id bigint;
begin
  if p_function not in ('process-evidence-deletions', 'send-notification') then
    raise exception 'Edge function % is not invocable from the database', p_function using errcode = '42501';
  end if;
  if to_regclass('vault.decrypted_secrets') is null then
    raise notice 'Supabase Vault is not available; cannot invoke %', p_function;
    return null;
  end if;
  if not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'net' and p.proname = 'http_post'
  ) then
    raise notice 'pg_net is not available; cannot invoke %', p_function;
    return null;
  end if;

  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'project_url' limit 1;
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'permission_portal_cron_secret' limit 1;
  if v_url is null or v_secret is null then
    raise notice 'Vault secrets project_url / permission_portal_cron_secret are not configured; skipping %', p_function;
    return null;
  end if;

  select net.http_post(
    url := rtrim(v_url, '/') || '/functions/v1/' || p_function,
    body := coalesce(p_payload, '{}'::jsonb),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', v_secret),
    timeout_milliseconds := 30000
  ) into v_request_id;
  return v_request_id;
end;
$$;

revoke all on function public.invoke_edge_function(text, jsonb) from public, anon, authenticated;
grant execute on function public.invoke_edge_function(text, jsonb) to service_role;

-- ----------------------------------------------------------------------------
-- pg_cron schedules (only when pg_cron / pg_net are available)
-- ----------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    begin
      execute 'create extension if not exists pg_cron with schema pg_catalog';
    exception when others then
      raise notice 'Could not enable pg_cron: %', sqlerrm;
    end;
  end if;
  if exists (select 1 from pg_available_extensions where name = 'pg_net') then
    begin
      execute 'create extension if not exists pg_net with schema extensions';
    exception when others then
      raise notice 'Could not enable pg_net: %', sqlerrm;
    end;
  end if;

  if exists (select 1 from pg_extension where extname = 'pg_cron')
     and exists (select 1 from pg_namespace where nspname = 'cron')
     and exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'cron' and p.proname = 'schedule') then
    perform cron.schedule(
      'permission-portal-process-evidence-deletions',
      '*/5 * * * *',
      $job$select public.invoke_edge_function('process-evidence-deletions', '{}'::jsonb)$job$
    );
    perform cron.schedule(
      'permission-portal-send-notifications',
      '* * * * *',
      $job$select public.invoke_edge_function('send-notification', '{}'::jsonb)$job$
    );
    raise notice 'pg_cron jobs scheduled for evidence deletion and notifications';
  else
    raise notice 'pg_cron not installed; skipping cron schedules';
  end if;
end;
$$;
