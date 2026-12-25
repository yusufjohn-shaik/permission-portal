import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addStoredEvidence,
  addTimetableSlot,
  asUser,
  createDraft,
  createOffering,
  createSession,
  createSubmittedRequest,
  createTestDb,
  decide,
  enrollStudent,
  expectError,
  requestPayload,
  seedWorld,
  submitRequest,
  type Db,
  type World,
} from './helpers';

let client: Db;
let world: World;

let offeringId: string;
let s1: string; // Jan 11 09:00-10:00, faculty_a
let s2: string; // Jan 12 09:00-10:00, faculty_a
let s3: string; // Jan 13 09:00-10:00, faculty_a with substitute faculty_c
let s5Cancelled: string; // cancelled session

let odReq: string; // student_a hackathon, Jan 11 09:00 - Jan 13 17:00 (56h), od_eligible, approved
let excusedReq: string; // student_a workshop, Jan 12 09:00-11:00, excused_absence, approved
let notifyReq: string; // student_a personal, Jan 13 09:00-13:00, notify_only, approved
let touchReq: string; // student_a workshop, Jan 12 07:00-09:00 (ends exactly at session start), approved
let pendingReq: string; // student_b hackathon, awaiting coordinator
let unenrolledReq: string; // student_c (not enrolled), hackathon long, approved

const record = (userId: string, requestId: string, sessionId: string, outcome: string, remarks: string | null = null) =>
  asUser(client, userId, () =>
    client.query(`select * from public.record_attendance_outcome($1, $2, $3::public.attendance_outcome, $4)`, [requestId, sessionId, outcome, remarks]),
  );

const events = async (requestId: string) =>
  (await client.query(`select event_type, actor_id, actor_role, metadata from public.request_events where request_id = $1 order by id`, [requestId])).rows;

beforeAll(async () => {
  const db = await createTestDb('pp_test_attendance');
  client = db.client;
  world = await seedWorld(client);

  // --- Attendance treatment policies (captured into the snapshot at submission)
  await asUser(client, world.users.admin.id, async () => {
    await client.query(`update public.approval_policies set attendance_treatment = 'od_eligible' where permission_type_id = $1`, [world.permissionTypes.hackathon]);
    await client.query(`update public.approval_policies set attendance_treatment = 'excused_absence' where permission_type_id = $1`, [world.permissionTypes.workshop]);
    await client.query(`update public.approval_policies set attendance_treatment = 'notify_only' where permission_type_id = $1`, [world.permissionTypes.personal]);
  });

  // --- Timetable: CS301 taught by faculty_a, students A and B enrolled (student_c is not)
  const offering = await createOffering(client, {
    code: 'CS301', title: 'Data Structures', departmentId: world.departments.cse, sectionId: world.sections.cseA,
    academicYearId: world.academicYear.id, facultyId: world.users.faculty_a.id,
  });
  offeringId = offering.offeringId;
  await addTimetableSlot(client, offeringId, world.users.faculty_a.id, { dayOfWeek: 1, periodNumber: 1, startTime: '09:00', endTime: '10:00' });
  await enrollStudent(client, offeringId, world.users.student_a.id);
  await enrollStudent(client, offeringId, world.users.student_b.id);

  const facultyA = world.users.faculty_a.id;
  s1 = await createSession(client, { offeringId, facultyId: facultyA, sessionDate: '2027-01-11', periodNumber: 1, startTime: '2027-01-11T09:00:00+05:30', endTime: '2027-01-11T10:00:00+05:30' });
  s2 = await createSession(client, { offeringId, facultyId: facultyA, sessionDate: '2027-01-12', periodNumber: 1, startTime: '2027-01-12T09:00:00+05:30', endTime: '2027-01-12T10:00:00+05:30' });
  s3 = await createSession(client, { offeringId, facultyId: facultyA, substituteFacultyId: world.users.faculty_c.id, sessionDate: '2027-01-13', periodNumber: 1, startTime: '2027-01-13T09:00:00+05:30', endTime: '2027-01-13T10:00:00+05:30' });
  s5Cancelled = (
    await client.query<{ id: string }>(
      `insert into public.class_sessions (offering_id, session_date, period_number, start_time, end_time, faculty_id, status, cancellation_reason)
       values ($1, '2027-01-11', 2, '2027-01-11T11:00:00+05:30', '2027-01-11T12:00:00+05:30', $2, 'cancelled', 'Faculty on leave') returning id`,
      [offeringId, facultyA],
    )
  ).rows[0].id;
  // A session for faculty_b's own class (to test faculty_b cannot record on faculty_a's sessions)
  const other = await createOffering(client, {
    code: 'CS302', title: 'Operating Systems', departmentId: world.departments.cse, sectionId: world.sections.cseA,
    academicYearId: world.academicYear.id, facultyId: world.users.faculty_b.id,
  });
  await addTimetableSlot(client, other.offeringId, world.users.faculty_b.id, { dayOfWeek: 1, periodNumber: 3, startTime: '11:00', endTime: '12:00' });
  await enrollStudent(client, other.offeringId, world.users.student_a.id);

  // --- Approved requests
  odReq = await createSubmittedRequest(
    client, world.users.student_a.id, world.permissionTypes.hackathon,
    requestPayload({ title: 'National Hackathon', reason: 'Participating in the national hackathon for three days.', permission_start: '2027-01-11T09:00:00+05:30', permission_end: '2027-01-13T17:00:00+05:30' }),
  );
  await decide(client, world.users.coord_cse.id, odReq, 'approved', 'ok');
  await decide(client, world.users.dyhod_cse.id, odReq, 'approved', 'ok');

  excusedReq = await createSubmittedRequest(
    client, world.users.student_a.id, world.permissionTypes.workshop,
    requestPayload({
      title: 'Robotics Workshop', reason: 'Attending the robotics workshop at the science centre.',
      permission_start: '2027-01-12T09:00:00+05:30', permission_end: '2027-01-12T11:00:00+05:30',
      custom_fields: { mode: 'offline', registration_confirmation: 'REG-501' },
    }),
  );
  await decide(client, world.users.coord_cse.id, excusedReq, 'approved', 'ok');

  notifyReq = await createDraft(client, world.users.student_a.id, world.permissionTypes.personal, requestPayload({
    title: 'Family Function', reason: 'Attending a family function out of town.', permission_start: '2027-01-13T09:00:00+05:30', permission_end: '2027-01-13T13:00:00+05:30', custom_fields: {},
  }));
  await submitRequest(client, world.users.student_a.id, notifyReq);
  await decide(client, world.users.coord_cse.id, notifyReq, 'approved', 'ok');

  touchReq = await createSubmittedRequest(
    client, world.users.student_a.id, world.permissionTypes.workshop,
    requestPayload({
      title: 'Early Workshop Ends At Nine', reason: 'Attending an early workshop ending right when class starts.',
      permission_start: '2027-01-12T07:00:00+05:30', permission_end: '2027-01-12T09:00:00+05:30',
      custom_fields: { mode: 'offline' },
    }),
  );
  await decide(client, world.users.coord_cse.id, touchReq, 'approved', 'ok');

  pendingReq = await createSubmittedRequest(
    client, world.users.student_b.id, world.permissionTypes.hackathon,
    requestPayload({ title: 'Pending Hackathon', reason: 'A hackathon request that is still awaiting coordinator review.' }),
  );

  // student_c is NOT enrolled in the offering, but has an approved long request overlapping s1
  unenrolledReq = await createSubmittedRequest(
    client, world.users.student_c.id, world.permissionTypes.hackathon,
    requestPayload({ title: 'Unenrolled Student Hackathon', reason: 'A long hackathon request from a student not enrolled in CS301.', permission_start: '2027-01-11T09:00:00+05:30', permission_end: '2027-01-13T17:00:00+05:30' }),
  );
  await decide(client, world.users.coord_cse.id, unenrolledReq, 'approved', 'ok');
  await decide(client, world.users.dyhod_cse.id, unenrolledReq, 'approved', 'ok');
}, 120000);

afterAll(async () => {
  await client.end();
});

describe('Attendance outcome rules', () => {
  it('captured the attendance treatment in the policy snapshot', async () => {
    const rows = (await client.query(`select id, policy_snapshot->>'attendance_treatment' as t from public.permission_requests where id = any($1::uuid[])`, [[odReq, excusedReq, notifyReq]])).rows;
    const byId = Object.fromEntries(rows.map((r) => [r.id, r.t]));
    expect(byId[odReq]).toBe('od_eligible');
    expect(byId[excusedReq]).toBe('excused_absence');
    expect(byId[notifyReq]).toBe('notify_only');
  });

  it('never allows outcomes for notify-only permissions', async () => {
    // notifyReq covers Jan 13 09:00-13:00; s3 (taught by the substitute faculty_c) is 09:00-10:00 that day
    for (const outcome of ['od_marked', 'excused_absence', 'not_accepted']) {
      const err = await expectError(record(world.users.faculty_c.id, notifyReq, s3, outcome, outcome === 'not_accepted' ? 'not accepted' : null));
      expect(err).toMatch(/notify-only/i);
    }
    const count = (await client.query(`select count(*)::int as c from public.permission_attendance_records where request_id = $1`, [notifyReq])).rows[0].c;
    expect(count).toBe(0);
  });

  it('blocks unauthorised callers and non-teaching faculty', async () => {
    const studentErr = await expectError(record(world.users.student_a.id, odReq, s1, 'od_marked'));
    expect(studentErr).toMatch(/only verified, active faculty/i);
    // staff accounts all carry the faculty role, but only the effective teacher of the session may record
    const coordErr = await expectError(record(world.users.coord_cse.id, odReq, s1, 'od_marked'));
    expect(coordErr).toMatch(/sessions you teach/i);
    const adminErr = await expectError(record(world.users.admin.id, odReq, s1, 'od_marked'));
    expect(adminErr).toMatch(/sessions you teach/i);
    const otherFaculty = await expectError(record(world.users.faculty_b.id, odReq, s1, 'od_marked'));
    expect(otherFaculty).toMatch(/sessions you teach/i);
    const nonSubstitute = await expectError(record(world.users.faculty_c.id, odReq, s1, 'od_marked'));
    expect(nonSubstitute).toMatch(/sessions you teach/i);
    const unknownSession = await expectError(record(world.users.faculty_a.id, odReq, '00000000-0000-0000-0000-000000000000', 'od_marked'));
    expect(unknownSession).toMatch(/class session not found/i);
    const unknownReq = await expectError(record(world.users.faculty_a.id, '00000000-0000-0000-0000-000000000000', s1, 'od_marked'));
    expect(unknownReq).toMatch(/permission request not found/i);
  });

  it('requires an approved overlapping permission, active enrollment and a scheduled session', async () => {
    const pendingErr = await expectError(record(world.users.faculty_a.id, pendingReq, s1, 'od_marked'));
    expect(pendingErr).toMatch(/only be recorded for approved permissions/i);

    const unenrolledErr = await expectError(record(world.users.faculty_a.id, unenrolledReq, s1, 'od_marked'));
    expect(unenrolledErr).toMatch(/not actively enrolled/i);

    // touches the session start exactly -> no overlap (strict inequality)
    const touchErr = await expectError(record(world.users.faculty_a.id, touchReq, s2, 'excused_absence'));
    expect(touchErr).toMatch(/does not overlap/i);

    // workshop request on Jan 12 does not overlap the Jan 11 session
    const noOverlapErr = await expectError(record(world.users.faculty_a.id, excusedReq, s1, 'excused_absence'));
    expect(noOverlapErr).toMatch(/does not overlap/i);

    const cancelledErr = await expectError(record(world.users.faculty_a.id, odReq, s5Cancelled, 'od_marked'));
    expect(cancelledErr).toMatch(/cancelled class session/i);

    // no records should have been created by any failed attempt
    const total = (await client.query(`select count(*)::int as c from public.permission_attendance_records`)).rows[0].c;
    expect(total).toBe(0);
  });

  it('enforces od_eligible outcomes with mandatory remarks for not_accepted and updates idempotently', async () => {
    // wrong treatment outcome
    const wrongOutcome = await expectError(record(world.users.faculty_a.id, odReq, s1, 'excused_absence'));
    expect(wrongOutcome).toMatch(/OD-eligible permissions only "od_marked" or "not_accepted"/i);

    // not_accepted requires remarks
    const noRemarks = await expectError(record(world.users.faculty_a.id, odReq, s1, 'not_accepted'));
    expect(noRemarks).toMatch(/remarks are mandatory/i);
    const blankRemarks = await expectError(record(world.users.faculty_a.id, odReq, s1, 'not_accepted', '   '));
    expect(blankRemarks).toMatch(/remarks are mandatory/i);

    // first outcome
    const first = await record(world.users.faculty_a.id, odReq, s1, 'od_marked', 'Participated in the hackathon');
    const rec = first.rows[0];
    expect(rec.outcome).toBe('od_marked');
    expect(rec.student_id).toBe(world.users.student_a.id);
    expect(rec.faculty_id).toBe(world.users.faculty_a.id);
    expect(rec.session_id).toBe(s1);
    expect(rec.remarks).toBe('Participated in the hackathon');

    // duplicate identical outcome is rejected
    const dup = await expectError(record(world.users.faculty_a.id, odReq, s1, 'od_marked'));
    expect(dup).toMatch(/already been recorded/i);
    expect((await client.query(`select count(*)::int as c from public.permission_attendance_records where request_id = $1 and session_id = $2`, [odReq, s1])).rows[0].c).toBe(1);

    // changing the outcome updates the same record
    const updated = await record(world.users.faculty_a.id, odReq, s1, 'not_accepted', 'Did not attend the event');
    expect(updated.rows[0].id).toBe(rec.id);
    expect(updated.rows[0].outcome).toBe('not_accepted');
    expect(updated.rows[0].remarks).toBe('Did not attend the event');
    const count = (await client.query(`select count(*)::int as c from public.permission_attendance_records where request_id = $1 and session_id = $2`, [odReq, s1])).rows[0].c;
    expect(count).toBe(1);

    // and back again
    const back = await record(world.users.faculty_a.id, odReq, s1, 'od_marked', null);
    expect(back.rows[0].id).toBe(rec.id);
    expect(back.rows[0].outcome).toBe('od_marked');
    expect(back.rows[0].remarks).toBeNull();

    const ev = await events(odReq);
    const recEvents = ev.filter((e) => e.event_type === 'attendance_recorded' || e.event_type === 'attendance_updated');
    expect(recEvents.map((e) => e.event_type)).toEqual(['attendance_recorded', 'attendance_updated', 'attendance_updated']);
    expect(recEvents[0].actor_role).toBe('faculty');
    expect(recEvents[1].metadata).toMatchObject({ previous_outcome: 'od_marked', outcome: 'not_accepted' });
    expect(recEvents[2].metadata).toMatchObject({ previous_outcome: 'not_accepted', outcome: 'od_marked' });
  });

  it('enforces excused_absence outcomes on the excused-absence permission', async () => {
    const wrong = await expectError(record(world.users.faculty_a.id, excusedReq, s2, 'od_marked'));
    expect(wrong).toMatch(/excused-absence permissions only "excused_absence" or "not_accepted"/i);

    const ok = await record(world.users.faculty_a.id, excusedReq, s2, 'excused_absence');
    expect(ok.rows[0].outcome).toBe('excused_absence');
    expect(ok.rows[0].remarks).toBeNull();

    const dup = await expectError(record(world.users.faculty_a.id, excusedReq, s2, 'excused_absence'));
    expect(dup).toMatch(/already been recorded/i);

    const noRemarks = await expectError(record(world.users.faculty_a.id, excusedReq, s2, 'not_accepted'));
    expect(noRemarks).toMatch(/remarks are mandatory/i);

    const updated = await record(world.users.faculty_a.id, excusedReq, s2, 'not_accepted', 'Absent without informing');
    expect(updated.rows[0].outcome).toBe('not_accepted');
  });

  it('lets the substitute faculty (effective teacher) record outcomes but not the assigned faculty', async () => {
    const assignedErr = await expectError(record(world.users.faculty_a.id, odReq, s3, 'od_marked'));
    expect(assignedErr).toMatch(/sessions you teach/i);
    const ok = await record(world.users.faculty_c.id, odReq, s3, 'od_marked');
    expect(ok.rows[0].outcome).toBe('od_marked');
    expect(ok.rows[0].faculty_id).toBe(world.users.faculty_c.id);
    expect(ok.rows[0].session_id).toBe(s3);
  });
});

describe('Attendance visibility and write protection', () => {
  it('scopes attendance rows to the student, teaching faculty and super admin', async () => {
    const rowsFor = async (userId: string) =>
      (await asUser(client, userId, () => client.query(`select request_id, session_id, outcome from public.permission_attendance_records order by session_id`))).rows;

    const studentA = await rowsFor(world.users.student_a.id);
    expect(studentA).toHaveLength(3);
    expect(studentA.map((r) => r.session_id).sort()).toEqual([s1, s2, s3].sort());

    expect(await rowsFor(world.users.student_b.id)).toHaveLength(0);
    expect(await rowsFor(world.users.student_c.id)).toHaveLength(0);
    expect(await rowsFor(world.users.coord_cse.id)).toHaveLength(0);
    expect(await rowsFor(world.users.dyhod_cse.id)).toHaveLength(0);

    const facultyA = await rowsFor(world.users.faculty_a.id);
    expect(facultyA).toHaveLength(2); // s1, s2 (s3 effective teacher is the substitute)
    expect(facultyA.map((r) => r.session_id).sort()).toEqual([s1, s2].sort());

    const facultyC = await rowsFor(world.users.faculty_c.id);
    expect(facultyC).toHaveLength(1);
    expect(facultyC[0].session_id).toBe(s3);

    expect(await rowsFor(world.users.faculty_b.id)).toHaveLength(0);
    expect(await rowsFor(world.users.admin.id)).toHaveLength(3);
  });

  it('does not let API roles insert, update or delete attendance rows directly', async () => {
    for (const sql of [
      `insert into public.permission_attendance_records (request_id, session_id, student_id, faculty_id, outcome) values ('${odReq}', '${s1}', '${world.users.student_a.id}', '${world.users.faculty_a.id}', 'od_marked')`,
      `update public.permission_attendance_records set outcome = 'od_marked' where request_id = '${odReq}'`,
      `delete from public.permission_attendance_records where request_id = '${odReq}'`,
    ]) {
      const err = await expectError(asUser(client, world.users.faculty_a.id, () => client.query(sql)));
      expect(err).toMatch(/permission denied/i);
    }
  });

  it('combines permission visibility with the recorded outcome for the faculty view', async () => {
    await asUser(client, world.users.faculty_a.id, () => client.query(`select 1`));
    const rows = await asUser(client, world.users.faculty_a.id, () =>
      client.query(
        `select session_id, student_id, permission_request_id, attendance_treatment, allowed_outcomes, attendance_record_id, attendance_outcome, attendance_remarks
           from public.faculty_permission_visibility where session_id = $1 order by permission_request_id`,
        [s1],
      ),
    );
    expect(rows.rows.length).toBe(1);
    const row = rows.rows[0];
    expect(row.permission_request_id).toBe(odReq);
    expect(row.attendance_treatment).toBe('od_eligible');
    expect(row.allowed_outcomes).toEqual(['od_marked', 'not_accepted']);
    expect(row.attendance_record_id).toBeTruthy();
    expect(row.attendance_outcome).toBe('od_marked');
  });
});
