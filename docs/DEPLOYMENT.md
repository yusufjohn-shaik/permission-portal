# Deployment Guide

This guide takes a fresh Supabase project + Vercel (or any static host) from zero to a working College Permission & Attendance Management System.

> Nothing in this guide requires editing SQL by hand beyond the two bootstrap calls — all schema, RLS, seed data, storage bucket and cron setup live in ordered migrations under `supabase/migrations/`.

---

## 1. Prerequisites

* Node.js 20+ and npm (for building the frontend).
* Supabase CLI (`npm i -g supabase` or `npx supabase`), Docker optional for local `supabase start`; alternatively apply migrations with `psql` or the dashboard SQL editor.
* A Supabase project (any plan with Edge Functions; pg_cron/pg_net are available on Supabase).
* Optional: an OpenAI or Google Gemini API key for advisory evidence pre-checks.
* Optional: a Resend API key and verified sender domain for email delivery.
* A Vercel account (or any static host with SPA rewrites; `vercel.json` is included).

---

## 2. Supabase project setup

1. Create the project in the Supabase dashboard and note:
   * Project URL (`https://<ref>.supabase.co`) → `VITE_SUPABASE_URL`
   * `anon` public key → `VITE_SUPABASE_ANON_KEY`
   * `service_role` key → Edge Function secret `SUPABASE_SERVICE_ROLE_KEY` (stored by the platform; never put it in the frontend)
2. In **Database → Extensions** enable `pg_cron` and `pg_net` (and `supabase_vault` / Vault is enabled by default on hosted projects).
3. Link the CLI:

```bash
cd "permission portal"
npx supabase login
npx supabase link --project-ref <project-ref>
```

### Apply migrations

```bash
npx supabase db push
```

This applies, in order (do **not** apply `supabase/tests/shim.sql` — it is only for local/CI PostgreSQL tests):

| Migration | Contents |
| --- | --- |
| `20261225000100_foundation.sql` | Extensions, enums, all tables, constraints, indexes, updated_at/immutability triggers |
| `20261225000200_functions.sql` | Identity/scope helpers, workflow RPCs, evidence RPCs, attendance/session RPCs, admin RPCs, bootstrap functions, audit triggers |
| `20261225000300_rls_storage.sql` | RLS on every table, table grants, policies, private `permission-evidence` bucket + upload policy, function privileges |
| `20261225000400_views.sql` | `faculty_permission_visibility` view (security_invoker) |
| `20261225000500_seed.sql` | 11 settings, 9 permission categories, dynamic fields, default approval policies (all `notify_only`) |
| `20261225000600_realtime_cron.sql` | Realtime publication, `invoke_edge_function` (Vault + pg_net), pg_cron schedules (5-min deletions, 1-min notifications) |
| `20261225000700_worker_rpcs.sql` | Service-role worker RPCs (mark evidence stored/invalid, claim/complete/fail notifications) |
| `20261226000100_portal_id_identity.sql` | Portal-ID identity: roll number / employee ID helpers, eligibility RPC, portal-ID onboarding trigger, derived `@portal.internal` identifiers, migrated default admin ID `0001` |
| `20261226000200_roll_number_range.sql` | Extends roll-number validation to also accept the literal range `25B11CSA0`–`25B11CSA99` |

Verify in the SQL editor:

```sql
select count(*) from public.permission_types;          -- 9
select count(*) from public.app_settings;              -- 11
select id, public from storage.buckets where id = 'permission-evidence';  -- public = false
select jobname, schedule from cron.job where jobname like 'permission-portal-%';
```

If `cron.job` is empty, pg_cron was not enabled when migration 0006 ran — see §6.

---

## 3. Bootstrap the college and first super admin

Bootstrap functions intentionally have **no API grants**; run them once as the database owner from the Supabase SQL editor (or `psql`).

### 3.1 Create the initial college, department, academic year and admin roster entry

```sql
select public.bootstrap_college(
  p_college_name   => 'Your College Name',
  p_admin_name     => 'Principal Administrator',
  p_admin_staff_id => '0001',
  p_dept_name      => 'Computer Science and Engineering',
  p_dept_code      => 'CSE',
  p_ay_name        => '2026-2027',
  p_ay_start       => '2026-07-01',
  p_ay_end         => '2027-06-30'
);
```

This creates one department, the current academic year and an active staff roster entry with the 1-4 digit employee ID `0001` (stored internally as `0001@portal.internal`). It only runs on an empty installation.

### 3.2 Register the admin account

1. Open the deployed (or local) frontend → **Register** and verify employee ID `0001`, then create the account (default password `aditya@1234`). Onboarding is restricted to active roster entries; staff accounts get the `faculty` base role automatically. The `register-account` Edge Function creates the account already confirmed, so no email/SMTP is needed.
2. If you prefer the SQL/Admin API route, create the confirmed Auth user with email `0001@portal.internal` and metadata `{"portal_id":"0001"}`.

### 3.3 Grant the first super admin

```sql
select public.bootstrap_super_admin('0001');
```

It refuses to run if an active super admin already exists, requires a verified staff profile (portal-ID accounts are confirmed on creation) and accepts either an employee ID, roll number or legacy email. Further roles are granted from **Administration → Users & roles** inside the app.

### 3.4 Finish configuration in the admin UI

1. **Academics** — add sections (and holidays).
2. **Roster** — add students/staff individually or import CSV (`full_name,account_type,roll_number,employee_id,department_code,year_of_study,section_name,is_active`). Student roll numbers must match `25B11<DEPT><NNN>` (e.g. `25B11CS000`); employee IDs must be 1-4 digits (e.g. `101`). No email column is needed — the internal Auth identifier is derived automatically.
3. **Categories** — review/edit the 9 categories, their dynamic fields, approval thresholds and attendance treatment (`notify_only` by default).
4. **Users & roles** — promote staff to `coordinator` (optionally scoped to a department and/or permission category) and `dy_hod` (department-scoped).
5. **Courses & timetable** — create courses/offerings, enrol students, assign faculty, add weekly slots, generate sessions.
6. **Settings** — college name/timezone, upload limits, retention days, legacy email domains, AI analysis toggle.

---

## 4. Edge Functions

### 4.1 Function matrix

| Function | `verify_jwt` | Caller | Purpose |
| --- | --- | --- | --- |
| `register-account` | `false` | Public (anon) | Validates a roll number / employee ID against the roster and creates a confirmed Auth user with the deterministic `@portal.internal` email and default password |
| `create-upload-url` | `true` | Signed-in student | Returns a short-lived signed upload token for the student's own pending evidence row |
| `analyze-evidence` | `true` | Signed-in student (owner) | Downloads the object, validates bytes, hashes, marks stored/invalid, runs optional advisory AI review |
| `get-evidence-url` | `true` | Any authorised reader | Calls `get_evidence_access` RPC, returns a ~120 s signed download URL |
| `process-evidence-deletions` | `false` | Cron (`x-cron-secret`) or service-role bearer | Claims due deletion jobs, removes private objects, completes/fails with retry backoff |
| `send-notification` | `false` | Cron (`x-cron-secret`) or service-role bearer | Claims outbox rows, renders and sends emails, records success/failure |

`supabase/config.toml` pins `verify_jwt` per function. Deploy all functions (the CLI respects config.toml):

```bash
npx supabase functions deploy register-account create-upload-url analyze-evidence get-evidence-url process-evidence-deletions send-notification
```

If your CLI version ignores per-function config, pass it explicitly:
`--no-verify-jwt` for `register-account`, `process-evidence-deletions` and `send-notification` (the workers authenticate the caller themselves via `x-cron-secret` or the service-role bearer token; `register-account` is public self-registration).

Each function imports only from `supabase/functions/_shared/` and `npm:@supabase/supabase-js@2` (resolved by the Deno runtime; no import map or bundler step required).

### 4.2 Secrets

Set Edge Function secrets (never commit them, never expose in `VITE_*`):

```bash
npx supabase secrets set \
  CRON_SECRET="$(openssl rand -hex 32)" \
  APP_URL="https://your-deployed-app.vercel.app" \
  EMAIL_PROVIDER="resend" \
  RESEND_API_KEY="re_xxx" \
  EMAIL_FROM="Permission Portal <no-reply@yourcollege.edu>" \
  AI_PROVIDER="openai" \
  OPENAI_API_KEY="sk-xxx" \
  OPENAI_MODEL="gpt-4o-mini"
```

`SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` are injected automatically by Supabase and do not need to be set.

| Variable | Required | Notes |
| --- | --- | --- |
| `CRON_SECRET` | For cron workers | Long random string; must match the Vault secret `permission_portal_cron_secret` (§6) |
| `APP_URL` | Recommended | Public site URL used for links in emails (falls back to `SITE_URL`, then links are omitted) |
| `EMAIL_PROVIDER` | Optional | `resend` or `none`/unset. When unset/unconfigured, `send-notification` exits without claiming rows (in-app notifications still work) |
| `RESEND_API_KEY`, `EMAIL_FROM` | With Resend | `EMAIL_FROM` must use a verified domain in Resend |
| `AI_PROVIDER` | Optional | `openai`, `gemini`, or `none`/unset. Unknown/empty or missing key disables AI (uploads still work with `ai_status = not_started`) |
| `OPENAI_API_KEY`, `OPENAI_MODEL` (default `gpt-4o-mini`), `OPENAI_BASE_URL` (optional) | With OpenAI | PDFs use the Responses API (`input_file`); images use Chat Completions vision |
| `GEMINI_API_KEY`, `GEMINI_MODEL` (default `gemini-2.0-flash`), `GEMINI_BASE_URL` (optional) | With Gemini | `generateContent` with inline data |
| `RESEND_BASE_URL` | Optional | Override for testing/proxying |

The admin setting `ai_analysis_enabled` is checked in addition to the environment variables; both must allow analysis. Provider keys are read only inside `analyze-evidence` and are never returned to the browser or logged.

### 4.3 Storage bucket

Migration 0003 creates the private bucket `permission-evidence` (5 MiB limit, JPEG/PNG/WebP/PDF) and the only client-facing storage policy: an authenticated student may insert into a path matching their own `{studentId}/{requestId}/{uuid}.{ext}` for a pending authorised upload (enforced by `app.storage_upload_allowed`). There are deliberately **no** client SELECT/UPDATE/DELETE policies; clients only receive short-lived signed URLs from `get-evidence-url` and upload through signed upload tokens from `create-upload-url`.

If you change `max_upload_size_bytes` in Settings above 5 MiB, also raise `file_size_limit` on the bucket (Storage → Settings or `update storage.buckets set file_size_limit = ...`) and redeploy the functions; otherwise Storage rejects larger uploads.

---

## 5. Auth configuration

The portal does not use email as a user-facing identity. Students sign in with their roll number (`25B11<DEPT><NNN>`, e.g. `25B11CS000`); staff sign in with a 1-4 digit employee ID (e.g. `101`). The frontend derives a deterministic internal identifier (`<id>@portal.internal`) for Supabase Auth only.

* Email/password provider must stay enabled in **Authentication → Providers → Email**.
* Email confirmation can remain enabled or disabled: portal-ID accounts are created through the `register-account` Edge Function using the Admin API with `email_confirm: true`, so no SMTP or verification email is required. Password changes happen inside **My profile**.
* Configure the site URL for localhost/your domain in **Authentication → URL Configuration** for completeness, but no recovery/verification redirects are used by the portal-ID flow.
* Default password for new registrations: `aditya@1234` (prefilled on the Register page, changeable after sign-in).

Registration rules enforced by the DB:
* The roll number/employee ID must match an active, unclaimed `roster_entries` row with the valid format.
* The public RPC `check_portal_id_eligibility(identifier)` gives the Register page a friendly pre-check; it returns eligibility, account type and the roster full name only for eligible entries.
* The trigger `app.handle_new_user` resolves the roster entry from `raw_user_meta_data->>'portal_id'` (or the derived email local part), inserts the profile, assigns the base role (`student` or `faculty` for staff), marks the roster entry claimed and records an audit event. Admin/coordinator/Deputy HoD roles are never self-assigned.
* A legacy email-roster path (`allowed_email_domains` setting) remains in the trigger for backwards compatibility with pre-portal-ID installations and tests.

---

## 6. Cron: evidence deletions and notification delivery

Migration 0006 schedules two pg_cron jobs when pg_cron is available at migration time:

| Job | Schedule | Calls |
| --- | --- | --- |
| `permission-portal-process-evidence-deletions` | `*/5 * * * *` | `select public.invoke_edge_function('process-evidence-deletions')` |
| `permission-portal-send-notifications` | `* * * * *` | `select public.invoke_edge_function('send-notification')` |

`public.invoke_edge_function` (service_role only, allowlisted to the two worker functions) reads two Vault secrets and POSTs with `x-cron-secret` via pg_net:

```sql
select vault.create_secret('https://<project-ref>.supabase.co', 'project_url');
select vault.create_secret('<the same CRON_SECRET set on the functions>', 'permission_portal_cron_secret');
```

* If pg_cron was enabled **after** migration 0006 ran, create the schedules manually:

```sql
select cron.schedule(
  'permission-portal-process-evidence-deletions', '*/5 * * * *',
  $$select public.invoke_edge_function('process-evidence-deletions', '{}'::jsonb)$$
);
select cron.schedule(
  'permission-portal-send-notifications', '* * * * *',
  $$select public.invoke_edge_function('send-notification', '{}'::jsonb)$$
);
```

* Alternatively trigger workers from any external scheduler (Vercel Cron, GitHub Actions, systemd timer):

```bash
curl -sS -X POST "https://<project-ref>.supabase.co/functions/v1/process-evidence-deletions" \
  -H "x-cron-secret: $CRON_SECRET" -H "Content-Type: application/json" -d '{"limit":20}'
curl -sS -X POST "https://<project-ref>.supabase.co/functions/v1/send-notification" \
  -H "x-cron-secret: $CRON_SECRET" -H "Content-Type: application/json" -d '{"limit":20}'
```

Both workers also accept `Authorization: Bearer <SUPABASE_SERVICE_ROLE_KEY>` for internal tooling and reject requests when no matching secret/key is configured.

Check recent runs:

```sql
select status_code, content, created from net._http_response order by created desc limit 10;
select * from cron.job_run_details order by start_time desc limit 10;
```

---

## 7. Frontend deployment (Vercel)

1. Import the repository in Vercel; framework preset **Vite** (`vercel.json` sets build command, output directory, SPA rewrites and security headers).
2. Environment variables (Production + Preview):

   | Variable | Value |
   | --- | --- |
   | `VITE_SUPABASE_URL` | `https://<project-ref>.supabase.co` |
   | `VITE_SUPABASE_ANON_KEY` | Public anon key |
   | `VITE_SITE_URL` | `https://your-deployed-app.vercel.app` (optional; defaults to `window.location.origin`) |

3. Deploy. `vercel.json` rewrites all non-asset paths to `/index.html` so deep links work, and sets `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`.
4. Set `APP_URL` on the functions (§4.2) for links in in-app/notification payloads. Email redirect URLs are optional because registration/sign-in use roll number / employee ID (§5).

Only the anon key is embedded in the browser bundle. All privileged operations rely on the user's JWT and Postgres RLS/RPC checks.

---

## 8. Post-deployment verification checklist

Run through this once with real credentials (these are the paths that could not be exercised in the build environment):

- [ ] `select count(*) from public.permission_types;` → 9; bucket exists and is private.
- [ ] Register a student from a roster entry with a roll number (`25B11<DEPT><NNN>`) → lands signed in with default password `aditya@1234`; a non-roster or malformed ID is rejected.
- [ ] Login as super admin → dashboard stats load; create a category field, edit settings, add a roster entry & CSV import, grant coordinator role.
- [ ] Student creates a draft, submits → coordinator sees it in Review queue and gets an in-app notification (and email if configured); student can no longer edit if a reviewer acted or setting disallows.
- [ ] Student uploads a real PNG/PDF → `create-upload-url` → Storage → `analyze-evidence` marks stored; upload a renamed `.txt`/mismatched file → rejected with a clear message; optional AI review appears in the request page when configured.
- [ ] Short request approved by coordinator → `approved`; long request approved by coordinator → `awaiting_dy_hod` → D-HoD approves → `approved`.
- [ ] Reject without remarks → blocked; with remarks → rejected and student notified.
- [ ] After final approval, evidence row becomes `deleted` after the next deletion cron run; object is gone from the private bucket; request timeline shows `evidence_deleted`.
- [ ] Rejected request keeps evidence until retention days pass (adjust `rejected_evidence_retention_days` to 0 in a test project and process due jobs to verify).
- [ ] Faculty dashboard shows only approved requests overlapping their own sessions, never reason/evidence/AI; `od_eligible` category lets them record OD / not accepted per session; cancelling a session or assigning a substitute updates visibility.
- [ ] `get-evidence-url` returns a signed URL that expires (~120 s); unauthorised users get 403.
- [ ] Cron/worker logs show successful runs; Resend email arrives (if configured).

---

## 9. Local development & tests

```bash
npm install
npm run dev                # frontend, expects .env.local
npm run typecheck
npm run lint
npm run build
npm run test:unit          # 69 unit tests, no backend needed
```

Database tests need a local PostgreSQL where the user may create databases:

```bash
export DATABASE_URL=postgres://postgres@127.0.0.1:55432/postgres
npm run test:db            # applies shim + all 7 migrations to fresh scratch DBs
npm run db:reset -- permission_portal_dev   # optional: rebuild a persistent dev DB
```

The DB tests use `supabase/tests/shim.sql`, which creates minimal `auth.users`, `auth.uid()`, `auth.role()`, `storage.buckets`, `storage.objects`, roles `anon/authenticated/service_role` and helper functions. It must never be applied to a Supabase project.

If you prefer the full local Supabase stack (Docker): `npx supabase start`, then `npx supabase db reset` applies migrations only (without the test shim), and `npx supabase functions serve --env-file supabase/functions/.env` runs the Edge Functions locally. The shim and migrations could conflict if both are applied to the same database; use separate databases.

---

## 10. Operations & troubleshooting

| Symptom | Likely cause / fix |
| --- | --- |
| App shows the configuration checklist | `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` missing or malformed at build time; rebuild after changing env vars |
| Registration rejected "not on roster" / "already claimed" | Add/import the roster entry in Admin → Roster (or `bootstrap_college`); claimed entries cannot register twice |
| Upload fails at `create-upload-url` (401/404) | Session expired, or evidence row not `pending_upload` / not owned by caller; re-authorise the upload from the request page |
| `analyze-evidence` returns 422 | Content failed magic-byte/size/declared-type validation — the file was renamed or is not JPEG/PNG/WebP/PDF; the row is marked invalid and cleaned up |
| AI shows "Analysis pending" | `analyze-evidence` started AI and the function was interrupted before saving the review; re-running it for a stored row is idempotent only for the upload (it returns current state) — a reviewer should check the file manually |
| Emails not sent | `EMAIL_PROVIDER`/`RESEND_API_KEY`/`EMAIL_FROM` unset (worker returns `skipped`), or cron not running / Vault secrets missing; check `notification_outbox.last_error` and Admin → Notifications |
| Deletion jobs stuck in `processing` | Worker crashed after claim; the lease expires after 15 minutes and the job is reclaimed. `failed` jobs notify super admins and can be retried from Admin → Evidence |
| `cron.job` empty | Enable pg_cron + pg_net extensions and run the schedules in §6 manually |
| Vault invocation returns null | Vault secrets `project_url` / `permission_portal_cron_secret` not created, or pg_net missing |
| Evidence deletion fails repeatedly | Storage/function permissions or network; inspect job `last_error`, retry from Admin → Evidence after fixing |

### Rotating secrets

* `CRON_SECRET`: generate a new value, `supabase secrets set CRON_SECRET=...`, update Vault with `select vault.update_secret((select id from vault.secrets where name = 'permission_portal_cron_secret'), '<new>')`, redeploy functions if needed.
* AI / Resend keys: update with `supabase secrets set`, rotate at the provider. No frontend rebuild is required for Edge Function secrets.
* `service_role` key: rotate in Supabase dashboard, update platform-managed secrets and any external caller.

### Rollback

Migrations are additive; no automatic down-migrations are included. To roll back an application deployment, promote the previous Vercel deployment. Database changes should be reversed with a new forward migration (never delete audit tables or history in place).
