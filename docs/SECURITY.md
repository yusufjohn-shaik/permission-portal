# Security Model

This document describes how the system enforces authorisation, privacy and data lifecycle rules, and lists the remaining hardening items to review before a high-assurance production rollout.

## 1. Principles

1. **The database decides.** Every table in `public` has Row Level Security enabled. Workflow tables are read-only for API roles; every state change goes through a `SECURITY DEFINER` RPC that re-checks identity, role, scope and current state inside a transaction with row locks. The frontend never decides permissions.
2. **Least privilege.** `anon` has no table grants. `authenticated` has only the SELECT/CRUD grants needed for its role, constrained by RLS. Service-role access is used only inside Edge Functions for narrow, server-verified operations. `app` schema helper functions are not executable by API roles except the Boolean RLS helpers.
3. **Private by default.** Evidence files live in a private bucket. Clients receive only short-lived signed URLs or single-use signed upload tokens for a server-chosen path. There are no client storage SELECT/UPDATE/DELETE policies.
4. **Append-only accountability.** `request_events` and `admin_audit_logs` cannot be updated or deleted (enforced by triggers); `approval_steps` are read-only for API roles and only mutated by the decision RPCs. File deletion scrubs filename/hash/path while keeping the audit trail and review summaries.
5. **Secrets stay server-side.** Provider API keys, the Resend key, `CRON_SECRET` and the service-role key exist only as Edge Function secrets / Vault secrets. Only the Supabase URL and anon key are compiled into the browser bundle.

## 2. Authentication & onboarding

* Supabase Auth issues JWTs. Users authenticate with their student roll number (`25B11<DEPT><NNN>`) or employee ID (1-4 digits) plus password; the frontend derives a deterministic internal identifier `<id>@portal.internal` for Supabase Auth. New accounts default to password `aditya@1234` and can change it from My profile.
* `auth.users` insert trigger `app.handle_new_user()` creates the profile only when:
  * the email matches an **active, unclaimed roster entry**,
  * the domain passes `allowed_email_domains` (empty list = roster-only).
  It assigns base role `student` or `faculty` (for staff), sets `roster_entries.claimed_by/at`, and writes an audit row. Duplicate claims raise an error.
* `get_registration_eligibility`/`check_registration_eligibility` lets the registration form show a friendly message; the DB trigger is authoritative.
* `app.is_verified()` requires `auth.users.email_confirmed_at is not null`; `app.is_active_user()` additionally requires an active profile. Most RLS policies and all RPCs require `app.is_active_user()`.
* Deactivated users (`profiles.is_active = false` via `admin_set_user_active` with recorded reason) lose access through RLS/RPC checks even if their JWT is still valid.
* **No self-assignment:** `role_assignments` has no INSERT/UPDATE grant for authenticated users; role grants/revokes happen only through `admin_grant_role`/`admin_revoke_role` (active super admin only, audited) or `bootstrap_super_admin` (DB owner only).
* `bootstrap_college` / `bootstrap_super_admin` have no EXECUTE grants to `anon`, `authenticated` or `service_role`; they are run by the database owner only. `bootstrap_super_admin` refuses if an active super admin exists and requires a verified staff account (portal-ID accounts are confirmed at creation; a legacy email account must pass the allowed-domain check).

## 3. Role & scope enforcement

| Capability | Enforcement |
| --- | --- |
| View request | `app.can_view_request(id)`: active super admin; owning student; coordinator scoped to department + optional category and only after submission (`status <> 'draft'`); Deputy HoD scoped to department and only escalated/decided requests (`awaiting_dy_hod`, `approved`, `rejected` at D-HoD stage — drafts/coordinator-stage requests are hidden); effective faculty never use this policy |
| Decide request | `app.coordinator_can_review(request_id)` / `app.dy_hod_can_review(request_id)` inside `decide_permission_request`, plus pending step/stage validation and lock. Coordinator must be active staff in the request's department with matching optional permission type; Deputy HoD must be active staff in the request's department. Cannot decide a stage that is not pending. |
| Admin actions | `app.is_super_admin()` checks an active `super_admin` role assignment and active profile; used in RPCs and admin RLS policies |
| Faculty data | Dedicated `security_invoker` view `faculty_permission_visibility` filters rows by the authenticated faculty member's own sessions using effective teacher; faculty have no SELECT visibility into `evidence_reviews`/documents/reason beyond this view, and no approval RPC grants |
| Evidence access | `app.can_access_evidence(id)` requires `upload_status = 'stored'` and either super admin, owning student (request not withdrawn), or scoped coordinator/D-HoD; `get_evidence_url` calls `get_evidence_access` as the caller before signing with service role. Faculty are never included. |
| Attendance recording | `record_attendance_outcome` verifies caller is the effective faculty for a scheduled, non-cancelled, non-holiday session overlapping an approved request, and that the outcome is allowed for the snapshotted category treatment |
| Timetable data | RLS scopes `course_offerings`, `course_enrollments`, `faculty_course_assignments`, `timetable_slots`, `class_sessions` to super admins, assigned/effective faculty and enrolled students as appropriate |
| Notifications | Recipients see only their own `notification_outbox` rows; `mark_notification_read` updates only rows where `recipient_id = auth.uid()` |
| Audit & evidence jobs | Admin-only SELECT policies (`app.is_super_admin()`) |

All RPCs set `search_path = ''` and schema-qualify every reference to prevent search-path hijacking. `app.*` helper functions are revoked from API roles except the specific Boolean helpers referenced by RLS policies. Workflow RPC EXECUTE grants are explicit per function (migration 0003 and 0007).

## 4. Evidence storage controls

* Bucket `permission-evidence` is private (`public = false`), 5 MiB default limit, MIME allow-list (JPEG/PNG/WebP/PDF).
* Paths are generated server-side in `authorize_evidence_upload`: `{student_id}/{request_id}/{random_hex}.{ext}`. Clients cannot choose a path; `app.storage_upload_allowed(name)` checks the path prefix belongs to the caller, the request is editable by that caller, and a matching `pending_upload` row with the same path exists.
* `create-upload-url` re-checks ownership/active profile via a user-scoped RLS query and row status `pending_upload`, then returns a signed upload token for the existing path only.
* `get-evidence-url` calls the user-scoped RPC; only after success does it sign the object for ~120 seconds. URLs are never stored or logged.
* `analyze-evidence` never trusts client metadata: it downloads the object with the service role, checks magic bytes against the declared MIME, enforces the configured size limit and the stored declared size, and computes SHA-256. Mismatches mark the row `invalid`, scrub the filename and queue immediate object cleanup.
* `remove_evidence` only works while the request is editable (draft, or awaiting coordinator when the setting allows and no reviewer has acted); it queues deletion instead of deleting synchronously.
* Lifecycle: final approval queues immediate deletion; rejected/withdrawn requests queue after the configured retention days (DB logic in decision/withdraw RPCs); stale pending uploads (> 60 minutes) are swept on the next `authorize_evidence_upload` and queued for cleanup.
* Deletion worker (`process-evidence-deletions`) removes objects with the service role only; an object that is already missing is treated as success. After final deletion `request_evidence` keeps non-sensitive metadata and the AI summary, with `original_filename`, `sha256` scrubbed and `storage_path` replaced by `deleted/<id>`.

## 5. Advisory AI safeguards

* AI is optional and replaceable. `AI_PROVIDER=none`/missing key or `ai_analysis_enabled=false` skips analysis entirely; uploads are stored with `ai_status = not_started`.
* Keys are read from Edge Function environment variables only and are never returned, logged or sent to the client. Provider error bodies are capped and never include headers.
* The system prompt explicitly forbids authenticity, forgery, alteration, fake/genuine or approve/reject verdicts; it requires describing only visible content, reporting uncertainty as inconclusive, and returning strict JSON.
* Provider output is parsed defensively (`extractJsonObject`), sanitised and bounded (`normalizeAiReview`): only known structured fields are kept, list/string lengths capped, and `manual_review_recommended` defaults to true unless the model says false **and** there are no mismatches, inconclusive fields, suspicious signals, unreadable image analysis, or empty extraction. Empty extractions are marked `inconclusive`.
* AI never triggers workflow transitions: findings are displayed as advisory cards; reviewers can ignore them. Provider failures create a `failed` review row; they never invalidate an upload or block submission/approval.
* The AI review row is readable only by users who can already view the request (owner, super admin, scoped reviewers); faculty cannot see it.

## 6. Notifications & background workers

* Decision RPCs only insert into `notification_outbox`; email delivery is asynchronous and cannot roll back or block decisions.
* Worker endpoints have `verify_jwt=false` because pg_cron cannot mint user JWTs; they authenticate each request themselves using a constant-time comparison of either `x-cron-secret` (must match the configured `CRON_SECRET`) or a service-role bearer token. Requests are rejected when the expected secret/key is missing, so an empty configuration cannot authorise empty headers.
* `public.invoke_edge_function` is service-role only and allowlists only the two worker names.
* Worker DB operations go through narrow service-role RPCs with row locks and leases; the Edge Functions do not directly modify workflow state.
* Resend calls use `Idempotency-Key = outbox row id` to avoid duplicate emails on retries after a successful send that failed to record completion.
* Email HTML escapes every payload value (`escapeHtml`) to prevent HTML/script injection from request titles/remarks.

## 7. Audit trail

* `request_events` records submission, stage decisions, withdrawal, evidence stored/rejected/removal requested/deleted/failed, admin overrides and attendance changes; enforced append-only by trigger (`request_events_immutable`).
* `admin_audit_logs` gets automatic row-level entries for inserts/updates/deletes on admin-managed tables (`app.audit_admin_change`, recording changed field names) plus semantic entries from RPCs (role grants/revokes, user activation changes, job/notification retries, override decisions, evidence deletions, bootstrap). Append-only by trigger.
* Sensitive evidence file contents are not logged; payloads contain identifiers, reasons and status metadata only.

## 8. Transport, browser & deployment hardening

* `vercel.json` sets `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` disabling camera/microphone/geolocation, plus immutable caching for hashed assets.
* Only `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` and optional `VITE_SITE_URL` are exposed to the client. `.env*` files are git-ignored except `.env.example` (placeholders only).
* Edge Functions return generic error messages for unexpected failures (`toErrorResponse` logs details server-side, returns `Unexpected server error.`), and set `Cache-Control: no-store` on responses.
* CORS allows any origin (`*`) because auth uses bearer tokens rather than cookies; tighten `Access-Control-Allow-Origin` in `_shared/http.ts` to your deployed domains if desired.
* Supabase Storage enforces its own MIME/size limits in addition to the Edge Function validation; raise the bucket limit if `max_upload_size_bytes` is increased.

## 9. Known limitations & recommended hardening

These items are intentionally listed rather than hidden:

1. **Live platform verification pending.** RLS/RPC logic is tested against PostgreSQL with a shim; real Supabase JWT handling, Storage signed URLs, Auth email delivery, Realtime, pg_cron/pg_net and Vault were not exercised here. Complete the checklist in `docs/DEPLOYMENT.md` §8 before go-live.
2. **No Content-Security-Policy header** is set in `vercel.json` (an inline style script would need auditing for a nonce-based CSP). Consider adding a CSP at the host/CDN or via a Vercel rewrite header once verified.
3. **No server-side rate limiting on Edge Functions.** Supabase's built-in limits apply; add a gateway/WAF rate limit for `analyze-evidence` and `create-upload-url` if abuse is a concern. AI calls are billed per use and are only triggered after an authenticated student uploads a valid file within configured limits.
4. **Registration pre-check enumeration.** `check_portal_id_eligibility` reveals whether a roll number/employee ID is on the roster and its full name for eligible IDs (a deliberate UX trade-off), and the public `register-account` endpoint can be called by anyone with a valid unclaimed roster ID. If roster privacy matters, remove full-name/eligible details or require admin invitation codes.
5. **AI analysis may still hold `ai_status = pending`** if the function is interrupted mid-call; this is advisory only and shown as pending. Add a periodic sweeper if you want stale pending analyses reset.
6. **Email provider is Resend-only out of the box** (plus disabled mode). Adding SMTP or another API provider requires a small adapter in `supabase/functions/_shared/resend.ts`/`notification-processor.ts` wiring.
7. **Service-role bearer accepted for workers.** In addition to `x-cron-secret`, a caller holding the service-role key is accepted, since that key already grants full database access.
8. **Admin configuration writes use direct RLS table writes** (plus audit triggers). Constraints and validation in the UI/DB cover most cases, but complex invariants are limited to what table checks/triggers enforce; use RPCs for anything requiring multi-row validation.
9. **Local test shim is not production code.** `supabase/tests/shim.sql` fakes `auth`, `storage` and roles for PostgreSQL tests and must never be applied to a Supabase project.
10. **Dependency and Supabase key hygiene.** Run `npm audit`, keep the Supabase CLI/Deno runtime current, rotate provider keys and `CRON_SECRET` periodically, and use separate Supabase projects for staging and production.
