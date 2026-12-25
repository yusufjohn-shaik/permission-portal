# Build Status

Last updated: 2026-12-25

This file records what has been built and **actually verified** in this environment, and what still needs verification against a real Supabase project. See `README.md` for usage and `docs/DEPLOYMENT.md` for production setup.

## Environment constraints

* No real Supabase project, service key, AI provider key, Resend key, Vercel token, Docker daemon or Deno binary was available.
* Database migrations, RLS, RPCs and worker RPCs were tested against a real local **PostgreSQL 18.3** server (port 55432) using the test-only shim `supabase/tests/shim.sql` (`auth.users`, `auth.uid()`, `storage.buckets/objects`, roles `anon/authenticated/service_role`).
* Edge Function entrypoints were written for the Supabase Deno runtime but could not be deployed or executed here; their pure core modules are covered by Vitest unit tests with mocked fetch/storage/DB. `_shared/supabase.ts` (npm:@supabase/supabase-js@2 + Deno.env) is not unit-tested.
* Frontend was verified with TypeScript, ESLint and a production Vite build; no browser/end-to-end tests were run against a live backend.

## Verification summary

| Check | Command | Result |
| --- | --- | --- |
| TypeScript (strict, project refs) | `npm run typecheck` | ✅ 0 errors |
| ESLint | `npm run lint` | ✅ 0 errors, 18 warnings (see below) |
| Production build | `npm run build` | ✅ built (JS 729.75 kB / 213.17 kB gzip, CSS 43.86 kB / 8.60 kB gzip) |
| Unit tests | `npm run test:unit` | ✅ 9 files, 69 tests passed |
| Database integration tests | `npm run test:db` | ✅ 7 files, 88 tests passed (local PostgreSQL 55432) |
| Live Edge Functions (Deno) | — | ❌ Not run (no Deno/Supabase project) |
| Live Supabase Auth/Storage/Realtime/Cron/Vault | — | ❌ Not run (no credentials) |
| Live AI provider call | — | ❌ Not run (adapter tested with mocked fetch only) |
| Live Resend delivery | — | ❌ Not run (adapter tested with mocked fetch only) |
| Browser E2E flow | — | ❌ Not run |

## Phase-by-phase status

### Phase 1 — Database foundation ✅
* `20261225000100_foundation.sql`: enums, 26 tables (identity, roster, catalogue, settings, holidays, requests, steps, evidence, reviews, events, deletion jobs, notification outbox, audit, courses/offerings/enrolments/assignments/slots/sessions/attendance), constraints, indexes, updated_at and append-only triggers.
* `20261225000200_functions.sql`: identity/scope helpers, workflow RPCs (`save_permission_draft`, `update_permission_request`, `submit_permission_request`, `withdraw_permission_request`, `decide_permission_request`, `admin_override_request`), evidence RPCs (`authorize_evidence_upload`, `get_evidence_access`, `remove_evidence`), attendance/session RPCs, admin RPCs (`admin_update_profile`, `admin_set_user_active`, `admin_grant_role`, `admin_revoke_role`, `admin_import_roster`, `admin_retry_evidence_deletion`, `admin_retry_notification`, `admin_dashboard_stats`), `get_my_context`, `get_public_settings`, `mark_notification_read`, `check_registration_eligibility`, bootstrap functions, audit triggers.
* `20261225000300_rls_storage.sql`: RLS on every public table, grants, policies, private bucket + upload policy, function privileges.
* `20261225000400_views.sql`: `faculty_permission_visibility` (security_invoker).
* `20261225000500_seed.sql`: 11 settings, 9 permission types, dynamic fields, default policies (all `notify_only`).
* `20261225000600_realtime_cron.sql`: Realtime publication (guarded), `invoke_edge_function` with Vault/pg_net, pg_cron schedules (guarded).
* `20261225000700_worker_rpcs.sql`: service-role worker RPCs.
* Generated TypeScript DB types (`src/types/database.ts`) from the local migrated database with `supabase gen types`.

### Phase 2 — Database tests ✅
`npx vitest run tests/db` → **7 files / 88 tests passed**:
* `workflow.test.ts` (13) — draft/submit/edit locks/threshold escalation/non-escalation/rejection remarks/withdraw/admin override/notifications/policy snapshot.
* `onboarding.test.ts` (13) — bootstrap, roster eligibility, domain allow-list, claimed entries, staff/student roles, deactivation, role grant/revoke, roster import.
* `security.test.ts` (25) — table grant/RLS restrictions, role/scope checks, cross-department and cross-category isolation, draft privacy, faculty privacy, audit immutability, no self-escalation, active/verified checks.
* `evidence.test.ts` (14) — upload authorisation, limits, MIME checks, paths, stored/invalid marking, signed access authorisation, final-approval immediate deletion queue, rejected/withdrawn retention queue, deletion job completion/failure/retry, audit scrub.
* `attendance.test.ts` (10) — treatment restrictions (`notify_only`/`od_eligible`/`excused_absence`), faculty-of-session check, session overlap, cancellation, unique per session, approval vs attendance separation.
* `timetable.test.ts` (8) — sessions generation (weekends/holidays), cancellation/substitution, faculty visibility interval overlap with effective teacher, reassignment.
* `workers.test.ts` (5) — worker evidence stored/invalid RPCs, notification claim/complete/fail backoff, privilege checks.

### Phase 3 — Frontend ✅ (static verification only)
* Config/infra: `vite.config.ts`, `tsconfig*.json`, `eslint.config.js`, `vercel.json`, `index.html`, `.env.example`, `src/index.css`, `src/types/database.ts`, generated DB types.
* Library: `supabase.ts` (config-missing mode + anon client), typed `api.ts` wrappers for all RPCs/tables/edge functions, timezone-aware `utils.ts`, `format.ts`.
* Auth: `AuthProvider`/`useAuth` with `get_my_context`; Login, Register (eligibility check + roster rules), AuthCallback, VerifyEmail, ForgotPassword, ResetPassword, AuthLayout, ConfigMissingScreen.
* Components: hand-written UI primitives, status badges, EvidencePreviewDialog (signed URL fetch + refresh), AiReviewCard (advisory framing), ReviewActionDialog (remarks validation), AppShell (responsive drawer, nav, settings-aware branding, notification bell with unread count, realtime invalidation).
* Student pages: dashboard, my requests, request form (dynamic fields per category, timezone conversion, edit mode, duration preview, validation).
* Shared/request pages: RequestDetailPage (timeline, steps, evidence upload/remove/preview, reviews, attendance outcomes, withdraw, review actions, admin override), AllRequestsPage (filters), ReviewQueuePage, FacultyDashboardPage (privacy-limited visibility + attendance outcome recording), NotificationsPage, ProfilePage, Forbidden, NotFound.
* Admin pages (12): Overview, Categories (types + fields + policies), Roster (single + CSV import), Users & roles (profile edit, role grant/revoke, activate/deactivate), Academics, Courses & offerings, Offering detail (enrolment, faculty assign/reassign, timetable slots, session generation/cancel/substitute), Evidence deletion jobs (retry), Notification outbox (retry), Attendance records (read-only), Audit log (filters + metadata expansion), Settings (all 11 keys with validation).
* `npm run typecheck`: clean. `npm run build`: succeeds. `npm run lint`: 0 errors.

### Phase 4 — Edge Functions ✅ code + unit tests; ❌ live deployment not run
* `supabase/config.toml` pins `verify_jwt` per function.
* `_shared/`: `http.ts`, `worker-auth.ts`, `file-validation.ts`, `ai.ts`, `email-templates.ts`, `resend.ts`, `evidence-analysis.ts`, `deletion-processor.ts`, `notification-processor.ts`, `supabase.ts`.
* Entrypoints: `create-upload-url`, `analyze-evidence`, `get-evidence-url`, `process-evidence-deletions`, `send-notification`.
* Unit tests (`tests/unit/`, 9 files / 69 tests): timezone/format helpers, magic-byte validation/hash/base64, AI adapters/normalisation (OpenAI image + PDF paths, Gemini, error handling, prompt rules), email templates/escaping, worker auth constant-time checks, evidence analysis orchestration (10 cases), deletion processor (6), notification processor (5), Resend adapter (6).

### Phase 5 — Documentation ✅
* `README.md`, `BUILD_STATUS.md`, `docs/DEPLOYMENT.md`, `docs/ARCHITECTURE.md`, `docs/SECURITY.md`, `.env.example`.

## ESLint warnings (0 errors, 18 warnings — non-blocking)

* `react-refresh/only-export-components` (4): `NotificationBell.tsx` (exports query key helper), `button.tsx` (exports `buttonVariants`), `auth.tsx` (exports `useAuth`), `AdminRosterPage.tsx` (exports `parseCsv` for reuse/tests).
* `react-hooks/exhaustive-deps` (13): admin pages using `data ?? []` inline before `useMemo` in Academics, Courses, OfferingDetail, Roster, Users.
* `react-hooks/incompatible-library` (1): React Hook Form `watch()` in `RequestFormPage` (React Compiler skips memoising that component; behaviour is correct).
* `react-refresh` / `preserve-caught-error` etc.: all error-level rules pass.

## Not verified / needs real credentials

1. `supabase db push` against a hosted project (migration 0006 pg_cron/pg_net/Vault branches and the storage bucket creation on real Supabase).
2. Auth flows: registration email confirmation, verification link redirect, password reset redirect, custom SMTP.
3. Storage: creating signed upload URLs, browser `uploadToSignedUrl`, service-role download, signed download URLs, object removal.
4. Edge Functions deployed on Deno (imports from `npm:@supabase/supabase-js@2`, `Deno.serve`, CORS preflight in the hosted runtime, function timeout for AI calls).
5. Live AI provider requests (model names/endpoints may need adjusting to the account's available models; `OPENAI_MODEL`/`GEMINI_MODEL` are configurable).
6. Live Resend delivery and sender-domain verification.
7. Realtime invalidation in the browser, pg_cron → pg_net → function invocations, Vault secret reads.
8. Browser-level manual QA of all pages and role-guarded routes (only static/type/build checks were possible here).
9. `supabase/functions/_shared/supabase.ts` and the five entrypoint files were checked by ESLint (Deno globals configured) and `tsc` does not cover them (Deno types unavailable); runtime syntax/behaviour needs `supabase functions deploy` or `deno check`.

## Known functional notes

* If `analyze-evidence` is interrupted after marking an upload stored with `ai_status = pending`, the row stays `pending` until re-analysis; reviewers should treat the file manually. Re-invoking `analyze-evidence` on a stored row is idempotent and returns the existing state.
* If `EMAIL_PROVIDER` is not configured, `send-notification` deliberately leaves outbox rows `pending` and returns `skipped` (in-app notifications still work). Configure Resend to drain them.
* Bucket `file_size_limit` is 5 MiB from migration 0003; raising `max_upload_size_bytes` in Settings above 5 MiB also requires raising the bucket limit.
* The `dist/` folder is a local build artifact and is git-ignored.
