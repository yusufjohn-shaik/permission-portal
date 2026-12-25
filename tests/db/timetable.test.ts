import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addTimetableSlot,
  asUser,
  createOffering,
  createTestDb,
  enrollStudent,
  expectError,
  seedWorld,
  type Db,
  type World,
} from './helpers';

let client: Db;
let world: World;
let c1: { offeringId: string; courseId: string };
let slot1: string;

const asAdmin = <T>(fn: () => Promise<T>) => asUser(client, world.users.admin.id, fn);

beforeAll(async () => {
  const db = await createTestDb('pp_test_timetable');
  client = db.client;
  world = await seedWorld(client);

  c1 = await createOffering(client, {
    code: 'CS301', title: 'Data Structures', departmentId: world.departments.cse, sectionId: world.sections.cseA,
    academicYearId: world.academicYear.id, facultyId: world.users.faculty_a.id, semester: 5,
  });
  slot1 = await addTimetableSlot(client, c1.offeringId, world.users.faculty_a.id, {
    dayOfWeek: 1, periodNumber: 1, startTime: '09:00', endTime: '10:00', room: 'LH-101',
  });
}, 60000);

afterAll(async () => {
  await client.end();
});

describe('Academic structure integrity', () => {
  it('derives offering department and year of study from the section', async () => {
    // deliberately wrong department + year on insert; trigger must correct them
    const res = await asAdmin(() =>
      client.query(
        `insert into public.course_offerings (course_id, academic_year_id, section_id, department_id, year_of_study, semester)
         values ($1, $2, $3, $4, 1, 6) returning department_id, year_of_study`,
        [c1.courseId, world.academicYear.id, world.sections.cseA, world.departments.ece],
      ),
    );
    expect(res.rows[0].department_id).toBe(world.departments.cse);
    expect(res.rows[0].year_of_study).toBe(3);

    const denied = await expectError(
      asUser(client, world.users.coord_cse.id, () =>
        client.query(
          `insert into public.course_offerings (course_id, academic_year_id, section_id, department_id, year_of_study, semester)
           values ($1, $2, $3, $4, 3, 5)`,
          [c1.courseId, world.academicYear.id, world.sections.cseB, world.departments.cse],
        ),
      ),
    );
    expect(denied).toMatch(/row-level security|permission denied/i);
  });

  it('validates enrollments, faculty assignments and offered faculty for timetable slots', async () => {
    const staffEnroll = await expectError(
      asAdmin(() => client.query(`insert into public.course_enrollments (offering_id, student_id) values ($1, $2)`, [c1.offeringId, world.users.faculty_b.id])),
    );
    expect(staffEnroll).toMatch(/only student accounts/i);

    const studentAssign = await expectError(
      asAdmin(() => client.query(`insert into public.faculty_course_assignments (offering_id, faculty_id) values ($1, $2)`, [c1.offeringId, world.users.student_a.id])),
    );
    expect(studentAssign).toMatch(/only staff accounts/i);

    // faculty_ece is staff but not assigned to this offering
    const unassignedSlot = await expectError(
      asAdmin(() =>
        client.query(
          `insert into public.timetable_slots (offering_id, day_of_week, period_number, start_time, end_time, faculty_id)
           values ($1, 3, 5, '14:00', '15:00', $2)`,
          [c1.offeringId, world.users.faculty_ece.id],
        ),
      ),
    );
    expect(unassignedSlot).toMatch(/not actively assigned/i);

    // an inactive faculty assignment does not satisfy the check either
    const fresh = await createOffering(client, {
      code: 'CS399', title: 'Inactive Faculty Test', departmentId: world.departments.cse, sectionId: world.sections.cseB,
      academicYearId: world.academicYear.id, facultyId: world.users.faculty_c.id, semester: 5,
    });
    await asAdmin(() =>
      client.query(`update public.faculty_course_assignments set is_active = false, unassigned_at = now() where offering_id = $1 and faculty_id = $2`, [fresh.offeringId, world.users.faculty_c.id]),
    );
    const inactiveAssign = await expectError(
      asAdmin(() => addTimetableSlot(client, fresh.offeringId, world.users.faculty_c.id, { dayOfWeek: 4, periodNumber: 1 })),
    );
    expect(inactiveAssign).toMatch(/not actively assigned/i);

    const badSession = await expectError(
      asAdmin(() =>
        client.query(
          `insert into public.class_sessions (offering_id, session_date, period_number, start_time, end_time, faculty_id)
           values ($1, '2027-01-05', 1, '2027-01-05T09:00:00+05:30', '2027-01-05T10:00:00+05:30', $2)`,
          [c1.offeringId, world.users.student_a.id],
        ),
      ),
    );
    expect(badSession).toMatch(/must be assigned to a staff member/i);
  });

  it('prevents section and faculty timetable clashes while allowing disjoint validity windows', async () => {
    // C2: same section as C1, taught by faculty_b
    const c2 = await createOffering(client, {
      code: 'CS302', title: 'Operating Systems', departmentId: world.departments.cse, sectionId: world.sections.cseA,
      academicYearId: world.academicYear.id, facultyId: world.users.faculty_b.id, semester: 5,
    });
    // C1 already occupies CSE-A Monday period 1 -> section clash
    const sectionClash = await expectError(asAdmin(() => addTimetableSlot(client, c2.offeringId, world.users.faculty_b.id, { dayOfWeek: 1, periodNumber: 1 })));
    expect(sectionClash).toMatch(/section already has an active class/i);
    // different period is fine
    const c2Slot = await addTimetableSlot(client, c2.offeringId, world.users.faculty_b.id, { dayOfWeek: 1, periodNumber: 2, startTime: '10:00', endTime: '11:00' });
    // updating it onto period 1 must also be rejected
    const updateClash = await expectError(asAdmin(() => client.query(`update public.timetable_slots set period_number = 1 where id = $1`, [c2Slot])));
    expect(updateClash).toMatch(/section already has an active class/i);

    // C3: different section, taught by faculty_a -> faculty clash at Monday period 1
    const c3 = await createOffering(client, {
      code: 'CS303', title: 'Computer Networks', departmentId: world.departments.cse, sectionId: world.sections.cseB,
      academicYearId: world.academicYear.id, facultyId: world.users.faculty_a.id, semester: 5,
    });
    const facultyClash = await expectError(asAdmin(() => addTimetableSlot(client, c3.offeringId, world.users.faculty_a.id, { dayOfWeek: 1, periodNumber: 1 })));
    expect(facultyClash).toMatch(/faculty member already teaches/i);
    // different period is fine
    await addTimetableSlot(client, c3.offeringId, world.users.faculty_a.id, { dayOfWeek: 1, periodNumber: 3, startTime: '11:00', endTime: '12:00' });

    // Inactive slots do not participate in clashes
    const inactive = await asAdmin(() =>
      client.query<{ id: string }>(
        `insert into public.timetable_slots (offering_id, day_of_week, period_number, start_time, end_time, faculty_id, is_active)
         values ($1, 1, 1, '09:00', '10:00', $2, false) returning id`,
        [c3.offeringId, world.users.faculty_a.id],
      ),
    );
    expect(inactive.rows[0].id).toBeTruthy();

    // Disjoint validity windows for the same section/time are allowed
    const c4 = await createOffering(client, { code: 'CS304', title: 'Databases', departmentId: world.departments.cse, sectionId: world.sections.cseA, academicYearId: world.academicYear.id, facultyId: world.users.faculty_b.id, semester: 5 });
    const c5 = await createOffering(client, { code: 'CS305', title: 'Compiler Design', departmentId: world.departments.cse, sectionId: world.sections.cseA, academicYearId: world.academicYear.id, facultyId: world.users.faculty_b.id, semester: 5 });
    await addTimetableSlot(client, c4.offeringId, world.users.faculty_b.id, { dayOfWeek: 2, periodNumber: 4, startTime: '11:00', endTime: '12:00', validFrom: '2026-07-01', validTo: '2026-12-31' });
    await addTimetableSlot(client, c5.offeringId, world.users.faculty_b.id, { dayOfWeek: 2, periodNumber: 4, startTime: '11:00', endTime: '12:00', validFrom: '2027-01-01', validTo: '2027-06-30' });
    const windowClash = await expectError(
      asAdmin(() =>
        client.query(
          `insert into public.timetable_slots (offering_id, day_of_week, period_number, start_time, end_time, faculty_id, valid_from, valid_to)
           values ($1, 2, 4, '11:00', '12:00', $2, '2026-12-15', '2027-01-15')`,
          [c4.offeringId, world.users.faculty_b.id],
        ),
      ),
    );
    expect(windowClash).toMatch(/section already has an active class/i);
  });
});

describe('Class session generation and holidays', () => {
  it('generates sessions from active timetable slots in the college timezone, idempotently', async () => {
    // C1 has a single Monday 09:00-10:00 slot. Jan 2027 Mondays: 4, 11, 18, 25.
    const count = await asAdmin(() => client.query(`select public.generate_class_sessions($1, '2027-01-04', '2027-01-31') as n`, [c1.offeringId]));
    expect(count.rows[0].n).toBe(4);

    const sessions = await client.query(
      `select session_date::text as d, period_number, room, faculty_id,
              to_char(start_time at time zone 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI') as ist_start,
              to_char(end_time at time zone 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI') as ist_end, status
         from public.class_sessions where offering_id = $1 order by session_date`,
      [c1.offeringId],
    );
    expect(sessions.rows.map((r) => r.d)).toEqual(['2027-01-04', '2027-01-11', '2027-01-18', '2027-01-25']);
    expect(sessions.rows[0].ist_start).toBe('2027-01-04 09:00');
    expect(sessions.rows[0].ist_end).toBe('2027-01-04 10:00');
    expect(sessions.rows[0].room).toBe('LH-101');
    expect(sessions.rows[0].faculty_id).toBe(world.users.faculty_a.id);
    expect(sessions.rows.every((r) => r.status === 'scheduled')).toBe(true);

    // running again creates nothing
    const again = await asAdmin(() => client.query(`select public.generate_class_sessions($1, '2027-01-04', '2027-01-31') as n`, [c1.offeringId]));
    expect(again.rows[0].n).toBe(0);
  });

  it('only allows super admins and validates the date range', async () => {
    const denied = await expectError(
      asUser(client, world.users.coord_cse.id, () => client.query(`select public.generate_class_sessions($1, '2027-02-01', '2027-02-28')`, [c1.offeringId])),
    );
    expect(denied).toMatch(/only super admins/i);
    const denied2 = await expectError(
      asUser(client, world.users.faculty_a.id, () => client.query(`select public.generate_class_sessions($1, '2027-02-01', '2027-02-28')`, [c1.offeringId])),
    );
    expect(denied2).toMatch(/only super admins/i);
    const badRange = await expectError(asAdmin(() => client.query(`select public.generate_class_sessions($1, '2027-02-28', '2027-02-01')`, [c1.offeringId])));
    expect(badRange).toMatch(/valid date range/i);
    const tooWide = await expectError(asAdmin(() => client.query(`select public.generate_class_sessions($1, '2027-01-01', '2028-06-01')`, [c1.offeringId])));
    expect(tooWide).toMatch(/cannot exceed 366 days/i);
    const missing = await expectError(asAdmin(() => client.query(`select public.generate_class_sessions('00000000-0000-0000-0000-000000000000', '2027-01-01', '2027-01-31')`)));
    expect(missing).toMatch(/offering not found/i);
  });

  it('skips and cancels sessions for college-wide and department holidays', async () => {
    // college-wide holiday on Jan 11 and CSE holiday on Jan 18
    await asAdmin(() => client.query(`insert into public.holidays (holiday_date, name) values ('2027-01-11', 'National Holiday')`));
    await asAdmin(() =>
      client.query(`insert into public.holidays (holiday_date, name, department_id) values ('2027-01-18', 'CSE Department Day', $1)`, [world.departments.cse]),
    );
    // ECE-only holiday on Jan 25 must not affect CSE
    await asAdmin(() =>
      client.query(`insert into public.holidays (holiday_date, name, department_id) values ('2027-01-25', 'ECE Tech Day', $1)`, [world.departments.ece]),
    );

    const rows = await client.query(
      `select session_date::text as d, status, cancellation_reason from public.class_sessions where offering_id = $1 order by session_date`,
      [c1.offeringId],
    );
    const byDate = Object.fromEntries(rows.rows.map((r) => [r.d, r]));
    expect(byDate['2027-01-11'].status).toBe('holiday');
    expect(byDate['2027-01-11'].cancellation_reason).toContain('National Holiday');
    expect(byDate['2027-01-18'].status).toBe('holiday');
    expect(byDate['2027-01-18'].cancellation_reason).toContain('CSE Department Day');
    // ECE holiday was inserted after the CSE session existed -> CSE session stays scheduled
    expect(byDate['2027-01-04'].status).toBe('scheduled');
    expect(byDate['2027-01-25'].status).toBe('scheduled');

    // regenerating skips holiday dates entirely and does not duplicate existing sessions
    const count = await asAdmin(() => client.query(`select public.generate_class_sessions($1, '2027-01-04', '2027-02-28') as n`, [c1.offeringId]));
    // Feb 2027 Mondays: 1, 8, 15, 22
    expect(count.rows[0].n).toBe(4);
    const total = (await client.query(`select count(*)::int as c from public.class_sessions where offering_id = $1`, [c1.offeringId])).rows[0].c;
    expect(total).toBe(8);

    // non-admins cannot create holidays
    const denied = await expectError(
      asUser(client, world.users.coord_cse.id, () => client.query(`insert into public.holidays (holiday_date, name) values ('2027-03-01', 'Forged')`)),
    );
    expect(denied).toMatch(/row-level security/i);
  });

  it('uses the configured college timezone when generating sessions', async () => {
    const c6 = await createOffering(client, {
      code: 'CS306', title: 'Software Engineering', departmentId: world.departments.cse, sectionId: world.sections.cseB,
      academicYearId: world.academicYear.id, facultyId: world.users.faculty_c.id, semester: 5,
    });
    await addTimetableSlot(client, c6.offeringId, world.users.faculty_c.id, { dayOfWeek: 3, periodNumber: 6, startTime: '14:00', endTime: '15:00', room: 'LH-205' });
    await asAdmin(() => client.query(`update public.app_settings set value = '"UTC"'::jsonb where key = 'college_timezone'`));
    try {
      const n = await asAdmin(() => client.query(`select public.generate_class_sessions($1, '2027-01-04', '2027-01-10') as n`, [c6.offeringId]));
      expect(n.rows[0].n).toBe(1); // Wednesday Jan 6
      const row = (await client.query(
        `select to_char(start_time at time zone 'UTC', 'YYYY-MM-DD HH24:MI') as utc_start,
                extract(epoch from start_time)::bigint as epoch
           from public.class_sessions where offering_id = $1`,
        [c6.offeringId],
      )).rows[0];
      expect(row.utc_start).toBe('2027-01-06 14:00');
      expect(Number(row.epoch)).toBe(Date.parse('2027-01-06T14:00:00Z') / 1000);
    } finally {
      await asAdmin(() => client.query(`update public.app_settings set value = '"Asia/Kolkata"'::jsonb where key = 'college_timezone'`));
    }
  });
});

describe('Faculty reassignment', () => {
  it('moves timetable slots and future scheduled sessions, keeps history, and is admin-only', async () => {
    const before = await client.query(`select session_date::text as d, faculty_id, status from public.class_sessions where offering_id = $1 order by session_date`, [c1.offeringId]);
    const earlier = before.rows.filter((r) => r.d < '2027-02-01');
    const later = before.rows.filter((r) => r.d >= '2027-02-01');

    // non-admin denied
    const denied = await expectError(
      asUser(client, world.users.coord_cse.id, () =>
        client.query(`select public.reassign_offering_faculty($1, $2, $3, '2027-02-01')`, [c1.offeringId, world.users.faculty_a.id, world.users.faculty_b.id]),
      ),
    );
    expect(denied).toMatch(/only super admins/i);

    const res = await asAdmin(() =>
      client.query(`select public.reassign_offering_faculty($1, $2, $3, '2027-02-01') as r`, [c1.offeringId, world.users.faculty_a.id, world.users.faculty_b.id]),
    );
    expect(res.rows[0].r).toEqual({ slots_updated: 1, sessions_updated: 4 });
    void earlier;
    void later;

    const after = await client.query(
      `select session_date::text as d, faculty_id, status from public.class_sessions where offering_id = $1 and status = 'scheduled' order by session_date`,
      [c1.offeringId],
    );
    // sessions before Feb 1 remain with faculty_a; all scheduled Feb sessions move to faculty_b
    for (const row of after.rows) {
      if (row.d < '2027-02-01') expect(row.faculty_id).toBe(world.users.faculty_a.id);
      else expect(row.faculty_id).toBe(world.users.faculty_b.id);
    }
    expect(after.rows.filter((r) => r.d >= '2027-02-01').length).toBe(4);

    const assignments = (await client.query(
      `select faculty_id, is_active, unassigned_at from public.faculty_course_assignments where offering_id = $1 order by is_active desc`,
      [c1.offeringId],
    )).rows;
    expect(assignments.find((a) => a.faculty_id === world.users.faculty_a.id)).toMatchObject({ is_active: false });
    expect(assignments.find((a) => a.faculty_id === world.users.faculty_b.id)).toMatchObject({ is_active: true, unassigned_at: null });
    const slot = (await client.query(`select faculty_id from public.timetable_slots where id = $1`, [slot1])).rows[0];
    expect(slot.faculty_id).toBe(world.users.faculty_b.id);

    const audit = (await client.query(`select * from public.admin_audit_logs where action = 'offering.faculty_reassigned' and entity_id = $1`, [c1.offeringId])).rows;
    expect(audit).toHaveLength(1);
    expect(audit[0].metadata).toMatchObject({ from_faculty_id: world.users.faculty_a.id, to_faculty_id: world.users.faculty_b.id, slots_updated: 1, sessions_updated: 4 });

    // outgoing faculty is no longer actively assigned -> cannot be reassigned again as "from"
    const again = await expectError(
      asAdmin(() => client.query(`select public.reassign_offering_faculty($1, $2, $3, '2027-03-01')`, [c1.offeringId, world.users.faculty_a.id, world.users.faculty_c.id])),
    );
    expect(again).toMatch(/not actively assigned/i);
    const same = await expectError(
      asAdmin(() => client.query(`select public.reassign_offering_faculty($1, $2, $2, '2027-03-01')`, [c1.offeringId, world.users.faculty_b.id])),
    );
    expect(same).toMatch(/two different faculty/i);
    const badDate = await expectError(
      asAdmin(() => client.query(`select public.reassign_offering_faculty($1, $2, $3, null)`, [c1.offeringId, world.users.faculty_b.id, world.users.faculty_c.id])),
    );
    expect(badDate).toMatch(/effective date is required/i);
    const badOffering = await expectError(
      asAdmin(() => client.query(`select public.reassign_offering_faculty('00000000-0000-0000-0000-000000000000', $1, $2, '2027-03-01')`, [world.users.faculty_b.id, world.users.faculty_c.id])),
    );
    expect(badOffering).toMatch(/offering not found/i);

    // the new faculty now sees the offering sessions; the old faculty no longer sees future ones
    const fbSessions = (await asUser(client, world.users.faculty_b.id, () => client.query(`select count(*)::int as c from public.class_sessions where offering_id = $1 and session_date >= '2027-02-01'`, [c1.offeringId]))).rows[0].c;
    expect(fbSessions).toBe(4);
    // faculty_a still sees sessions before Feb 1 (Jan 4) but not the reassigned future ones
    const faFuture = (await asUser(client, world.users.faculty_a.id, () => client.query(`select count(*)::int as c from public.class_sessions where offering_id = $1 and session_date >= '2027-02-01'`, [c1.offeringId]))).rows[0].c;
    expect(faFuture).toBe(0);
    const faPast = (await asUser(client, world.users.faculty_a.id, () => client.query(`select count(*)::int as c from public.class_sessions where offering_id = $1 and session_date < '2027-02-01'`, [c1.offeringId]))).rows[0].c;
    // Jan 4 + Jan 11 (holiday) + Jan 18 (holiday) + Jan 25 all remain assigned to faculty_a
    expect(faPast).toBe(4);
  });
});
