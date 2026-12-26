# College Permission & Attendance Management System

A production-oriented permission portal for colleges: students request permission for hackathons, internships, workshops, events, personal/medical leave and other activities; coordinators and (for longer requests) Deputy HoDs decide through a fixed, audited workflow; faculty see only the approved permissions that overlap their own classes and record attendance outcomes separately; super admins manage the catalogue, roster, timetable and monitoring.

Built with **React + TypeScript + Vite + Tailwind CSS v4 + TanStack Query + React Hook Form + Zod** on the frontend and **Supabase (PostgreSQL, Auth, Storage, Edge Functions, Realtime, pg_cron/pg_net)** on the backend.

> **Status:** database schema, RLS, workflow RPCs, 93 database integration tests, 74 unit tests, the frontend (auth, student, review, faculty and admin areas) and six Edge Function entrypoints are implemented and pass `typecheck`, `lint`, `build` and local PostgreSQL tests. The Supabase backend (migrations, functions, portal-ID registration, admin bootstrap, Vault/cron workers) and Vercel frontend are deployed and live; see [BUILD_STATUS.md](./BUILD_STATUS.md) for verified checks and remaining optional integrations (AI provider / Resend keys).

---

## Features

### Roles (enforced by Postgres RLS + SECURITY DEFINER RPCs, never frontend-only)

| Role | Capabilities |
| --- | --- |
| **Student** | Create/edit drafts, submit, upload up to the category limit of evidence files, withdraw, track decisions and attendance outcomes. |
| **Faculty** | Privacy-limited view of **approved** permissions overlapping their own class sessions (`faculty_permission_visibility` view): category, dates, treatment, student/course/session — no reason, evidence, AI findings or reports. Records attendance outcome per affected session when the category allows it. |
| **Coordinator** | Reviews requests in their department (optionally scoped to assigned permission types), approves or rejects with mandatory rejection remarks. |
| **Deputy HOD** | Reviews requests escalated after coordinator approval when requested duration exceeds the category threshold (or when escalation is enabled). |
| **Super Admin** | Full visibility; administers categories/fields/policies, settings, roster (single + CSV import), users/roles, academics, courses/offerings/enrolments/faculty assignments/timetable, sessions, evidence deletion jobs, notification outbox, attendance records and audit log; can override decisions with a recorded reason. |

### Identity & registration (roll number / employee ID, no user-facing email)

* **Students** register and sign in with their roll number in the `25B11<DEPT><NNN>` format (for example `25B11CS000`); the literal range `25B11CSA0`–`25B11CSA99` is also accepted.
* **Employees/staff** use a 1-4 digit employee ID (for example `101`).
* The default password for new accounts is `aditya@1234` (prefilled at registration and changeable from **My profile**).
* Registration is restricted to active, unclaimed roster entries. The public `register-account` Edge Function validates the ID through `check_portal_id_eligibility` and creates a confirmed Auth user; the database trigger `app.handle_new_user` is the authority for profile creation, base role assignment and roster claims.
* Supabase Auth uses a deterministic internal identifier (`<id>@portal.internal`) only behind the scenes — users never need an email address, verification link or password-reset email. Admin/coordinator/Deputy HoD roles are never self-assigned.

### Workflow

```
draft ──submit──▶ awaiting_coordinator ──approve──▶ [duration > threshold && escalation_enabled]
                          │                                ├── yes ──▶ awaiting_dy_hod ──approve──▶ approved
                          │                                └── no ─────────────────────────────────▶ approved
                          ├──reject (remarks required)──▶ rejected
                          └──withdraw───────────────────▶ withdrawn
awaiting_dy_hod ──reject (remarks required)──▶ rejected
                  └──withdraw (allowed before final decision)──▶ withdrawn
```

* Transitions are transactional, lock rows (`FOR UPDATE`), validate the user's role/scope and the pending step, and write an append-only `request_events` audit row.
* The approval policy (thresholds, escalation flag, attendance treatment) is snapshotted at submission, so later admin edits never change an in-flight request.
* Stages are never silently skipped; AI pre-checks never auto-reject; approval never auto-marks OD attendance.
* Rejection remarks are mandatory (minimum 3 characters; validated in DB and UI).

### Evidence pipeline

1. `authorize_evidence_upload` RPC authorises the upload, enforces category/global file limits and MIME/size limits, and reserves a private random path `{studentId}/{requestId}/{uuid}.{ext}` in the private `permission-evidence` bucket.
2. `create-upload-url` Edge Function (user JWT; owner + pending check) returns a short-lived signed upload token for that server-chosen path.
3. Browser uploads directly to Storage via `uploadToSignedUrl`.
4. `analyze-evidence` Edge Function downloads the object with the service role, then runs three layers:
   * **Layer 1 (deterministic):** magic-byte validation (JPEG/PNG/WebP/PDF), size/declared-type checks, SHA-256; mismatches mark the row `invalid` and queue cleanup.
   * **Layer 2 (replaceable advisory AI adapter):** OpenAI (vision chat / PDF Responses API) or Gemini via server-side keys, disabled when `AI_PROVIDER=none`, the key is missing or `ai_analysis_enabled=false`.
   * **Layer 3 (normalisation/cross-check):** compares extracted document details with the request, always framed as advisory; stores `evidence_reviews` (`completed` / `inconclusive` / `failed`). Provider errors never invalidate an upload.
5. `get-evidence-url` Edge Function calls the user-scoped `get_evidence_access` RPC and mints a ~120-second signed download URL. No public URLs, no storage `SELECT` policy for clients.
6. Lifecycle deletion: final approval queues deletion **immediately**; rejected/withdrawn requests queue deletion after the configured retention window; student removals and abandoned uploads are queued too. `process-evidence-deletions` (cron, every 5 minutes) removes the object and records audit events; failures retry with exponential backoff and notify super admins when exhausted. File metadata/audit are retained (filename, hash and path are scrubbed on deletion).

### Attendance treatment (separate from approval)

Configured per category in `approval_policies.attendance_treatment`:

| Treatment | Allowed outcomes | Default |
| --- | --- | --- |
| `notify_only` | none (faculty only see the notification) | ✔ for all seeded categories |
| `od_eligible` | `od_marked`, `not_accepted` | |
| `excused_absence` | `excused_absence`, `not_accepted` | |

Outcomes are recorded per affected class session by the effective teacher (`coalesce(substitute_faculty_id, faculty_id)`), validated again in the DB.

### Notifications

* Decisions and worker events enqueue rows into the transactional outbox in the same transaction — email delivery can never roll back a decision.
* In-app notifications are visible immediately (RLS-scoped, Realtime invalidates the list); unread state is tracked per row.
* `send-notification` Edge Function (cron, every minute) claims due rows, renders HTML + plain-text emails (`_shared/email-templates.ts`) and sends through a replaceable email adapter (Resend reference implementation). Failures retry with backoff up to `max_attempts`, then remain visible in Admin → Notifications for retry. If no provider is configured the worker leaves rows pending and reports `skipped`.

### Dynamic catalogue & settings

* 9 seeded categories (`hackathon`, `internship`, `workshop`, `industrial_visit`, `sports_event`, `cultural_event`, `personal`, `medical`, `other`) with per-category dynamic fields rendered by the request form and validated server-side.
* Per-category approval policy: coordinator required, escalation flag, Deputy HoD threshold hours, attendance treatment.
* 11 editable settings: college name/timezone, legacy email domains, allowed evidence MIME types, max upload size, max files per request, max duration, AI analysis toggle, rejected/withdrawn evidence retention days, allow-edit-while-pending.

### Timetable, sessions & faculty visibility

* Admin manages departments, academic years, sections, holidays, courses, offerings, enrolments, faculty assignments (with reassignment history), weekly timetable slots and generated class sessions (holidays skipped, timezone-aware). Sessions can be cancelled or given a substitute faculty member.
* `faculty_permission_visibility` exposes only approved requests whose interval overlaps a session taught by the effective faculty (`permission_start < session_end AND permission_end > session_start`).

---

## Tech stack

* **Frontend:** React 19, TypeScript 6, Vite 8, Tailwind CSS v4 (`@tailwindcss/vite`), Radix Dialog, React Router 7, TanStack Query 5, React Hook Form 7, Zod 4, Lucide icons, Sonner toasts.
* **Backend:** PostgreSQL (Supabase), Row Level Security, SECURITY DEFINER RPCs, private Storage bucket + policies, Edge Functions (Deno), Realtime, pg_cron + pg_net + Vault.
* **Tests:** Vitest for unit tests (pure shared modules, timezone/format helpers) and database integration tests that run every migration against a scratch PostgreSQL database with a Supabase auth/storage/role shim.

## Repository layout

```
src/
  App.tsx                 routes (public auth + authenticated shell + role guards)
  components/             UI primitives, badges, evidence preview, AI review card, review dialog, layout
  context/auth.tsx        session + profile + roles context
  hooks/                  public settings, realtime invalidation, click-outside
  lib/                    supabase client, generated DB types, typed API wrappers, formatting, utilities
  pages/                  auth, student, requests, review, faculty, admin (12 pages), shared
supabase/
  config.toml             function verify_jwt settings
  migrations/             9 ordered SQL migrations (foundation → portal-ID identity → extra roll-number range)
  tests/shim.sql          test-only Supabase shim (auth/storage/roles) — never applied in production
  functions/
    _shared/              http, worker auth, portal identity, magic-byte validation, AI adapter,
                          email templates, Resend adapter, pure processors for analysis/deletion/notifications
    register-account/     public self-registration by roll number / employee ID
    create-upload-url/    signed upload URL for an authorised pending upload
    analyze-evidence/     content validation + storage mark + advisory AI review
    get-evidence-url/     authorisation-checked short-lived download URL
    process-evidence-deletions/  cron worker for private evidence deletion
    send-notification/    cron worker for the email outbox
tests/
  unit/                   74 unit tests (10 files)
  db/                     93 portal-ID, onboarding, workflow, security, evidence,
                          attendance, timetable and worker integration tests (8 files)
scripts/db/reset.ts       rebuild a local dev/test database
docs/                     DEPLOYMENT.md, ARCHITECTURE.md, SECURITY.md
```

## Quick start (frontend)

```bash
cd "permission portal"
npm install
cp .env.example .env.local     # set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY
npm run dev
```

Without valid Supabase variables the app shows a configuration checklist screen instead of crashing. Only the **public anon key** belongs in `VITE_*` variables — never the service-role key or provider keys.

For a full backend setup (migrations, functions, secrets, bootstrap, cron, Vercel) follow [docs/DEPLOYMENT.md](./docs/DEPLOYMENT.md).

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Vite dev server |
| `npm run build` | `tsc -b && vite build` |
| `npm run typecheck` | TypeScript project references check |
| `npm run lint` | ESLint (0 errors required; warnings are tracked in BUILD_STATUS.md) |
| `npm run test` | All Vitest tests (unit + DB) |
| `npm run test:unit` | Unit tests only (no database needed) |
| `npm run test:db` | Database integration tests — requires PostgreSQL reachable at `DATABASE_URL` (default `postgres://postgres@127.0.0.1:55432/postgres`) |
| `npm run db:reset` | Recreate the local dev DB from `supabase/tests/shim.sql` + all migrations (pass a database name: `npm run db:reset -- permission_portal_dev`) |

### Running the database tests locally

The DB tests expect a PostgreSQL server where the connecting user can create/drop databases (defaults to `postgres://postgres@127.0.0.1:55432/postgres`, override with `DATABASE_URL`). Each test file recreates its own `pp_test_*` database, applies `supabase/tests/shim.sql` (auth.users, auth.uid(), storage schema, roles) and then every migration in `supabase/migrations/` in order, executing API calls as `SET LOCAL ROLE authenticated` with the JWT `sub` claim.

```bash
DATABASE_URL=postgres://postgres@127.0.0.1:55432/postgres npm run test:db
```

The shim is **test-only**; on a real Supabase project the platform already provides `auth`, `storage`, `anon/authenticated/service_role` and `supabase_realtime`.

## Further documentation

* [docs/DEPLOYMENT.md](./docs/DEPLOYMENT.md) — Supabase project setup, migrations, function deployment/secrets, Vault + cron, bootstrap, Auth/SMTP, Vercel, verification checklist.
* [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) — data model, state machine, RPC catalogue, evidence/AI/notification pipelines, frontend structure.
* [docs/SECURITY.md](./docs/SECURITY.md) — security model, controls, privacy rules and remaining hardening items.
* [BUILD_STATUS.md](./BUILD_STATUS.md) — what has been verified, what has not, and known limitations.
