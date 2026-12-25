/**
 * Shared helpers for database integration tests.
 *
 * Every test file gets its own scratch database (created on the local
 * PostgreSQL instance), applies the Supabase shim + all migrations, then seeds
 * a small but complete college world. User-level actions are executed inside a
 * transaction with `SET LOCAL ROLE authenticated` and the JWT `sub` claim set,
 * mirroring how PostgREST runs a request.
 */
import pg from 'pg';
import { applyAll, recreateDatabase, withDatabase, adminUrl } from '../../scripts/db/reset';

export type Db = pg.Client;

export async function createTestDb(name: string): Promise<{ client: Db; url: string }> {
  const url = await recreateDatabase(name);
  await applyAll(url);
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  return { client, url };
}

export async function openClient(url?: string): Promise<Db> {
  const client = new pg.Client({ connectionString: url ?? adminUrl() });
  await client.connect();
  return client;
}

/** Run `fn` as an authenticated (or anon) user inside its own transaction. */
export async function asUser<T>(
  client: Db,
  userId: string | null,
  fn: () => Promise<T>,
  role: 'authenticated' | 'anon' | 'service_role' = 'authenticated',
): Promise<T> {
  await client.query('begin');
  try {
    await client.query(`set local role ${role}`);
    if (userId) {
      await client.query(`select set_config('request.jwt.claim.sub', $1, true)`, [userId]);
      await client.query(`select set_config('request.jwt.claim.role', $1, true)`, [role]);
    } else {
      await client.query(`select set_config('request.jwt.claim.sub', '', true)`);
    }
    const result = await fn();
    await client.query('commit');
    return result;
  } catch (err) {
    await client.query('rollback');
    throw err;
  }
}

/** Like asUser, but when `fn` runs as a user, nested calls can use savepoints. */
export async function expectError(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
  throw new Error('Expected the operation to fail, but it succeeded');
}

export interface UserSpec {
  key: string;
  email: string;
  full_name: string;
  account_type: 'student' | 'staff';
  department_id: string;
  section_id?: string | null;
  roll_number?: string | null;
  staff_id?: string | null;
  confirmed?: boolean;
}

export interface World {
  departments: { cse: string; ece: string };
  academicYear: { id: string; start: string; end: string };
  sections: { cseA: string; cseB: string; eceA: string };
  users: Record<string, { id: string; email: string; department_id: string }>;
  permissionTypes: Record<string, string>;
  policies: Record<string, { threshold: number; escalation: boolean; treatment: string }>;
}

export async function createUser(client: Db, spec: UserSpec): Promise<{ id: string }> {
  const confirmed = spec.confirmed ?? true;
  await client.query(
    `insert into public.roster_entries (email, full_name, account_type, roll_number, staff_id, department_id, section_id)
     values ($1, $2, $3, $4, $5, $6, $7)`,
    [
      spec.email.toLowerCase(),
      spec.full_name,
      spec.account_type,
      spec.roll_number ?? null,
      spec.staff_id ?? null,
      spec.department_id,
      spec.section_id ?? null,
    ],
  );
  const res = await client.query<{ id: string }>(
    `insert into auth.users (email, email_confirmed_at) values ($1, $2) returning id`,
    [spec.email.toLowerCase(), confirmed ? new Date().toISOString() : null],
  );
  return res.rows[0];
}

export async function grantRole(
  client: Db,
  userId: string,
  role: string,
  departmentId: string | null = null,
  permissionTypeId: string | null = null,
): Promise<void> {
  await client.query(
    `insert into public.role_assignments (user_id, role, department_id, permission_type_id) values ($1, $2, $3, $4)`,
    [userId, role, departmentId, permissionTypeId],
  );
}

export async function confirmEmail(client: Db, userId: string): Promise<void> {
  await client.query(`update auth.users set email_confirmed_at = now() where id = $1`, [userId]);
}

/** Seed a complete test world: 2 departments, sections, staff and students. */
export async function seedWorld(client: Db): Promise<World> {
  const dept = async (name: string, code: string) =>
    (await client.query<{ id: string }>(`insert into public.departments (name, code) values ($1, $2) returning id`, [name, code])).rows[0].id;
  const cse = await dept('Computer Science and Engineering', 'CSE');
  const ece = await dept('Electronics and Communication Engineering', 'ECE');

  const ay = (
    await client.query<{ id: string }>(
      `insert into public.academic_years (name, start_date, end_date, is_current) values ('2026-27', '2026-07-01', '2027-06-30', true) returning id`,
    )
  ).rows[0].id;

  const section = async (department_id: string, year_of_study: number, name: string) =>
    (
      await client.query<{ id: string }>(
        `insert into public.sections (department_id, academic_year_id, year_of_study, name) values ($1, $2, $3, $4) returning id`,
        [department_id, ay, year_of_study, name],
      )
    ).rows[0].id;
  const cseA = await section(cse, 3, 'A');
  const cseB = await section(cse, 3, 'B');
  const eceA = await section(ece, 3, 'A');

  const types = await client.query<{ id: string; code: string }>(`select id, code from public.permission_types`);
  const permissionTypes: Record<string, string> = {};
  for (const row of types.rows) permissionTypes[row.code] = row.id;

  const policies: World['policies'] = {};
  const polRows = await client.query<{ code: string; dy_hod_threshold_hours: string; escalation_enabled: boolean; attendance_treatment: string }>(
    `select pt.code, p.dy_hod_threshold_hours, p.escalation_enabled, p.attendance_treatment
       from public.approval_policies p join public.permission_types pt on pt.id = p.permission_type_id`,
  );
  for (const row of polRows.rows) {
    policies[row.code] = {
      threshold: Number(row.dy_hod_threshold_hours),
      escalation: row.escalation_enabled,
      treatment: row.attendance_treatment,
    };
  }

  const specs: UserSpec[] = [
    { key: 'admin', email: 'admin@college.edu', full_name: 'Asha Admin', account_type: 'staff', department_id: cse, staff_id: 'STF-ADMIN' },
    { key: 'admin2', email: 'admin2@college.edu', full_name: 'Arjun Admin', account_type: 'staff', department_id: cse, staff_id: 'STF-ADMIN2' },
    { key: 'coord_cse', email: 'coord.cse@college.edu', full_name: 'Chitra Coordinator', account_type: 'staff', department_id: cse, staff_id: 'STF-C1' },
    { key: 'coord_workshop', email: 'coord.workshop@college.edu', full_name: 'Waman WorkshopCoord', account_type: 'staff', department_id: cse, staff_id: 'STF-C2' },
    { key: 'coord_ece', email: 'coord.ece@college.edu', full_name: 'Esha Coordinator', account_type: 'staff', department_id: ece, staff_id: 'STF-C3' },
    { key: 'dyhod_cse', email: 'dyhod.cse@college.edu', full_name: 'Dinesh DyHod', account_type: 'staff', department_id: cse, staff_id: 'STF-D1' },
    { key: 'dyhod_ece', email: 'dyhod.ece@college.edu', full_name: 'Deepa DyHod', account_type: 'staff', department_id: ece, staff_id: 'STF-D2' },
    { key: 'faculty_a', email: 'faculty.a@college.edu', full_name: 'Farah FacultyA', account_type: 'staff', department_id: cse, staff_id: 'STF-F1' },
    { key: 'faculty_b', email: 'faculty.b@college.edu', full_name: 'Firoz FacultyB', account_type: 'staff', department_id: cse, staff_id: 'STF-F2' },
    { key: 'faculty_c', email: 'faculty.c@college.edu', full_name: 'Fiza FacultyC', account_type: 'staff', department_id: cse, staff_id: 'STF-F3' },
    { key: 'faculty_ece', email: 'faculty.ece@college.edu', full_name: 'Faisal FacultyEce', account_type: 'staff', department_id: ece, staff_id: 'STF-F4' },
    { key: 'student_a', email: 'student.a@college.edu', full_name: 'Aarav StudentA', account_type: 'student', department_id: cse, section_id: cseA, roll_number: 'CSE-301' },
    { key: 'student_b', email: 'student.b@college.edu', full_name: 'Bhavya StudentB', account_type: 'student', department_id: cse, section_id: cseA, roll_number: 'CSE-302' },
    { key: 'student_c', email: 'student.c@college.edu', full_name: 'Chirag StudentC', account_type: 'student', department_id: cse, section_id: cseB, roll_number: 'CSE-303' },
    { key: 'student_ece', email: 'student.ece@college.edu', full_name: 'Diya StudentEce', account_type: 'student', department_id: ece, section_id: eceA, roll_number: 'ECE-301' },
  ];

  const users: World['users'] = {};
  for (const spec of specs) {
    const u = await createUser(client, spec);
    users[spec.key] = { id: u.id, email: spec.email, department_id: spec.department_id };
  }

  await grantRole(client, users.admin.id, 'super_admin');
  await grantRole(client, users.admin2.id, 'super_admin');
  await grantRole(client, users.coord_cse.id, 'coordinator', cse, null);
  await grantRole(client, users.coord_workshop.id, 'coordinator', cse, permissionTypes.workshop);
  await grantRole(client, users.coord_ece.id, 'coordinator', ece, null);
  await grantRole(client, users.dyhod_cse.id, 'dy_hod', cse, null);
  await grantRole(client, users.dyhod_ece.id, 'dy_hod', ece, null);

  return {
    departments: { cse, ece },
    academicYear: { id: ay, start: '2026-07-01', end: '2027-06-30' },
    sections: { cseA, cseB, eceA },
    users,
    permissionTypes,
    policies,
  };
}

/** Build a request payload accepted by save_permission_draft / submit. */
export function requestPayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    title: 'National Hackathon 2027',
    reason: 'Participating in the national level hackathon to build a project and represent the college.',
    organizer: 'TechFest Foundation',
    event_name: 'National Hackathon 2027',
    event_url: 'https://techfest.example.org/hackathon',
    venue: 'Bengaluru',
    event_start_date: '2027-01-10',
    event_end_date: '2027-01-12',
    permission_start: '2027-01-10T09:00:00+05:30',
    permission_end: '2027-01-10T17:00:00+05:30',
    custom_fields: {
      registration_url: 'https://techfest.example.org/register/123',
      team_name: 'Team Byte',
      travel_requirements: 'Train tickets booked',
    },
    ...overrides,
  };
}

export async function createDraft(client: Db, studentId: string, typeId: string, payload: Record<string, unknown>): Promise<string> {
  const res = await asUser(client, studentId, () =>
    client.query<{ id: string }>(`select id from public.save_permission_draft($1::jsonb)`, [JSON.stringify({ permission_type_id: typeId, ...payload })]),
  );
  return res.rows[0].id;
}

export async function submitRequest(client: Db, studentId: string, requestId: string): Promise<void> {
  await asUser(client, studentId, () => client.query(`select public.submit_permission_request($1)`, [requestId]));
}

export async function decide(
  client: Db,
  userId: string,
  requestId: string,
  decision: 'approved' | 'rejected',
  remarks: string | null = null,
): Promise<{ status: string; requires_dy_hod: boolean; current_step: number }> {
  const res = await asUser(client, userId, () =>
    client.query(`select * from public.decide_permission_request($1, $2, $3)`, [requestId, decision, remarks]),
  );
  return res.rows[0];
}

export async function getRequest(client: Db, requestId: string): Promise<Record<string, any>> {
  const res = await client.query(`select * from public.permission_requests where id = $1`, [requestId]);
  return res.rows[0];
}

/** Register a stored evidence row directly (as the analyze-evidence worker would). */
export async function addStoredEvidence(
  client: Db,
  requestId: string,
  studentId: string,
  opts: { path?: string; mime?: string; size?: number; aiStatus?: string } = {},
): Promise<string> {
  const path = opts.path ?? `${studentId}/${requestId}/${Math.random().toString(36).slice(2)}.png`;
  const res = await client.query<{ id: string }>(
    `insert into public.request_evidence (request_id, student_id, storage_path, original_filename, declared_mime_type, detected_mime_type, size_bytes, upload_status, ai_status)
     values ($1, $2, $3, 'evidence.png', $4, $4, $5, 'stored', $6) returning id`,
    [requestId, studentId, path, opts.mime ?? 'image/png', opts.size ?? 12345, opts.aiStatus ?? 'completed'],
  );
  return res.rows[0].id;
}

/** Full happy-path: create draft, attach evidence, submit. Returns request id. */
export async function createSubmittedRequest(
  client: Db,
  studentId: string,
  typeId: string,
  payload: Record<string, unknown>,
  evidence = true,
): Promise<string> {
  const id = await createDraft(client, studentId, typeId, payload);
  if (evidence) await addStoredEvidence(client, id, studentId);
  await submitRequest(client, studentId, id);
  return id;
}

export { withDatabase };

// ---------------------------------------------------------------------------
// Timetable helpers
// ---------------------------------------------------------------------------
export async function createOffering(
  client: Db,
  spec: {
    code: string;
    title?: string;
    departmentId: string;
    sectionId: string;
    academicYearId: string;
    facultyId: string;
    semester?: number;
  },
): Promise<{ offeringId: string; courseId: string }> {
  const course = (
    await client.query<{ id: string }>(
      `insert into public.courses (department_id, code, title) values ($1, $2, $3) returning id`,
      [spec.departmentId, spec.code, spec.title ?? `${spec.code} Course`],
    )
  ).rows[0].id;
  const offering = (
    await client.query<{ id: string }>(
      `insert into public.course_offerings (course_id, academic_year_id, section_id, department_id, year_of_study, semester)
       values ($1, $2, $3, $4, 1, $5) returning id`,
      [course, spec.academicYearId, spec.sectionId, spec.departmentId, spec.semester ?? 5],
    )
  ).rows[0].id;
  await client.query(
    `insert into public.faculty_course_assignments (offering_id, faculty_id, is_primary) values ($1, $2, true)`,
    [offering, spec.facultyId],
  );
  return { offeringId: offering, courseId: course };
}

export async function addTimetableSlot(
  client: Db,
  offeringId: string,
  facultyId: string,
  slot: { dayOfWeek?: number; periodNumber?: number; startTime?: string; endTime?: string; room?: string; validFrom?: string; validTo?: string },
): Promise<string> {
  const res = await client.query<{ id: string }>(
    `insert into public.timetable_slots (offering_id, day_of_week, period_number, start_time, end_time, room, faculty_id, valid_from, valid_to)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id`,
    [
      offeringId,
      slot.dayOfWeek ?? 1,
      slot.periodNumber ?? 1,
      slot.startTime ?? '09:00',
      slot.endTime ?? '10:00',
      slot.room ?? 'LH-101',
      facultyId,
      slot.validFrom ?? null,
      slot.validTo ?? null,
    ],
  );
  return res.rows[0].id;
}

export async function enrollStudent(client: Db, offeringId: string, studentId: string): Promise<void> {
  await client.query(`insert into public.course_enrollments (offering_id, student_id) values ($1, $2)`, [offeringId, studentId]);
}

export async function createSession(
  client: Db,
  spec: {
    offeringId: string;
    facultyId: string;
    sessionDate: string;
    periodNumber?: number;
    startTime: string;
    endTime: string;
    room?: string;
    substituteFacultyId?: string | null;
  },
): Promise<string> {
  const res = await client.query<{ id: string }>(
    `insert into public.class_sessions (offering_id, session_date, period_number, start_time, end_time, faculty_id, substitute_faculty_id, room)
     values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`,
    [
      spec.offeringId,
      spec.sessionDate,
      spec.periodNumber ?? 1,
      spec.startTime,
      spec.endTime,
      spec.facultyId,
      spec.substituteFacultyId ?? null,
      spec.room ?? 'LH-101',
    ],
  );
  return res.rows[0].id;
}
