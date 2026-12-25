-- ============================================================================
-- College Permission & Attendance Management System
-- Migration 0007: Service-role RPCs used by the Edge Function workers
--
-- Edge Functions run with the service role key. They never mutate workflow
-- tables directly for state transitions; instead they call these narrow
-- SECURITY DEFINER functions which enforce the state machine and keep the
-- append-only audit trail consistent.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Mark a pending upload as stored after the Edge Function verified the object
-- (magic bytes, size, sha256) and ran the optional advisory AI review.
-- ----------------------------------------------------------------------------
create or replace function public.worker_mark_evidence_stored(
  p_evidence_id uuid,
  p_detected_mime text,
  p_sha256 text,
  p_ai_status public.ai_review_status default 'not_started'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ev public.request_evidence%rowtype;
  v_status public.ai_review_status;
begin
  select * into v_ev from public.request_evidence where id = p_evidence_id for update;
  if not found then
    raise exception 'Evidence not found' using errcode = 'P0002';
  end if;
  if v_ev.upload_status = 'stored' then
    return jsonb_build_object(
      'evidence_id', v_ev.id, 'request_id', v_ev.request_id,
      'upload_status', v_ev.upload_status, 'already_stored', true
    );
  end if;
  if v_ev.upload_status <> 'pending_upload' then
    raise exception 'Evidence cannot be stored from status %', v_ev.upload_status using errcode = '23514';
  end if;
  if p_detected_mime is null or length(btrim(p_detected_mime)) = 0 then
    raise exception 'Detected MIME type is required' using errcode = '23514';
  end if;
  if p_sha256 is not null and p_sha256 !~ '^[0-9a-f]{64}$' then
    raise exception 'sha256 must be a lowercase hex digest' using errcode = '23514';
  end if;

  v_status := coalesce(p_ai_status, 'not_started');
  update public.request_evidence
     set upload_status = 'stored',
         detected_mime_type = lower(p_detected_mime),
         sha256 = p_sha256,
         ai_status = v_status
   where id = v_ev.id;

  perform app.log_request_event(v_ev.request_id, 'evidence_stored', null, 'system', jsonb_build_object(
    'evidence_id', v_ev.id,
    'declared_mime_type', v_ev.declared_mime_type,
    'detected_mime_type', lower(p_detected_mime),
    'size_bytes', v_ev.size_bytes,
    'ai_status', v_status
  ));

  return jsonb_build_object(
    'evidence_id', v_ev.id, 'request_id', v_ev.request_id,
    'upload_status', 'stored', 'already_stored', false
  );
end;
$$;

-- ----------------------------------------------------------------------------
-- Mark a pending upload as invalid (failed content validation, wrong file,
-- object missing from storage). The row is scrubbed of its filename and the
-- storage path is queued for cleanup via the normal deletion worker.
-- ----------------------------------------------------------------------------
create or replace function public.worker_mark_evidence_invalid(
  p_evidence_id uuid,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ev public.request_evidence%rowtype;
begin
  select * into v_ev from public.request_evidence where id = p_evidence_id for update;
  if not found then
    raise exception 'Evidence not found' using errcode = 'P0002';
  end if;
  if v_ev.upload_status = 'invalid' then
    return jsonb_build_object('evidence_id', v_ev.id, 'upload_status', 'invalid', 'already_invalid', true);
  end if;
  if v_ev.upload_status <> 'pending_upload' then
    raise exception 'Only pending uploads can be marked invalid (current status: %)', v_ev.upload_status using errcode = '23514';
  end if;

  update public.request_evidence
     set upload_status = 'invalid',
         original_filename = null
   where id = v_ev.id;

  if not exists (
    select 1 from public.evidence_deletion_jobs
    where evidence_id = v_ev.id and status in ('pending', 'processing')
  ) then
    insert into public.evidence_deletion_jobs (evidence_id, request_id, storage_path, reason, run_after)
    values (v_ev.id, v_ev.request_id, v_ev.storage_path, 'abandoned_upload', now());
  end if;

  perform app.log_request_event(v_ev.request_id, 'evidence_upload_rejected', null, 'system', jsonb_build_object(
    'evidence_id', v_ev.id,
    'reason', left(coalesce(nullif(btrim(p_reason), ''), 'Upload failed validation'), 300)
  ));

  return jsonb_build_object('evidence_id', v_ev.id, 'upload_status', 'invalid', 'already_invalid', false);
end;
$$;

-- ----------------------------------------------------------------------------
-- Notification outbox worker (service_role only)
--   claim_notification_batch -> sending (with a 5 minute lease)
--   complete_notification    -> sent
--   fail_notification        -> pending with exponential backoff, or failed
-- ----------------------------------------------------------------------------
create or replace function public.claim_notification_batch(p_limit integer default 20)
returns setof public.notification_outbox
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limit integer := greatest(1, least(coalesce(p_limit, 20), 100));
begin
  return query
  with due as (
    select n.id
      from public.notification_outbox n
     where (n.status = 'pending' and n.next_attempt_at <= now())
        or (n.status = 'sending' and n.next_attempt_at <= now())
     order by n.created_at
     limit v_limit
     for update skip locked
  )
  update public.notification_outbox n
     set status = 'sending',
         attempts = n.attempts + 1,
         next_attempt_at = now() + interval '5 minutes',
         last_error = null
    from due
   where n.id = due.id
  returning n.*;
end;
$$;

create or replace function public.complete_notification(
  p_notification_id uuid,
  p_provider_message_id text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.notification_outbox
     set status = 'sent',
         sent_at = now(),
         provider_message_id = p_provider_message_id,
         last_error = null
   where id = p_notification_id and status in ('sending', 'pending');
  if not found then
    raise exception 'Notification not found or not in a sendable state' using errcode = 'P0002';
  end if;
end;
$$;

create or replace function public.fail_notification(
  p_notification_id uuid,
  p_error text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.notification_outbox%rowtype;
  v_error text := left(coalesce(nullif(btrim(p_error), ''), 'Unknown delivery error'), 500);
  v_delay integer;
  v_status public.notification_status;
begin
  select * into v_row from public.notification_outbox where id = p_notification_id for update;
  if not found then
    raise exception 'Notification not found' using errcode = 'P0002';
  end if;
  if v_row.status = 'sent' then
    raise exception 'Notification has already been sent' using errcode = '23514';
  end if;

  if v_row.attempts >= v_row.max_attempts then
    v_status := 'failed';
    v_delay := null;
  else
    v_status := 'pending';
    v_delay := least(3600, 30 * (2 ^ greatest(v_row.attempts - 1, 0)))::integer;
  end if;

  update public.notification_outbox
     set status = v_status,
         last_error = v_error,
         next_attempt_at = case when v_delay is null then next_attempt_at else now() + make_interval(secs => v_delay) end
   where id = v_row.id;

  return jsonb_build_object(
    'id', v_row.id,
    'status', v_status,
    'attempts', v_row.attempts,
    'max_attempts', v_row.max_attempts,
    'will_retry', v_delay is not null,
    'retry_in_seconds', v_delay
  );
end;
$$;

-- ----------------------------------------------------------------------------
-- Privileges: worker functions are service_role only
-- ----------------------------------------------------------------------------
revoke all on function public.worker_mark_evidence_stored(uuid, text, text, public.ai_review_status) from public, anon, authenticated;
revoke all on function public.worker_mark_evidence_invalid(uuid, text) from public, anon, authenticated;
revoke all on function public.claim_notification_batch(integer) from public, anon, authenticated;
revoke all on function public.complete_notification(uuid, text) from public, anon, authenticated;
revoke all on function public.fail_notification(uuid, text) from public, anon, authenticated;

grant execute on function public.worker_mark_evidence_stored(uuid, text, text, public.ai_review_status) to service_role;
grant execute on function public.worker_mark_evidence_invalid(uuid, text) to service_role;
grant execute on function public.claim_notification_batch(integer) to service_role;
grant execute on function public.complete_notification(uuid, text) to service_role;
grant execute on function public.fail_notification(uuid, text) to service_role;
