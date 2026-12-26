# Build Status

Last updated: 2026-12-26

This file records what has been built and **actually verified**, both locally and on the live deployment. See `README.md` for usage and `docs/DEPLOYMENT.md` for production setup.

## Live deployment (2026-12-26)

* **Backend:** Supabase project `qrrgxqtsoeaqpiklnrvq` — https://qrrgxqtsoeaqpiklnrvq.supabase.co (dashboard: https://supabase.com/dashboard/project/qrrgxqtsoeaqpiklnrvq)
* **Frontend:** Vercel production — https://permission-portal-coral.vercel.app
* **Migrations:** all 9 migrations applied remotely (`20261225000100` … `20261226000200_roll_number_range.sql`).
* **Edge Functions deployed:** `register-account`, `create-upload-url`, `analyze-evidence`, `get-evidence-url`, `process-evidence-deletions`, `send-notification` (`register-account` + workers have `verify_jwt = false`; user functions require JWT).
* **Portal-ID identity:** students sign in with roll numbers like `25B11CS000`; staff with a 1-4 digit employee ID. Login derives the internal Auth email `<id>@portal.internal`; no user-facing email/SMTP is required. Default password `aditya@1234` is prefilled on registration and changeable from My profile.
* **Admin bootstrap:** the bootstrap admin account was registered through the live `register-account` Edge Function, confirmed, signed in successfully, and granted `super_admin` via `bootstrap_super_admin`. The live staff roster was normalized to unpadded IDs `1`–`9999`; the admin is employee ID `1` (`1@portal.internal`). `get_my_context` returned `is_super_admin: true`, roles `faculty` + `super_admin`.
* **Cron + Vault:** pg_cron jobs active (`permission-portal-process-evidence-deletions` every 5 min, `permission-portal-send-notifications` every minute). Vault secrets `project_url` and `permission_portal_cron_secret` created; `CRON_SECRET` rotated on the functions to match. Both worker functions returned HTTP 200 with the cron secret; `invoke_edge_function('process-evidence-deletions')` queued a pg_net request successfully.
* **Optional integrations:** `AI_PROVIDER=none` and `EMAIL_PROVIDER=none` (in-app notifications work; email outbox stays pending/skipped until Resend keys are configured; AI analysis is disabled until OpenAI/Gemini keys are configured).

## Verification summary

| Check | Command | Result |
| --- | --- | --- |
| TypeScript (strict, project refs) | `npm run typecheck` | ✅ 0 errors |
| ESLint | `npm run lint` | ✅ 0 errors, 18 warnings (non-blocking) |
| Production build | `npm run build` | ✅ built (JS ~729 kB / ~213 kB gzip, CSS ~44 kB / ~8.6 kB gzip) |
| Unit tests | `npm run test:unit` | ✅ 10 files, 76 tests passed |
| Database integration tests | `npm run test:db` | ✅ 8 files, 93 tests passed (local PostgreSQL 18.3 on 55432) |
| Live Supabase DB migrations | `supabase db push --remote` | ✅ 9/9 applied |
| Live Edge Functions (Deno) | deployed via CLI | ✅ 6 deployed; `register-account`, `send-notification`, `process-evidence-deletions` exercised live; upload/analyze/get-url require a student/evidence session for end-to-end QA |
| Live Auth registration/sign-in | curl + `get_my_context` | ✅ portal-ID admin account created, signed in, verified super admin |
| Live pg_cron / Vault / pg_net | `cron.job`, `invoke_edge_function` | ✅ schedules active and invocation queued |
| Vercel production | `vercel --prod` | ✅ deployed at https://permission-portal-coral.vercel.app |
| Live AI provider call | — | ❌ Not run (no provider key; adapter tested with mocked fetch) |
| Live Resend delivery | — | ❌ Not run (no provider key; adapter tested with mocked fetch) |
| Browser E2E flow | — | ❌ Not run (static checks + live API smoke tests only) |

## Environment constraints

* No local Docker daemon or Deno binary; migrations/RLS/RPCs are tested against a real local **PostgreSQL 18.3** server using the test-only shim `supabase/tests/shim.sql` (`auth.users`, `auth.uid()`, `storage.buckets/objects`, roles `anon/authenticated/service_role`).
* Edge Function pure modules are unit-tested with mocked fetch/storage/DB; live deployment uses the hosted Deno runtime.
* Browser-level manual QA of every page and role flow is still recommended against the live deployment.

## Phase-by-phase status

### Phase 1 — Database foundation ✅
* `20261225000100_foundation.sql`: enums, 26 tables, constraints, indexes, updated_at and append-only triggers.
* `20261225000200_functions.sql`: identity/scope helpers, workflow RPCs, evidence RPCs, attendance/session RPCs, admin RPCs, `get_my_context`, `get_public_settings`, `mark_notification_read`, eligibility check, bootstrap functions, audit triggers.
* `20261225000300_rls_storage.sql`: RLS on every public table, grants, policies, private `permission-evidence` bucket + upload policy, function privileges.
* `20261225000400_views.sql`: `faculty_permission_visibility` (security_invoker, interval overlap with effective teacher).
* `20261225000500_seed.sql`: 11 settings, 9 permission categories, dynamic fields, default approval policies (all `notify_only`).
* `20261225000600_realtime_cron.sql`: Realtime publication, `invoke_edge_function` with Vault/pg_net, pg_cron schedules.
* `20261225000700_worker_rpcs.sql`: service-role worker RPCs (evidence stored/invalid, notification claim/complete/fail, deletion claim/complete/fail).
* `20261226000100_portal_id_identity.sql`: portal-ID helpers, `check_portal_id_eligibility` public RPC, roll-number/employee-ID onboarding trigger, derived `@portal.internal` identifiers, roster import validation + derived emails, unique roll/staff indexes, bootstrap functions updated for employee IDs, default admin migrated to `0001`.
* `20261226000200_roll_number_range.sql`: extends roll-number validation with the literal `25B11CSA0`–`25B11CSA99` range.
* **Live roster:** 11,099 entries seeded — students `25B11CS000`–`25B11CS999` + `25B11CSA0`–`25B11CSA99` (placeholder names, section `CSE-2A`), staff `1`–`9999` (unpadded, admin is `1`); `25B11CS893` (Yusuf John) registered and claimed. Fixed Edge Function CORS preflight by allowing `x-application-name` and removing the global custom header from the Supabase client.

### Phase 2 — Database tests ✅
`npm run test:db` → **8 files / 93 tests passed**:
* `portal_identity.test.ts` (5) — eligibility by roll/employee ID, format validation, student/staff portal onboarding, internal email derivation, metadata mismatch, invalid/unknown/inactive rejection, duplicate claim protection.
* `workflow.test.ts` (13) — draft/submit/edit locks/threshold escalation/non-escalation/rejection remarks/withdraw/admin override/notifications/policy snapshot.
* `onboarding.test.ts` (13) — legacy email path, bootstrap, roster eligibility, claimed entries, staff/student roles, deactivation, role grant/revoke, portal-ID roster import, new bootstrap flow.
* `security.test.ts` (25) — table grant/RLS restrictions, role/scope checks, cross-department and cross-category isolation, draft privacy, faculty privacy, audit immutability, no self-escalation, active/verified checks.
* `evidence.test.ts` (14) — upload authorisation, limits, MIME checks, paths, stored/invalid marking, signed access authorisation, deletion queues, completion/failure/retry, audit scrub.
* `attendance.test.ts` (10) — treatment restrictions, faculty-of-session check, session overlap, cancellation, unique per session, approval vs attendance separation.
* `timetable.test.ts` (8) — sessions generation, cancellation/substitution, faculty visibility interval overlap with effective teacher, reassignment.
* `workers.test.ts` (5) — worker evidence stored/invalid RPCs, notification claim/complete/fail backoff, privilege checks.

### Phase 3 — Frontend ✅
* Config/infra: `vite.config.ts`, `tsconfig*.json`, `eslint.config.js`, `vercel.json`, `index.html`, `.env.example`, `src/index.css`, generated DB types, `src/lib/identity.ts`.
* Auth: `AuthProvider`/`useAuth` with `get_my_context`; Login and Register are roll-number / employee-ID based via internal `@portal.internal` identifiers; Register calls the public `register-account` Edge Function, prefills default password `aditya@1234`, and signs the user in. Change password is in **My profile**. Legacy email verification/reset pages were removed.
* Student, review, faculty and admin pages as previously listed (12 admin pages including catalogue/fields/policies, roster single + CSV with ID formats, users/roles, academics, courses/offerings/timetable, evidence deletion jobs, notifications, attendance records, audit log, settings).
* UI shows roll numbers / employee IDs instead of emails where identity is displayed.

### Phase 4 — Edge Functions ✅
* `supabase/config.toml` pins `verify_jwt` per function.
* `_shared/`: `http.ts`, `worker-auth.ts`, `portal-identity.ts`, `file-validation.ts`, `ai.ts`, `email-templates.ts`, `resend.ts`, `evidence-analysis.ts`, `deletion-processor.ts`, `notification-processor.ts`, `supabase.ts`.
* Entrypoints: `register-account`, `create-upload-url`, `analyze-evidence`, `get-evidence-url`, `process-evidence-deletions`, `send-notification`.
* Unit tests (`tests/unit/`, 10 files / 76 tests): portal identity, timezone/format helpers, magic-byte validation/hash/base64, AI adapters/normalisation, email templates/escaping, worker auth constant-time checks, evidence analysis orchestration, deletion processor, notification processor, Resend adapter.

### Phase 5 — Documentation ✅
* `README.md`, `BUILD_STATUS.md`, `docs/DEPLOYMENT.md`, `docs/ARCHITECTURE.md`, `docs/SECURITY.md`, `.env.example`.

## Known notes / remaining optional work

1. **Browser QA:** manually walk through admin, coordinator, deputy HOD, faculty and student flows in the deployed Vercel app against the live Supabase project.
2. **AI provider:** set `AI_PROVIDER=openai` or `gemini` plus the matching key/model secret to enable advisory evidence analysis.
3. **Email delivery:** in-app notifications work now. To also send email, set `EMAIL_PROVIDER=resend`, `RESEND_API_KEY`, verified `EMAIL_FROM`, and configure recipients' emails; portal-ID accounts currently have internal `@portal.internal` addresses, so email delivery would need an explicit contact-email model if required.
4. **Default password:** registration prefills `aditya@1234` as requested; users should change it from My profile. Admin password resets are not automated — a super admin can re-provision via SQL/Admin API if needed.
5. **Storage bucket limit:** bucket `file_size_limit` is 5 MiB; raising `max_upload_size_bytes` in Settings above 5 MiB also requires raising the bucket limit.
6. **ESLint warnings:** 18 non-blocking warnings (17 hooks dependency warnings, 1 React Hook Form compiler note); 0 errors.
