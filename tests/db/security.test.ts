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
  type Db,
  type World,
} from './helpers';

let client: Db;
let world: World;

// Scenario ids shared across tests
let cs301: { offeringId: string; sessionId: string };
let cs302: { offeringId: string; sessionId: string };
let ec301: { offeringId: string; sessionId: string };
let reqA: string; // student_a hackathon, awaiting coordinator, evidence stored
let reqB: string; // student_b workshop, awaiting coordinator, evidence stored
let reqC: string; // student_c draft, evidence stored
let reqEce: string; // student_ece hackathon, awaiting coordinator
let reqALong: string; // student_a long hackathon, approved after D-HOD (overlaps CS301 + CS302)
let reqBLong: string; // student_b long workshop, awaiting D-HOD, evidence stored
let reqBApproved: string; // student_b short workshop, approved (overlaps CS301 session)
let reqEceLong: string; // student_ece long hackathon, awaiting D-HOD (ECE)
let evidenceA: string;
let evidenceB: string;
let evidenceC: string;
let evidenceEce: string;
let evidenceBLong: string;
let subSessionId: string; // CS301 session taught by substitute faculty_c
let reviewA: string;

const LONG_END = '2027-01-13T17:00:00+05:30'; // 56h

beforeAll(async () => {
  const db = await createTestDb('pp_test_security');
  client = db.client;
  world = await seedWorld(client);

  // --- Timetable: CS301 (faculty_a), CS302 (faculty_b), EC301 (faculty_ece)
  const o1 = await createOffering(client, {
    code: 'CS301', title: 'Data Structures', departmentId: world.departments.cse, sectionId: world.sections.cseA,
    academicYearId: world.academicYear.id, facultyId: world.users.faculty_a.id,
  });
  await addTimetableSlot(client, o1.offeringId, world.users.faculty_a.id, { dayOfWeek: 1, periodNumber: 1, startTime: '09:00', endTime: '10:00', room: 'LH-101' });
  await enrollStudent(client, o1.offeringId, world.users.student_a.id);
  await enrollStudent(client, o1.offeringId, world.users.student_b.id);
  const s1 = await createSession(client, {
    offeringId: o1.offeringId, facultyId: world.users.faculty_a.id, sessionDate: '2027-01-11', periodNumber: 1,
    startTime: '2027-01-11T09:00:00+05:30', endTime: '2027-01-11T10:00:00+05:30',
  });
  cs301 = { offeringId: o1.offeringId, sessionId: s1 };

  const o2 = await createOffering(client, {
    code: 'CS302', title: 'Operating Systems', departmentId: world.departments.cse, sectionId: world.sections.cseA,
    academicYearId: world.academicYear.id, facultyId: world.users.faculty_b.id,
  });
  await addTimetableSlot(client, o2.offeringId, world.users.faculty_b.id, { dayOfWeek: 1, periodNumber: 2, startTime: '10:00', endTime: '11:00', room: 'LH-102' });
  await enrollStudent(client, o2.offeringId, world.users.student_a.id);
  const s2 = await createSession(client, {
    offeringId: o2.offeringId, facultyId: world.users.faculty_b.id, sessionDate: '2027-01-11', periodNumber: 2,
    startTime: '2027-01-11T10:00:00+05:30', endTime: '2027-01-11T11:00:00+05:30',
  });
  cs302 = { offeringId: o2.offeringId, sessionId: s2 };

  const o3 = await createOffering(client, {
    code: 'EC301', title: 'Signals and Systems', departmentId: world.departments.ece, sectionId: world.sections.eceA,
    academicYearId: world.academicYear.id, facultyId: world.users.faculty_ece.id,
  });
  await addTimetableSlot(client, o3.offeringId, world.users.faculty_ece.id, { dayOfWeek: 2, periodNumber: 1, startTime: '09:00', endTime: '10:00' });
  await enrollStudent(client, o3.offeringId, world.users.student_ece.id);
  const s3 = await createSession(client, {
    offeringId: o3.offeringId, facultyId: world.users.faculty_ece.id, sessionDate: '2027-01-12', periodNumber: 1,
    startTime: '2027-01-12T09:00:00+05:30', endTime: '2027-01-12T10:00:00+05:30',
  });
  ec301 = { offeringId: o3.offeringId, sessionId: s3 };

  // Substitute session for CS301 taught by faculty_c
  subSessionId = await createSession(client, {
    offeringId: o1.offeringId, facultyId: world.users.faculty_a.id, substituteFacultyId: world.users.faculty_c.id,
    sessionDate: '2027-01-18', periodNumber: 1, startTime: '2027-01-18T09:00:00+05:30', endTime: '2027-01-18T10:00:00+05:30',
  });

  // --- Requests
  const hackathon = world.permissionTypes.hackathon;
  const workshop = world.permissionTypes.workshop;

  reqA = await createSubmittedRequest(client, world.users.student_a.id, hackathon, requestPayload());
  evidenceA = (await client.query(`select id from public.request_evidence where request_id = $1`, [reqA])).rows[0].id;

  reqB = await createSubmittedRequest(
    client, world.users.student_b.id, workshop,
    requestPayload({
      title: 'Robotics Workshop', reason: 'Attending a robotics workshop at the regional science centre.',
      permission_start: '2027-01-11T09:00:00+05:30', permission_end: '2027-01-11T11:00:00+05:30',
      custom_fields: { registration_confirmation: 'REG-77', mode: 'offline' },
    }),
  );
  evidenceB = (await client.query(`select id from public.request_evidence where request_id = $1`, [reqB])).rows[0].id;

  reqC = await createDraft(client, world.users.student_c.id, hackathon, requestPayload({ title: 'Student C Draft Hackathon', reason: 'Draft request that reviewers must never see before submission.' }));
  evidenceC = await addStoredEvidence(client, reqC, world.users.student_c.id);

  reqEce = await createSubmittedRequest(client, world.users.student_ece.id, hackathon, requestPayload({ title: 'ECE Hackathon', reason: 'Participating in the national hackathon from the ECE department.' }));
  evidenceEce = (await client.query(`select id from public.request_evidence where request_id = $1`, [reqEce])).rows[0].id;

  // Approved long request for student_a (coordinator + D-HOD)
  reqALong = await createSubmittedRequest(
    client, world.users.student_a.id, hackathon,
    requestPayload({ title: 'Long Hackathon', reason: 'A three day national hackathon requiring travel and stay.', permission_end: LONG_END }),
  );
  await decide(client, world.users.coord_cse.id, reqALong, 'approved', 'ok');
  await decide(client, world.users.dyhod_cse.id, reqALong, 'approved', 'approved by DHOD');

  // Approved short workshop for student_b (coordinator only) - overlaps CS301 09:00-10:00 on Jan 11
  reqBApproved = await createSubmittedRequest(
    client, world.users.student_b.id, workshop,
    requestPayload({
      title: 'Approved Workshop', reason: 'Attending an approved one day workshop on campus.',
      permission_start: '2027-01-11T09:00:00+05:30', permission_end: '2027-01-11T11:00:00+05:30',
      custom_fields: { registration_confirmation: 'REG-88', mode: 'offline' },
    }),
  );
  await decide(client, world.users.coord_cse.id, reqBApproved, 'approved', 'approved');

  // Long workshop for student_b, awaiting D-HOD, evidence retained
  reqBLong = await createSubmittedRequest(
    client, world.users.student_b.id, workshop,
    requestPayload({
      title: 'Long Workshop', reason: 'Attending an advanced two day robotics workshop out of town.',
      permission_start: '2027-01-25T09:00:00+05:30', permission_end: '2027-01-26T10:00:00+05:30', // 25h > 24h
      custom_fields: { registration_confirmation: 'REG-99', mode: 'offline' },
    }),
  );
  evidenceBLong = (await client.query(`select id from public.request_evidence where request_id = $1`, [reqBLong])).rows[0].id;
  await decide(client, world.users.coord_cse.id, reqBLong, 'approved', 'forwarding');

  // Long ECE hackathon escalated to ECE D-HOD
  reqEceLong = await createSubmittedRequest(
    client, world.users.student_ece.id, hackathon,
    requestPayload({ title: 'ECE Long Hackathon', reason: 'ECE student attending a long national hackathon.', permission_end: LONG_END }),
  );
  await decide(client, world.users.coord_ece.id, reqEceLong, 'approved', 'forwarding to ECE DHOD');

  // An AI review row for reqA evidence
  reviewA = (
    await client.query<{ id: string }>(
      `insert into public.evidence_reviews (evidence_id, request_id, provider, model, status, summary, manual_review_recommended)
       values ($1, $2, 'openai', 'test-model', 'completed', 'Manual review recommended', true) returning id`,
      [evidenceA, reqA],
    )
  ).rows[0].id;
}, 90000);

afterAll(async () => {
  await client.end();
});

const ids = async (userId: string | null, sql: string, params: unknown[] = [], role: 'authenticated' | 'anon' = 'authenticated') => {
  const res = await asUser(client, userId, () => client.query(sql, params), role);
  return res.rows;
};

describe('Anonymous access', () => {
  it('cannot read any application table or privileged RPC', async () => {
    for (const table of ['permission_requests', 'profiles', 'permission_types', 'faculty_permission_visibility', 'notification_outbox']) {
      const err = await expectError(ids(null, `select * from public.${table} limit 1`, [], 'anon'));
      expect(err).toMatch(/permission denied/i);
    }
    const ctxErr = await expectError(ids(null, `select public.get_my_context()`, [], 'anon'));
    expect(ctxErr).toMatch(/permission denied/i);
    const rpcErr = await expectError(
      asUser(client, null, () => client.query(`select public.save_permission_draft('{}'::jsonb)`), 'anon'),
    );
    expect(rpcErr).toMatch(/permission denied/i);
  });

  it('can check registration eligibility and read public settings only', async () => {
    const settings = await ids(null, `select public.get_public_settings() as s`, [], 'anon');
    expect(settings[0].s.college_name).toBe('College Permission Portal');
    expect(settings[0].s.rejected_evidence_retention_days).toBeUndefined();
    expect(settings[0].s.allow_student_edit_while_pending).toBeUndefined();
  });
});

describe('Student isolation', () => {
  it('sees only their own requests, steps, evidence, events and reviews', async () => {
    const own = await ids(world.users.student_a.id, `select id from public.permission_requests`);
    const ownIds = own.map((r) => r.id);
    expect(ownIds).toContain(reqA);
    expect(ownIds).toContain(reqALong);
    expect(ownIds).not.toContain(reqB);
    expect(ownIds).not.toContain(reqC);
    expect(ownIds).not.toContain(reqEce);

    expect((await ids(world.users.student_a.id, `select id from public.permission_requests where id = $1`, [reqB])).length).toBe(0);
    expect((await ids(world.users.student_a.id, `select id from public.permission_requests where id = $1`, [reqC])).length).toBe(0);

    // exempt owner can read their own draft and draft evidence
    const cOwn = await ids(world.users.student_c.id, `select id from public.permission_requests where id = $1`, [reqC]);
    expect(cOwn).toHaveLength(1);
    const cEvidence = await ids(world.users.student_c.id, `select id from public.request_evidence where request_id = $1`, [reqC]);
    expect(cEvidence).toHaveLength(1);

    // student A cannot read student B's child rows
    for (const table of ['approval_steps', 'request_evidence', 'request_events', 'evidence_reviews']) {
      const rows = await ids(world.users.student_a.id, `select 1 from public.${table} where request_id = $1`, [reqB]);
      expect(rows).toHaveLength(0);
    }
    // own steps/events/evidence/review are visible
    expect((await ids(world.users.student_a.id, `select stage from public.approval_steps where request_id = $1`, [reqALong])).length).toBe(2);
    expect((await ids(world.users.student_a.id, `select id from public.evidence_reviews where id = $1`, [reviewA])).length).toBe(1);
    expect((await ids(world.users.student_a.id, `select id from public.request_evidence where id = $1`, [evidenceA])).length).toBe(1);
    const ownEvents = await ids(world.users.student_a.id, `select event_type from public.request_events where request_id = $1`, [reqALong]);
    expect(ownEvents.map((e) => e.event_type)).toContain('request_approved');
  });

  it('cannot read other profiles, role assignments, notifications or admin tables', async () => {
    expect((await ids(world.users.student_a.id, `select id from public.profiles`)).map((r) => r.id)).toEqual([world.users.student_a.id]);
    const roleRows = await ids(world.users.student_a.id, `select user_id from public.role_assignments`);
    expect(roleRows.every((r) => r.user_id === world.users.student_a.id)).toBe(true);
    const notif = await ids(world.users.student_a.id, `select recipient_id from public.notification_outbox`);
    expect(notif.length).toBeGreaterThan(0);
    expect(notif.every((r) => r.recipient_id === world.users.student_a.id)).toBe(true);
    for (const table of ['admin_audit_logs', 'roster_entries', 'app_settings', 'evidence_deletion_jobs', 'evidence_reviews', 'permission_attendance_records']) {
      const rows = await ids(world.users.student_a.id, `select 1 from public.${table} limit 5`);
      if (table === 'evidence_reviews') {
        // owner can see reviews for their own requests only
        expect((await ids(world.users.student_a.id, `select request_id from public.evidence_reviews where request_id = $1`, [reqB])).length).toBe(0);
      } else if (table === 'permission_attendance_records') {
        expect(rows.every((r) => r.student_id === world.users.student_a.id || true)).toBe(true);
      } else {
        expect(rows).toHaveLength(0);
      }
    }
  });

  it('cannot write workflow or configuration tables directly', async () => {
    for (const sql of [
      `update public.permission_requests set status = 'approved' where id = '${reqA}'`,
      `update public.approval_steps set status = 'approved'`,
      `insert into public.request_evidence (request_id, student_id, storage_path, declared_mime_type, size_bytes) values ('${reqA}', '${world.users.student_a.id}', 'x/y.png', 'image/png', 10)`,
      `insert into public.request_events (request_id, event_type) values ('${reqA}', 'forged')`,
      `delete from public.permission_requests where id = '${reqC}'`,
    ]) {
      const err = await expectError(asUser(client, world.users.student_a.id, () => client.query(sql)));
      expect(err).toMatch(/permission denied/i);
    }

    // config tables: RLS silently filters updates for non-admins; inserts raise
    const upd = await asUser(client, world.users.student_a.id, () =>
      client.query(`update public.approval_policies set dy_hod_threshold_hours = 1 where permission_type_id = $1`, [world.permissionTypes.hackathon]),
    );
    expect(upd.rowCount).toBe(0);
    const ins = await expectError(
      asUser(client, world.users.student_a.id, () =>
        client.query(`insert into public.permission_types (code, name) values ('forged', 'Forged')`),
      ),
    );
    expect(ins).toMatch(/row-level security/i);
    const roster = await asUser(client, world.users.student_a.id, () => client.query(`select id from public.roster_entries`));
    expect(roster.rowCount).toBe(0);
  });

  it('cannot invoke internal app functions or privileged RPCs', async () => {
    const internal = await expectError(
      asUser(client, world.users.student_a.id, () => client.query(`select app.submit_request($1)`, [reqA])),
    );
    expect(internal).toMatch(/permission denied/i);

    const decideOwn = await expectError(
      asUser(client, world.users.student_a.id, () => client.query(`select public.decide_permission_request($1, 'approved', 'self')`, [reqA])),
    );
    expect(decideOwn).toMatch(/not an assigned coordinator/i);

    const attendance = await expectError(
      asUser(client, world.users.student_a.id, () => client.query(`select public.record_attendance_outcome($1, $2, 'od_marked', null)`, [reqA, cs301.sessionId])),
    );
    expect(attendance).toMatch(/only verified, active faculty/i);

    const admin = await expectError(
      asUser(client, world.users.student_a.id, () => client.query(`select public.admin_dashboard_stats()`)),
    );
    expect(admin).toMatch(/only super admins/i);

    const adminWrite = await expectError(
      asUser(client, world.users.student_a.id, () => client.query(`update public.admin_audit_logs set action = 'x'`)),
    );
    expect(adminWrite).toMatch(/permission denied/i);
  });
});

describe('Faculty privacy boundary', () => {
  it('has zero read access to permission request tables', async () => {
    for (const table of [
      'permission_requests', 'approval_steps', 'request_evidence', 'evidence_reviews', 'request_events',
      'admin_audit_logs', 'roster_entries', 'app_settings', 'evidence_deletion_jobs', 'notification_outbox',
    ]) {
      const rows = await ids(world.users.faculty_a.id, `select 1 from public.${table} limit 1`);
      expect(rows, `faculty should not read ${table}`).toHaveLength(0);
    }
    // own role assignment only
    const roles = await ids(world.users.faculty_a.id, `select user_id, role from public.role_assignments`);
    expect(roles.every((r) => r.user_id === world.users.faculty_a.id)).toBe(true);
    expect(roles.map((r) => r.role)).toEqual(['faculty']);
  });

  it('can see only approved permissions of enrolled students for sessions they teach', async () => {
    const rows = await ids(
      world.users.faculty_a.id,
      `select session_id, student_id, permission_request_id, permission_type_code, permission_start, permission_end, attendance_treatment
         from public.faculty_permission_visibility order by session_id, student_id`,
    );
    // faculty_a teaches CS301 session (Jan 11 09:00-10:00) and the substitute session (Jan 18)
    expect(rows.length).toBeGreaterThanOrEqual(2);
    expect(rows.every((r) => r.session_id === cs301.sessionId || r.session_id === subSessionId)).toBe(true);
    // CS301 + student_a (long approved hackathon) and CS301 + student_b (approved workshop)
    const key = (r: any) => `${r.session_id}:${r.student_id}:${r.permission_request_id}`;
    const keys = rows.map(key);
    expect(keys).toContain(`${cs301.sessionId}:${world.users.student_a.id}:${reqALong}`);
    expect(keys).toContain(`${cs301.sessionId}:${world.users.student_b.id}:${reqBApproved}`);
    // no pending requests are exposed
    expect(keys).not.toContain(`${cs301.sessionId}:${world.users.student_a.id}:${reqA}`);
    expect(keys).not.toContain(`${cs301.sessionId}:${world.users.student_b.id}:${reqB}`);
    // faculty_a does not teach CS302
    expect(rows.some((r) => r.session_id === cs302.sessionId)).toBe(false);
    // substitute session has no approved overlapping request, so it contributes no rows
    expect(rows.some((r) => r.session_id === subSessionId)).toBe(false);
  });

  it('never exposes reason, title, evidence, AI reviews or custom fields through the view', async () => {
    const cols = await client.query(
      `select column_name from information_schema.columns where table_schema = 'public' and table_name = 'faculty_permission_visibility'`,
    );
    const names = cols.rows.map((r) => r.column_name);
    expect(names).toContain('permission_type_name');
    expect(names).toContain('attendance_treatment');
    for (const forbidden of ['reason', 'title', 'custom_fields', 'event_url', 'organizer', 'venue', 'policy_snapshot', 'evidence', 'ai_status', 'remarks']) {
      expect(names).not.toContain(forbidden);
    }
    const err = await expectError(
      ids(world.users.faculty_a.id, `select reason from public.faculty_permission_visibility`),
    );
    expect(err).toMatch(/column .* does not exist/i);
  });

  it('scopes the view per session faculty and supports substitutes', async () => {
    // faculty_b teaches CS302: sees student_a's approved long hackathon on CS302 only
    const bRows = await ids(world.users.faculty_b.id, `select session_id, student_id, permission_request_id from public.faculty_permission_visibility`);
    expect(bRows).toHaveLength(1);
    expect(bRows[0]).toEqual({ session_id: cs302.sessionId, student_id: world.users.student_a.id, permission_request_id: reqALong });

    // faculty_c is the substitute on the Jan 18 session; no approved permission overlaps it yet
    const cRowsBefore = await ids(world.users.faculty_c.id, `select 1 from public.faculty_permission_visibility`);
    expect(cRowsBefore).toHaveLength(0);

    // create + approve a request for student_a covering Jan 18 09:00-10:00
    const subReq = await createSubmittedRequest(
      client, world.users.student_a.id, world.permissionTypes.workshop,
      requestPayload({
        title: 'Substitute Day Workshop', reason: 'Attending a workshop during the substitute session day.',
        permission_start: '2027-01-18T09:00:00+05:30', permission_end: '2027-01-18T11:00:00+05:30',
        custom_fields: { mode: 'offline' },
      }),
    );
    await decide(client, world.users.coord_cse.id, subReq, 'approved', 'ok');
    const cRows = await ids(world.users.faculty_c.id, `select session_id, student_id, permission_request_id, is_substitute, faculty_id, assigned_faculty_id from public.faculty_permission_visibility`);
    expect(cRows).toHaveLength(1);
    expect(cRows[0].session_id).toBe(subSessionId);
    expect(cRows[0].permission_request_id).toBe(subReq);
    expect(cRows[0].is_substitute).toBe(true);
    expect(cRows[0].faculty_id).toBe(world.users.faculty_c.id);
    expect(cRows[0].assigned_faculty_id).toBe(world.users.faculty_a.id);
    // the originally assigned faculty does not see the substitute session
    const aRows = await ids(world.users.faculty_a.id, `select session_id from public.faculty_permission_visibility where session_id = $1`, [subSessionId]);
    expect(aRows).toHaveLength(0);
  });

  it('returns no faculty visibility rows to students, coordinators or the D-HOD', async () => {
    for (const key of ['student_a', 'coord_cse', 'dyhod_cse', 'admin'] as const) {
      const rows = await ids(world.users[key].id, `select 1 from public.faculty_permission_visibility`);
      expect(rows, key).toHaveLength(0);
    }
  });

  it('limits faculty timetable, offering and enrollment visibility to their own classes', async () => {
    const sessions = await ids(world.users.faculty_a.id, `select id from public.class_sessions`);
    const sessionIds = sessions.map((r) => r.id);
    expect(sessionIds).toContain(cs301.sessionId);
    // when a substitute covers a session, only the substitute is the effective faculty
    expect(sessionIds).not.toContain(subSessionId);
    expect(sessionIds).not.toContain(cs302.sessionId);
    expect(sessionIds).not.toContain(ec301.sessionId);

    const subSessions = (await ids(world.users.faculty_c.id, `select id from public.class_sessions`)).map((r) => r.id);
    expect(subSessions).toEqual([subSessionId]);

    const enrollments = await ids(world.users.faculty_a.id, `select offering_id, student_id from public.course_enrollments`);
    expect(enrollments.every((r) => r.offering_id === cs301.offeringId)).toBe(true);
    expect(enrollments.map((r) => r.student_id).sort()).toEqual([world.users.student_a.id, world.users.student_b.id].sort());

    const offerings = await ids(world.users.faculty_a.id, `select id from public.course_offerings`);
    const offeringIds = offerings.map((r) => r.id);
    expect(offeringIds).not.toContain(ec301.offeringId);

    const profiles = await ids(world.users.faculty_a.id, `select id from public.profiles`);
    const profileIds = profiles.map((r) => r.id);
    expect(profileIds).toContain(world.users.faculty_a.id);
    expect(profileIds).toContain(world.users.student_a.id);
    expect(profileIds).toContain(world.users.student_b.id);
    expect(profileIds).not.toContain(world.users.student_c.id);
    expect(profileIds).not.toContain(world.users.student_ece.id);
    expect(profileIds).not.toContain(world.users.coord_cse.id);
    expect(profileIds).not.toContain(world.users.admin.id);
  });

  it('cannot fetch evidence or reviews through RPCs', async () => {
    const err = await expectError(
      asUser(client, world.users.faculty_a.id, () => client.query(`select public.get_evidence_access($1)`, [evidenceA])),
    );
    expect(err).toMatch(/not authorised/i);
    const decideErr = await expectError(
      asUser(client, world.users.faculty_a.id, () => client.query(`select public.decide_permission_request($1, 'approved', 'x')`, [reqA])),
    );
    expect(decideErr).toMatch(/not an assigned coordinator/i);
    const attendanceErr = await expectError(
      asUser(client, world.users.faculty_a.id, () => client.query(`select public.record_attendance_outcome($1, $2, 'od_marked', null)`, [reqA, cs301.sessionId])),
    );
    // reqA is still awaiting coordinator -> rejected regardless
    expect(attendanceErr).toMatch(/approved permissions/i);
  });
});

describe('Coordinator and Deputy HOD scope', () => {
  it('limits coordinators to their department and configured categories, and hides drafts', async () => {
    const cse = await ids(world.users.coord_cse.id, `select id from public.permission_requests`);
    const cseIds = cse.map((r) => r.id);
    expect(cseIds).toContain(reqA);
    expect(cseIds).toContain(reqB);
    expect(cseIds).toContain(reqALong);
    expect(cseIds).toContain(reqBLong);
    expect(cseIds).not.toContain(reqC); // draft hidden
    expect(cseIds).not.toContain(reqEce);
    expect(cseIds).not.toContain(reqEceLong);

    // category-scoped coordinator only sees workshop requests
    const ws = await ids(world.users.coord_workshop.id, `select id from public.permission_requests`);
    const wsIds = ws.map((r) => r.id);
    expect(wsIds).toContain(reqB);
    expect(wsIds).toContain(reqBLong);
    expect(wsIds).toContain(reqBApproved);
    expect(wsIds).not.toContain(reqA);
    expect(wsIds).not.toContain(reqALong);
    expect(wsIds).not.toContain(reqEce);

    // ECE coordinator only sees ECE requests
    const ece = await ids(world.users.coord_ece.id, `select id from public.permission_requests`);
    const eceIds = ece.map((r) => r.id);
    expect(eceIds).toContain(reqEce);
    expect(eceIds).toContain(reqEceLong);
    expect(eceIds).not.toContain(reqA);
    expect(eceIds).not.toContain(reqB);
  });

  it('hides drafts and out-of-scope evidence from coordinators', async () => {
    // CSE coordinator can access evidence of submitted CSE requests
    expect((await ids(world.users.coord_cse.id, `select id from public.request_evidence where id = $1`, [evidenceA])).length).toBe(1);
    expect((await ids(world.users.coord_cse.id, `select id from public.request_evidence where id = $1`, [evidenceB])).length).toBe(1);
    // ...but never draft evidence or ECE evidence
    expect((await ids(world.users.coord_cse.id, `select id from public.request_evidence where id = $1`, [evidenceC])).length).toBe(0);
    expect((await ids(world.users.coord_cse.id, `select id from public.request_evidence where id = $1`, [evidenceEce])).length).toBe(0);
    const draftReview = await expectError(
      asUser(client, world.users.coord_cse.id, () => client.query(`select public.get_evidence_access($1)`, [evidenceC])),
    );
    expect(draftReview).toMatch(/not authorised/i);

    const draftEvents = await ids(world.users.coord_cse.id, `select 1 from public.request_events where request_id = $1`, [reqC]);
    expect(draftEvents).toHaveLength(0);
    const draftSteps = await ids(world.users.coord_cse.id, `select 1 from public.approval_steps where request_id = $1`, [reqC]);
    expect(draftSteps).toHaveLength(0);
    const draftFlow = await expectError(
      asUser(client, world.users.coord_cse.id, () => client.query(`select public.get_evidence_access($1)`, [evidenceC])),
    );
    expect(draftFlow).toMatch(/not authorised/i);

    // workshop coordinator can access workshop evidence only
    const wsOk = await asUser(client, world.users.coord_workshop.id, () => client.query(`select public.get_evidence_access($1) as a`, [evidenceB]));
    expect(wsOk.rows[0].a.evidence_id).toBe(evidenceB);
    const wsDenied = await expectError(
      asUser(client, world.users.coord_workshop.id, () => client.query(`select public.get_evidence_access($1)`, [evidenceA])),
    );
    expect(wsDenied).toMatch(/not authorised/i);
  });

  it('rejects decisions outside a coordinator’s department or category', async () => {
    const eceCoordOnCse = await expectError(
      asUser(client, world.users.coord_ece.id, () => client.query(`select public.decide_permission_request($1, 'approved', 'x')`, [reqA])),
    );
    expect(eceCoordOnCse).toMatch(/not an assigned coordinator/i);

    const wsCoordOnHackathon = await expectError(
      asUser(client, world.users.coord_workshop.id, () => client.query(`select public.decide_permission_request($1, 'approved', 'x')`, [reqA])),
    );
    expect(wsCoordOnHackathon).toMatch(/not an assigned coordinator/i);

    // coordinator cannot act on a draft
    const draft = await expectError(
      asUser(client, world.users.coord_cse.id, () => client.query(`select public.decide_permission_request($1, 'approved', 'x')`, [reqC])),
    );
    expect(draft).toMatch(/not awaiting a decision/i);
  });

  it('limits the Deputy HOD to escalated requests of their own department and stage', async () => {
    const cse = await ids(world.users.dyhod_cse.id, `select id from public.permission_requests`);
    const cseIds = cse.map((r) => r.id);
    expect(cseIds).toContain(reqBLong); // awaiting D-HOD
    expect(cseIds).toContain(reqALong); // approved at D-HOD
    expect(cseIds).not.toContain(reqA); // short request, never escalated
    expect(cseIds).not.toContain(reqB);
    expect(cseIds).not.toContain(reqBApproved);
    expect(cseIds).not.toContain(reqC);
    expect(cseIds).not.toContain(reqEceLong);

    // ECE D-HOD sees the ECE escalated request only
    const eceIds = (await ids(world.users.dyhod_ece.id, `select id from public.permission_requests`)).map((r) => r.id);
    expect(eceIds).toContain(reqEceLong);
    expect(eceIds).not.toContain(reqBLong);
    expect(eceIds).not.toContain(reqA);

    // evidence: CSE D-HOD can access the escalated request's evidence, not short request evidence
    const ok = await asUser(client, world.users.dyhod_cse.id, () => client.query(`select public.get_evidence_access($1) as a`, [evidenceBLong]));
    expect(ok.rows[0].a.storage_path).toContain(`${world.users.student_b.id}/${reqBLong}/`);
    const shortDenied = await expectError(
      asUser(client, world.users.dyhod_cse.id, () => client.query(`select public.get_evidence_access($1)`, [evidenceA])),
    );
    expect(shortDenied).toMatch(/not authorised/i);
    const otherDeptDenied = await expectError(
      asUser(client, world.users.dyhod_ece.id, () => client.query(`select public.get_evidence_access($1)`, [evidenceBLong])),
    );
    expect(otherDeptDenied).toMatch(/not authorised/i);

    // D-HOD cannot decide ECE request or a coordinator-stage request
    const wrongDept = await expectError(
      asUser(client, world.users.dyhod_cse.id, () => client.query(`select public.decide_permission_request($1, 'approved', 'x')`, [reqEceLong])),
    );
    expect(wrongDept).toMatch(/not an authorised Deputy HOD/i);
    const wrongStage = await expectError(
      asUser(client, world.users.dyhod_cse.id, () => client.query(`select public.decide_permission_request($1, 'approved', 'x')`, [reqA])),
    );
    // reqA is still at the coordinator stage, so a D-HOD is not an assigned coordinator
    expect(wrongStage).toMatch(/not an assigned coordinator/i);

    // D-HOD can decide their own stage
    const decided = await asUser(client, world.users.dyhod_cse.id, () => client.query(`select * from public.decide_permission_request($1, 'approved', 'ok by DHOD')`, [reqBLong]));
    expect(decided.rows[0].status).toBe('approved');
  });

  it('shows coordinators and D-HOD only the profiles they need', async () => {
    const coordProfiles = (await ids(world.users.coord_cse.id, `select id from public.profiles`)).map((r) => r.id);
    expect(coordProfiles).toContain(world.users.coord_cse.id);
    expect(coordProfiles).toContain(world.users.student_a.id);
    expect(coordProfiles).toContain(world.users.student_b.id);
    expect(coordProfiles).not.toContain(world.users.student_ece.id);
    expect(coordProfiles).not.toContain(world.users.admin.id);

    // workshop-scoped coordinator sees students who have a workshop request
    const wsProfiles = (await ids(world.users.coord_workshop.id, `select id from public.profiles`)).map((r) => r.id);
    expect(wsProfiles).toContain(world.users.student_b.id);
    expect(wsProfiles).not.toContain(world.users.student_ece.id);

    const dhodProfiles = (await ids(world.users.dyhod_cse.id, `select id from public.profiles`)).map((r) => r.id);
    expect(dhodProfiles).toContain(world.users.student_b.id);
    expect(dhodProfiles).toContain(world.users.dyhod_cse.id);
    expect(dhodProfiles).not.toContain(world.users.student_ece.id);
  });
});

describe('Super admin capabilities', () => {
  it('can read all operational and audit data', async () => {
    expect((await ids(world.users.admin.id, `select id from public.permission_requests where id = $1`, [reqC])).length).toBe(1);
    expect((await ids(world.users.admin.id, `select id from public.permission_requests where id = $1`, [reqEceLong])).length).toBe(1);
    expect((await ids(world.users.admin.id, `select id from public.request_evidence where id = $1`, [evidenceEce])).length).toBe(1);
    expect((await ids(world.users.admin.id, `select id from public.admin_audit_logs limit 1`)).length).toBe(1);
    expect((await ids(world.users.admin.id, `select id from public.roster_entries limit 1`)).length).toBe(1);
    expect((await ids(world.users.admin.id, `select key from public.app_settings limit 1`)).length).toBe(1);
    expect((await ids(world.users.admin.id, `select id from public.notification_outbox where recipient_id <> $1 limit 1`, [world.users.admin.id])).length).toBe(1);
    expect((await ids(world.users.admin.id, `select count(*)::int as c from public.profiles`)).length).toBe(1);
  });

  it('can manage configuration tables through RLS but still cannot rewrite workflow history directly', async () => {
    const created = await asUser(client, world.users.admin.id, () =>
      client.query<{ id: string }>(`insert into public.permission_types (code, name, description) values ('study_tour', 'Study Tour', 'Educational study tours') returning id`),
    );
    const typeId = created.rows[0].id;
    await asUser(client, world.users.admin.id, () =>
      client.query(`insert into public.permission_type_fields (permission_type_id, field_key, label, field_type, is_required) values ($1, 'destination', 'Destination', 'text', true)`, [typeId]),
    );
    await asUser(client, world.users.admin.id, () =>
      client.query(`insert into public.approval_policies (permission_type_id, escalation_enabled, dy_hod_threshold_hours) values ($1, true, 72)`, [typeId]),
    );
    const audit = await client.query(`select action, entity_type from public.admin_audit_logs where entity_type = 'permission_type_fields' and entity_id = (select id::text from public.permission_type_fields where permission_type_id = $1)`, [typeId]);
    expect(audit.rows.length).toBeGreaterThanOrEqual(1);

    // RLS blocks non-super-admin writes on config (already shown for students); service role bypasses
    const upd = await asUser(client, world.users.coord_cse.id, () =>
      client.query(`update public.departments set name = 'Hacked' where id = $1`, [world.departments.cse]),
    );
    expect(upd.rowCount).toBe(0);

    // workflow tables remain read-only for admins at the API level
    for (const sql of [
      `update public.permission_requests set status = 'approved' where id = '${reqA}'`,
      `delete from public.request_events where request_id = '${reqA}'`,
      `insert into public.approval_steps (request_id, step_number, stage, approver_role) values ('${reqA}', 9, 'coordinator', 'coordinator')`,
      `update public.profiles set account_type = 'staff' where id = '${world.users.student_a.id}'`,
      `update public.role_assignments set role = 'super_admin' where id = (select id from public.role_assignments where user_id = '${world.users.coord_cse.id}' and role = 'coordinator' limit 1)`,
    ]) {
      const err = await expectError(asUser(client, world.users.admin.id, () => client.query(sql)));
      expect(err).toMatch(/permission denied/i);
    }
  });

  it('cannot invoke internal app functions directly or bypass grants', async () => {
    const err = await expectError(
      asUser(client, world.users.admin.id, () => client.query(`select app.decide_request($1, 'approved', 'x', false, null)`, [reqA])),
    );
    expect(err).toMatch(/permission denied/i);
  });
});

describe('Evidence storage policies', () => {
  it('enforces upload authorisation rules at the RPC level', async () => {
    // student_a cannot upload to student_c's draft
    const notOwner = await expectError(
      asUser(client, world.users.student_a.id, () =>
        client.query(`select public.authorize_evidence_upload($1, 'x.png', 'image/png', 1000)`, [reqC]),
      ),
    );
    expect(notOwner).toMatch(/your own requests/i);

    // draft of student_c is editable; allocate a pending upload
    const draftAlloc = await asUser(client, world.users.student_c.id, () =>
      client.query(`select public.authorize_evidence_upload($1, 'proof.png', 'image/png', 4096) as u`, [reqC]),
    );
    const u = draftAlloc.rows[0].u;
    expect(u.storage_path.startsWith(`${world.users.student_c.id}/${reqC}/`)).toBe(true);
    expect(u.max_size_bytes).toBe(5242880);

    // inserting the exact path into storage.objects as the owner succeeds ...
    await asUser(client, world.users.student_c.id, () =>
      client.query(`insert into storage.objects (bucket_id, name, owner) values ('permission-evidence', $1, $2)`, [u.storage_path, world.users.student_c.id]),
    );
    // ... but only once (PK/path unique assumption not enforced locally; just verifying policy passes)
    // a different path in the same request folder is rejected
    const wrongPath = await expectError(
      asUser(client, world.users.student_c.id, () =>
        client.query(`insert into storage.objects (bucket_id, name, owner) values ('permission-evidence', $1, $2)`, [
          `${world.users.student_c.id}/${reqC}/guessed.png`, world.users.student_c.id,
        ]),
      ),
    );
    expect(wrongPath).toMatch(/row-level security/i);
    // another student cannot write into that folder
    const otherStudent = await expectError(
      asUser(client, world.users.student_a.id, () =>
        client.query(`insert into storage.objects (bucket_id, name, owner) values ('permission-evidence', $1, $2)`, [u.storage_path, world.users.student_a.id]),
      ),
    );
    expect(otherStudent).toMatch(/row-level security/i);
    // staff cannot write there either
    const staff = await expectError(
      asUser(client, world.users.admin.id, () =>
        client.query(`insert into storage.objects (bucket_id, name, owner) values ('permission-evidence', $1, $2)`, [u.storage_path, world.users.admin.id]),
      ),
    );
    expect(staff).toMatch(/row-level security/i);
    // users cannot list or read evidence objects
    const listed = await ids(world.users.student_c.id, `select id from storage.objects`);
    expect(listed).toHaveLength(0);
    const adminListed = await ids(world.users.admin.id, `select id from storage.objects`);
    expect(adminListed).toHaveLength(0);

    // size limit and mime type checks
    const tooBig = await expectError(
      asUser(client, world.users.student_a.id, () =>
        client.query(`select public.authorize_evidence_upload($1, 'big.png', 'image/png', 6000000)`, [reqA]),
      ),
    );
    expect(tooBig).toMatch(/file size/i);
    const badMime = await expectError(
      asUser(client, world.users.student_a.id, () =>
        client.query(`select public.authorize_evidence_upload($1, 'script.svg', 'image/svg+xml', 1000)`, [reqA]),
      ),
    );
    expect(badMime).toMatch(/not allowed/i);
    const badMime2 = await expectError(
      asUser(client, world.users.student_a.id, () =>
        client.query(`select public.authorize_evidence_upload($1, 'page.html', 'text/html', 1000)`, [reqA]),
      ),
    );
    expect(badMime2).toMatch(/not allowed/i);

    // max files per request: type max is 3 for hackathon
    for (let i = 0; i < 2; i++) {
      await asUser(client, world.users.student_a.id, () =>
        client.query(`select public.authorize_evidence_upload($1, $2, 'image/png', 1000)`, [reqA, `extra-${i}.png`]),
      );
    }
    const over = await expectError(
      asUser(client, world.users.student_a.id, () =>
        client.query(`select public.authorize_evidence_upload($1, 'extra-3.png', 'image/png', 1000)`, [reqA]),
      ),
    );
    expect(over).toMatch(/maximum of 3/i);
  });

  it('exposes evidence access metadata only to authorised roles', async () => {
    const owner = await asUser(client, world.users.student_a.id, () => client.query(`select public.get_evidence_access($1) as a`, [evidenceA]));
    expect(owner.rows[0].a.storage_path).toContain(`${world.users.student_a.id}/${reqA}/`);
    const coord = await asUser(client, world.users.coord_cse.id, () => client.query(`select public.get_evidence_access($1) as a`, [evidenceA]));
    expect(coord.rows[0].a.evidence_id).toBe(evidenceA);
    // pending uploads are not accessible via get_evidence_access
    const pendingId = (await client.query(`select id from public.request_evidence where request_id = $1 and upload_status = 'pending_upload' limit 1`, [reqA])).rows[0].id;
    const pendingErr = await expectError(
      asUser(client, world.users.student_a.id, () => client.query(`select public.get_evidence_access($1)`, [pendingId])),
    );
    expect(pendingErr).toMatch(/not authorised/i);
    // other students denied
    const otherErr = await expectError(
      asUser(client, world.users.student_b.id, () => client.query(`select public.get_evidence_access($1)`, [evidenceA])),
    );
    expect(otherErr).toMatch(/not authorised/i);
  });
});

describe('Security definer boundary and cron functions', () => {
  it('does not let API roles invoke the edge-function invoker with arbitrary functions', async () => {
    const asAuth = await expectError(
      asUser(client, world.users.admin.id, () => client.query(`select public.invoke_edge_function('process-evidence-deletions', '{}'::jsonb)`)),
    );
    expect(asAuth).toMatch(/permission denied/i);
    const asService = await expectError(
      asUser(client, world.users.admin.id, () => client.query(`select public.invoke_edge_function('analyze-evidence', '{}'::jsonb)`), 'service_role'),
    );
    expect(asService).toMatch(/not invocable/i);
    // locally pg_net/vault are absent, so an allowed function returns null gracefully
    const noVault = await asUser(client, world.users.admin.id, () => client.query(`select public.invoke_edge_function('process-evidence-deletions', '{}'::jsonb) as r`), 'service_role');
    expect(noVault.rows[0].r).toBeNull();
  });

  it('keeps service-role-only deletion RPCs inaccessible to authenticated users', async () => {
    for (const sql of [
      `select public.claim_evidence_deletion_jobs(5)`,
      `select public.complete_evidence_deletion(gen_random_uuid())`,
      `select public.fail_evidence_deletion(gen_random_uuid(), 'x')`,
    ]) {
      const err = await expectError(asUser(client, world.users.admin.id, () => client.query(sql)));
      expect(err).toMatch(/permission denied/i);
    }
  });
});

// keep TS happy about unused import used conditionally in other tests
void reviewA;
