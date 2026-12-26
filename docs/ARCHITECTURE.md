# Architecture

## 1. High-level view

```
┌──────────────────────────────── Browser (React SPA) ────────────────────────────────┐
│ Vite + React 19 + TanStack Query + RHF/Zod                                           │
│  • AuthProvider (Supabase session + get_my_context profile/roles)                    │
│  • Role-guarded routes, AppShell with realtime cache invalidation                    │
│  • Direct RLS-scoped SELECTs + RPC calls (typed wrappers in src/lib/api.ts)          │
│  • Direct Storage upload through signed upload token                                 │
└───────────────┬──────────────────────────────────────────┬───────────────────────────┘
                │ JWT (anon key)                            │ functions.invoke (JWT)
                ▼                                           ▼
┌──────────────────────────── Supabase PostgREST / Auth ──────────────────────────────┐
│ RLS-enforced tables  •  SECURITY DEFINER RPCs in `public` (internal helpers in `app`)│
└───────────────┬──────────────────────────────────────────┬───────────────────────────┘
                │ SQL (transactional)                        │
                ▼                                           ▼
┌──────────────────────── PostgreSQL ──────────────────────┐  ┌──── Edge Functions (Deno) ────┐
│ Tables, enums, constraints, triggers, append-only audit   │  │ create-upload-url (user)      │
│ Realtime publication for workflow tables                  │  │ analyze-evidence (user)       │
│ pg_cron → invoke_edge_function → pg_net → workers         │  │ get-evidence-url (user)       │
│ Vault secrets                                             │  │ process-evidence-deletions    │
└──────────────────────────────┬───────────────────────────┘  │ send-notification             │
                               │                              └───────┬───────────┬───────────┘
                               ▼                                      ▼           ▼
                    Private Storage bucket                     AI provider    Resend (email)
                    permission-evidence                        (OpenAI/Gemini) (replaceable)
```

The database is the source of truth for identities, roles, workflow state, file metadata and audit. Edge Functions are stateless workers/mediators; they never make workflow decisions except through narrow service-role RPCs that validate state transitions.

## 2. Data model

Enums live in `public`: `app_role`, `account_type`, `request_status`, `approval_stage`, `approval_step_status`, `attendance_treatment`, `attendance_outcome`, `evidence_upload_status`, `ai_review_status`, `deletion_job_status`, `deletion_reason`, `notification_status`, `field_type`, `class_session_status`.

### Identity & configuration
* `departments`, `academic_years`, `sections` — academic structure.
* `profiles` (1:1 with `auth.users`, created by trigger `app.handle_new_user` from a roster entry) — `account_type`, `roll_number`, `staff_id`, `department_id`, `section_id`, `is_active`, `deactivated_at/reason`.
* `role_assignments` — one row per active role grant: `role`, optional `department_id`, optional `permission_type_id` (coordinators can be scoped to a category), `granted_by`, `revoked_at/by/reason`. No self-assignment: all writes go through admin RPCs or super-admin RLS.
* `roster_entries` — pre-approved student roll numbers (`25B11<DEPT><NNN>`) and staff employee IDs (1-4 digits) for onboarding; `email` stores the derived internal `@portal.internal` Auth identifier for portal-ID entries; `claimed_by/at` set on registration. Staff roles are never inferred from the roster beyond base `faculty`.
* `permission_types`, `permission_type_fields`, `approval_policies` — configurable catalogue, dynamic fields and per-category approval/attendance policy.
* `app_settings` — JSONB key/value settings (`is_public` controls what `get_public_settings()` exposes).
* `holidays` — non-working dates used when generating sessions.

### Permission workflow
* `permission_requests` — request header, dynamic `custom_fields`, `permission_start/end`, computed `duration_hours`, status, `policy_snapshot` (taken at submission), `current_stage`, `submitted_at`, `final_decided_at`. A partial unique index prevents duplicate drafts? (drafts are independent) and indexes support queue queries.
* `approval_steps` — one pending step at a time (`approval_steps_one_pending_idx`), ordered `step_number`, `stage` (`coordinator`/`dy_hod`), `status`, `decided_by/at`, `remarks`. The table is SELECT-only for API roles; only the decision/withdraw/override RPCs mutate it.
* `request_events` — append-only timeline (`event_type`, `actor_role`, `metadata`, `created_at`); immutability enforced by trigger.
* `request_evidence` — private file metadata: server-generated `storage_path`, original filename (scrubbed on deletion), declared/detected MIME, size, SHA-256, `upload_status`, `ai_status`, `deleted_at`.
* `evidence_reviews` — advisory AI output per evidence file (provider, model, status, extracted details, matches/mismatches/inconclusive fields, suspicious signals, image analysis, manual review flag, summary, error message). Readable by the same users who can read the request evidence; never by faculty (faculty only access the visibility view).
* `evidence_deletion_jobs` — queue with `reason`, `status`, `attempts/max_attempts`, `run_after`, `locked_at`, `last_error`; at most one open job per evidence row.
* `notification_outbox` — in-app + email notification rows with template, JSON payload, status, attempts, `next_attempt_at`, provider message id, read state.
* `admin_audit_logs` — append-only admin action log; automatic row triggers on every admin-managed table record created/changed fields/deleted; RPCs add semantic entries (role grants, retries, overrides, deletions).

### Timetable & attendance
* `courses`, `course_offerings` (course + section + academic year), `course_enrollments`, `faculty_course_assignments` (with `effective_from/to`, `reassigned_from`), `timetable_slots` (weekday, period, times, room, effective date range), `class_sessions` (generated dates, status `scheduled`/`cancelled`/`holiday`, optional `substitute_faculty_id`), `permission_attendance_records` (unique per request+session; outcome + remarks + recorded_by).

### Views
* `faculty_permission_visibility` (`security_invoker = true`) — for the authenticated faculty member, lists approved requests whose interval overlaps a scheduled session they effectively teach (`coalesce(substitute_faculty_id, faculty_id)`) with interval predicate `permission_start < session_end AND permission_end > session_start`. Exposes only category, dates, treatment, student name/roll, course/session identifiers — no reason, custom fields, evidence, AI reviews or reports. If a substitute is assigned, the substitute becomes the effective teacher for that session.

## 3. Workflow state machine & RPCs

All mutations to workflow tables happen through SECURITY DEFINER RPCs with `set search_path = ''`, schema-qualified names, explicit auth checks (`auth.uid()`, `app.is_active_user()`, `app.has_role()`) and row locks (`FOR UPDATE`).

| RPC | Caller | Behaviour |
| --- | --- | --- |
| `save_permission_draft(p_payload, p_request_id)` | Student | Create/update a draft with dynamic field validation |
| `update_permission_request(p_request_id, p_payload)` | Student | Full edit allowed for drafts; allowed while `awaiting_coordinator` only if setting allows and no reviewer has acted |
| `submit_permission_request(p_request_id)` | Student | Validates required fields/evidence rules, computes duration, snapshots policy, creates coordinator step, sets `awaiting_coordinator`, enqueues notifications |
| `withdraw_permission_request(p_request_id)` | Student | Allowed before final decision; cancels pending step, sets `withdrawn`, schedules evidence deletion after `withdrawn_evidence_retention_days` |
| `decide_permission_request(p_request_id, p_decision, p_remarks)` | Coordinator / Deputy HoD | Locks request + pending step, validates scope (`coordinator_can_review` / `dy_hod_can_review`), requires remarks on rejection, advances to `awaiting_dy_hod` when the snapshot requires escalation else `approved`, or `rejected`; on final approval queues immediate evidence deletion; enqueues notifications |
| `admin_override_request(p_request_id, p_decision, p_override_reason, p_remarks)` | Super Admin | Overrides current stage with a recorded reason; audited |
| `authorize_evidence_upload(request_id, filename, mime_type, size_bytes)` | Student owner | Validates request editable, limits, MIME; sweeps stale pending uploads; inserts `pending_upload` row with random path |
| `get_evidence_access(evidence_id)` | Authorised readers | Wraps `app.can_access_evidence` (owner, super admin, scoped coordinator/D-HoD) and returns storage path/meta |
| `remove_evidence(evidence_id)` | Student owner | Editable states only; marks `invalid`/`deletion_queued`, queues job, logs event |
| `record_attendance_outcome(request_id, session_id, outcome, remarks)` | Effective faculty | Only for approved requests, scheduled overlapping session, treatment-compatible outcome; upsert per request+session |
| `generate_class_sessions(offering_id, from, to)` | Super Admin | Expands timetable slots into sessions (weekday within slot range, skipping holidays/timezone-aware) |
| `reassign_offering_faculty(offering_id, from, to, effective_from)` | Super Admin | History-preserving faculty replacement |
| `admin_*` RPCs | Super Admin | Roster import, profile update, activate/deactivate user with reason, grant/revoke role, retry deletion job / notification, dashboard stats |
| `get_my_context()` | Any authenticated | Returns profile, active roles with department/type names, verified/active/super-admin flags |
| `get_public_settings()` | Anyone with execute grant | Public settings jsonb |
| `mark_notification_read(id)` | Recipient | Sets read state on own row |
| `check_portal_id_eligibility(identifier)` | Public RPC | Pre-flight format/roster/claimed check for roll number or employee ID registration (returns eligibility, account type and roster name for eligible entries) |
| `check_registration_eligibility(email)` | Public RPC | Legacy email-based pre-flight check kept for backwards compatibility |

Service-role-only worker functions (migration 0007):
* `worker_mark_evidence_stored(evidence_id, detected_mime, sha256, ai_status)` — pending → stored, logs event, idempotent if already stored.
* `worker_mark_evidence_invalid(evidence_id, reason)` — pending → invalid, scrubs filename, queues `abandoned_upload` deletion, logs event.
* `claim_notification_batch(limit)`, `complete_notification(id, provider_message_id)`, `fail_notification(id, error)` — outbox claiming with 5-minute lease, exponential backoff up to `max_attempts`.
* `claim_evidence_deletion_jobs(limit)`, `complete_evidence_deletion(job_id)`, `fail_evidence_deletion(job_id, error)` — deletion queue with 15-minute reclaim of stale locks and super-admin notification when exhausted.

Trigger-enforced invariants:
* `profiles`, `roster_entries`, `permission_requests` updated_at maintenance; audit triggers on admin-managed tables.
* `request_events`, `admin_audit_logs`: no update/delete (append-only triggers). `approval_steps`, `request_evidence`, `permission_requests`, etc. are SELECT-only for API roles, so all writes go through RPCs.
* `role_assignments` and `profiles` triggers prevent removing/deactivating the last active super admin.
* Rejection remarks mandatory at DB level; one pending step per request; unique open deletion job per evidence; attendance outcome unique per request+session.

## 4. Evidence & advisory AI pipeline

Files under `supabase/functions/_shared/` are dependency-free (except `supabase.ts`) and unit-tested with Vitest:

* `file-validation.ts` — magic-byte detection, `validateEvidenceBytes` (empty, size, declared size match, MIME allow-list, detected-vs-declared equality), SHA-256 hex, base64 helpers.
* `evidence-analysis.ts` — `runEvidenceAnalysis(deps)` orchestrates: idempotent stored check → download → validate → hash → store → optional AI → persist review. All I/O injected for tests.
* `ai.ts` — prompt/system rules (explicitly forbids authenticity/forgery/approval verdicts; requires JSON), provider adapters:
  * OpenAI: images → `/chat/completions` (`response_format: json_object`, base64 `image_url`), PDFs → `/responses` (`input_file` data URL).
  * Gemini: `:generateContent` with `inline_data` and `system_instruction`.
  * `createAiAdapter` returns `null` for `none`/unknown/missing key → upload stored with `ai_status = not_started` and no review row.
  * `normalizeAiReview` sanitises shapes, caps sizes, flags inconclusive when nothing extracted/unreadable, and defaults `manual_review_recommended = true` unless the model explicitly says otherwise **and** there are no gaps.
  * `buildFailedReview` produces a persisted `failed` review on provider/network/parse errors; the upload remains stored and unaffected.
* `http.ts` — CORS, JSON responses, `HttpError`, body parsing, error-to-response mapping.
* `worker-auth.ts` — constant-time compare; worker authorisation via `x-cron-secret` or service-role bearer.
* `email-templates.ts` — HTML + plain-text rendering for all 8 templates with HTML escaping and treatment-specific notices.
* `resend.ts` — Resend adapter with `Idempotency-Key` = outbox row id, error capping, null when unconfigured.
* `deletion-processor.ts` / `notification-processor.ts` — pure batch orchestration with injected RPC adapters; per-item error isolation.

`analyze-evidence` sequence:
1. `requireUser` validates JWT against Auth; user-scoped `request_evidence` SELECT under RLS requires active owner.
2. Service-role fetch of the evidence row, parent request + category, relevant settings and env config.
3. `runEvidenceAnalysis` runs; outcome maps to HTTP 200 (success/idempotent), 409 (not pending), 422 (invalid/missing content), 502 (storage transport failure).
4. When AI is enabled: the upload is marked stored with `ai_status = pending` first, then the provider is called, then `evidence_reviews` is inserted and `request_evidence.ai_status` is updated to `completed`/`inconclusive`/`failed`. A DB persistence failure keeps the upload stored and sets `ai_status = failed`.

`get-evidence-url` uses the caller's JWT client to call `get_evidence_access` (database decides authorisation), then service-role `createSignedUrl` with 120 s TTL and returns `{ url, expires_in, filename, mime_type }`.

## 5. Notifications & background jobs

* Decision RPCs insert into `notification_outbox` inside the same transaction (helper functions `app.enqueue_notification`, `app.notify_coordinators`, `app.notify_dy_hods`, `app.notify_super_admins`). Role-targeted recipients are resolved by active department/category-scoped role assignments.
* `send-notification` requires worker auth; if no email sender is configured it returns `{ skipped: true, reason: 'email_provider_not_configured' }` without claiming rows. Otherwise it claims a batch (default 20, max 100), renders each template, sends sequentially, and records completion/failure. Per-row failures never abort the batch.
* `process-evidence-deletions` requires worker auth, claims up to N jobs, calls `storage.remove([path])` (missing object = success), then completes or fails the job. Failed jobs retry with exponential backoff (`60 * 2^attempts` seconds, capped at 1 h); after `max_attempts` the job becomes `failed` and super admins get an in-app/email notification (`evidence_deletion_failed`).
* pg_cron jobs call `public.invoke_edge_function(name, payload)` which posts with `x-cron-secret` from Vault secrets `project_url` and `permission_portal_cron_secret`.

## 6. Frontend architecture

* `src/lib/supabase.ts` — creates the typed client; if env vars are missing, `isSupabaseConfigured` is false and `App` renders `ConfigMissingScreen`.
* `src/context/auth.tsx` — listens to `supabase.auth` state, calls `get_my_context` RPC for profile/roles/flags, exposes `useAuth`, sign-in/out/refresh.
* `src/lib/api.ts` — typed wrappers around RLS queries and RPCs; `callFunction` unwraps Edge Function errors; `uploadEvidenceFile` implements the authorize → signed upload → analyze flow with best-effort cleanup on failure.
* `src/lib/utils.ts` — wall-clock ↔ UTC conversions using the configured college timezone via `Intl` (`zonedInputToIso`, `isoToZonedInput`), formatting, error translation; `src/lib/format.ts` — labels, badge tones, allowed attendance outcomes per treatment.
* Routing (`src/App.tsx`): public auth routes (`/login`, `/register`); authenticated shell (`RequireAuth` + `AppShell`) with role guards:
  * Student: `/student`, `/student/requests`, `/student/requests/new`, `/student/requests/:id/edit`
  * Shared: `/requests/:id`, `/notifications`, `/profile`
  * Coordinator/D-HoD/Admin: `/requests`, `/review`
  * Faculty: `/faculty`
  * Super Admin: `/admin` overview, `/admin/requests`, `/admin/categories`, `/admin/roster`, `/admin/users`, `/admin/academics`, `/admin/courses`, `/admin/courses/:offeringId`, `/admin/evidence`, `/admin/notifications`, `/admin/attendance`, `/admin/audit`, `/admin/settings`
* TanStack Query keys are invalidated by Supabase Realtime (`useRealtimeInvalidation` subscribes to postgres_changes on workflow tables and refetches active queries on relevant tables); notifications also poll every 60 s in the shell.
* UI primitives are hand-written with Tailwind v4 (`src/components/ui/`) and Radix Dialog for accessibility; brand palette defined via CSS variables in `src/index.css`.
* Admin master/config tables are edited via direct RLS-scoped Supabase writes (super-admin policies) and automatic audit triggers; workflow/admin operations with validation use RPCs.

## 7. Timezone handling

* `app_settings.college_timezone` (default `Asia/Kolkata`) is exposed publicly and used by the UI to convert `datetime-local` wall-clock values to UTC on submit and back on edit.
* DB session generation uses the college timezone to expand weekly slots into dated `class_sessions` and to skip holidays. Approval duration is computed from actual timestamps (`permission_end - permission_start` in hours) and compared against policy thresholds.
* Email templates format dates in the college timezone.

## 8. Testing strategy

* **Database integration tests** (`tests/db/`, 88 tests): each suite creates its own scratch database, applies the shim + all migrations, and seeds a college world. Actions run as `authenticated`/`anon`/`service_role` via `SET LOCAL ROLE` and `request.jwt.claim.sub`. Suites cover workflow (13), onboarding (13), security/RLS (25), evidence lifecycle (14), attendance (10), timetable/sessions/visibility (8), worker RPCs (5).
* **Unit tests** (`tests/unit/`, 74 tests): timezone/format helpers, portal identity helpers, magic-byte validation and hashing, AI adapter/normalisation (mock fetch), email templates/escaping, worker auth, evidence-analysis orchestration, deletion processor, notification processor, Resend adapter.
* **Static checks:** `tsc -b` (strict, noUnusedLocals/Parameters), ESLint (react-hooks, react-refresh, typescript-eslint), `vite build`.

## 9. Design trade-offs & extensions

* **Advisory AI only:** automated findings are never used to auto-reject or auto-approve; no authenticity verdicts are requested or stored as such. Provider output is treated as untrusted JSON and sanitised.
* **Workers via DB RPCs:** service-role Edge Functions call SECURITY DEFINER RPCs for state changes so state-machine/audit invariants are enforced in one place.
* **Direct admin writes for config:** keeps admin CRUD simple and auditable via triggers; operations needing cross-row validation use RPCs.
* **Replaceable adapters:** swapping OpenAI/Gemini or Resend means adding an adapter in `_shared/ai.ts` / `_shared/resend.ts` and wiring env vars; the outbox, templates and storage pipeline stay unchanged.
* **Extending categories/fields:** stored in DB and rendered dynamically by `RequestFormPage`; validation happens server-side using `permission_type_fields` and the field-type rules in `app.validate_request_payload`.
