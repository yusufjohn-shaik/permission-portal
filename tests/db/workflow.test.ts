import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addStoredEvidence,
  asUser,
  createDraft,
  createSubmittedRequest,
  createTestDb,
  createUser,
  decide,
  expectError,
  getRequest,
  openClient,
  requestPayload,
  seedWorld,
  submitRequest,
  type Db,
  type World,
} from './helpers';

const DB_NAME = 'pp_test_workflow';

let client: Db;
let url: string;
let world: World;

beforeAll(async () => {
  const db = await createTestDb(DB_NAME);
  client = db.client;
  url = db.url;
  world = await seedWorld(client);
}, 60000);

afterAll(async () => {
  await client.end();
});

const hackathon = () => world.permissionTypes.hackathon;
const workshop = () => world.permissionTypes.workshop;
const internship = () => world.permissionTypes.internship;

describe('Approval workflow engine', () => {
  it('routes a short request through coordinator approval only', async () => {
    const reqId = await createSubmittedRequest(client, world.users.student_a.id, hackathon(), requestPayload());

    let req = await getRequest(client, reqId);
    expect(req.status).toBe('awaiting_coordinator');
    expect(req.requires_dy_hod).toBe(false);
    expect(Number(req.requested_duration_hours)).toBe(8);
    expect(req.policy_snapshot.dy_hod_threshold_hours).toBe(48);
    expect(req.policy_snapshot.attendance_treatment).toBe('notify_only');
    expect(req.policy_snapshot.coordinator_approval_required).toBe(true);

    const result = await decide(client, world.users.coord_cse.id, reqId, 'approved', 'Looks genuine');
    expect(result.status).toBe('approved');
    expect(result.current_step).toBe(1);

    req = await getRequest(client, reqId);
    expect(req.final_decision_stage).toBe('coordinator');
    expect(req.final_decided_by).toBe(world.users.coord_cse.id);
    expect(req.final_decided_at).not.toBeNull();

    const steps = (await client.query(`select * from public.approval_steps where request_id = $1 order by step_number`, [reqId])).rows;
    expect(steps).toHaveLength(1);
    expect(steps[0].stage).toBe('coordinator');
    expect(steps[0].status).toBe('approved');
    expect(steps[0].decided_by_role).toBe('coordinator');
    expect(steps[0].decision_remarks).toBe('Looks genuine');

    const events = (await client.query(`select event_type from public.request_events where request_id = $1 order by id`, [reqId])).rows.map((r) => r.event_type);
    expect(events).toEqual(expect.arrayContaining(['request_submitted', 'step_coordinator_approved', 'request_approved', 'evidence_deletion_queued']));

    // Final approval queues immediate evidence deletion in the same transaction
    const jobs = (await client.query(`select * from public.evidence_deletion_jobs where request_id = $1`, [reqId])).rows;
    expect(jobs).toHaveLength(1);
    expect(jobs[0].reason).toBe('final_approved');
    expect(jobs[0].status).toBe('pending');
    const ev = (await client.query(`select upload_status from public.request_evidence where request_id = $1`, [reqId])).rows;
    expect(ev[0].upload_status).toBe('deletion_queued');

    const notifications = (await client.query(`select template, recipient_id from public.notification_outbox where request_id = $1`, [reqId])).rows;
    expect(notifications.map((n) => n.template)).toEqual(
      expect.arrayContaining(['request_submitted', 'coordinator_review_required', 'final_approved']),
    );
    expect(notifications.some((n) => n.template === 'coordinator_review_required' && n.recipient_id === world.users.coord_cse.id)).toBe(true);
    // category-scoped coordinator for workshop must NOT receive hackathon notifications
    expect(notifications.some((n) => n.template === 'coordinator_review_required' && n.recipient_id === world.users.coord_workshop.id)).toBe(false);
  });

  it('escalates requests longer than the configured threshold to the Deputy HOD', async () => {
    const reqId = await createSubmittedRequest(
      client,
      world.users.student_a.id,
      hackathon(),
      requestPayload({ permission_end: '2027-01-12T17:00:00+05:30' }), // 56 hours > 48
    );
    let req = await getRequest(client, reqId);
    expect(Number(req.requested_duration_hours)).toBe(56);
    expect(req.requires_dy_hod).toBe(true);

    // D-HOD cannot act before the coordinator
    const early = await expectError(decide(client, world.users.dyhod_cse.id, reqId, 'approved', 'ok'));
    expect(early).toMatch(/not an assigned coordinator/i);

    const afterCoord = await decide(client, world.users.coord_cse.id, reqId, 'approved', 'Forwarding to DHOD');
    expect(afterCoord.status).toBe('awaiting_dy_hod');
    expect(afterCoord.current_step).toBe(2);

    let steps = (await client.query(`select * from public.approval_steps where request_id = $1 order by step_number`, [reqId])).rows;
    expect(steps).toHaveLength(2);
    expect(steps[1].stage).toBe('dy_hod');
    expect(steps[1].status).toBe('pending');

    // Evidence must not be deleted while D-HOD review is pending
    expect((await client.query(`select count(*)::int as c from public.evidence_deletion_jobs where request_id = $1`, [reqId])).rows[0].c).toBe(0);

    // Coordinator cannot answer the D-HOD step
    const coordAgain = await expectError(decide(client, world.users.coord_cse.id, reqId, 'approved', 'again'));
    expect(coordAgain).toMatch(/not an authorised Deputy HOD/i);

    const final = await decide(client, world.users.dyhod_cse.id, reqId, 'approved', 'Approved by DHOD');
    expect(final.status).toBe('approved');
    req = await getRequest(client, reqId);
    expect(req.final_decision_stage).toBe('dy_hod');
    expect(req.final_decided_by).toBe(world.users.dyhod_cse.id);

    steps = (await client.query(`select * from public.approval_steps where request_id = $1 order by step_number`, [reqId])).rows;
    expect(steps[1].status).toBe('approved');
    expect(steps[1].decided_by_role).toBe('dy_hod');

    const jobs = (await client.query(`select * from public.evidence_deletion_jobs where request_id = $1`, [reqId])).rows;
    expect(jobs).toHaveLength(1);
    expect(jobs[0].reason).toBe('final_approved');

    const notifications = (await client.query(`select template, recipient_id from public.notification_outbox where request_id = $1`, [reqId])).rows;
    expect(notifications.map((n) => n.template)).toEqual(
      expect.arrayContaining(['request_submitted', 'coordinator_review_required', 'coordinator_approved', 'dy_hod_review_required', 'final_approved']),
    );
    expect(notifications.some((n) => n.template === 'dy_hod_review_required' && n.recipient_id === world.users.dyhod_cse.id)).toBe(true);
  });

  it('uses the requested permission duration, not the advertised event duration, and treats threshold as inclusive', async () => {
    // Event spans 5 days but permission is exactly 48h -> not escalated (<= threshold)
    const atThreshold = await createSubmittedRequest(
      client,
      world.users.student_a.id,
      hackathon(),
      requestPayload({ permission_start: '2027-01-10T09:00:00+05:30', permission_end: '2027-01-12T09:00:00+05:30' }),
    );
    expect((await getRequest(client, atThreshold)).requires_dy_hod).toBe(false);

    // 48h 1min -> escalated
    const overThreshold = await createSubmittedRequest(
      client,
      world.users.student_a.id,
      hackathon(),
      requestPayload({ permission_start: '2027-01-10T09:00:00+05:30', permission_end: '2027-01-12T09:01:00+05:30' }),
    );
    expect((await getRequest(client, overThreshold)).requires_dy_hod).toBe(true);

    // Workshop threshold is 24h
    const workshopReq = await createSubmittedRequest(
      client,
      world.users.student_a.id,
      workshop(),
      requestPayload({
        title: 'Robotics Workshop',
        reason: 'Attending a two day robotics workshop at the regional centre.',
        permission_start: '2027-02-01T09:00:00+05:30',
        permission_end: '2027-02-02T10:00:00+05:30', // 25h
        custom_fields: { registration_confirmation: 'REG-9911', mode: 'offline' },
      }),
    );
    expect((await getRequest(client, workshopReq)).requires_dy_hod).toBe(true);
  });

  it('requires mandatory remarks for rejection and schedules retention-based deletion', async () => {
    const reqId = await createSubmittedRequest(client, world.users.student_a.id, hackathon(), requestPayload());

    const noRemarks = await expectError(decide(client, world.users.coord_cse.id, reqId, 'rejected', null));
    expect(noRemarks).toMatch(/Rejection remarks are mandatory/i);
    const blankRemarks = await expectError(decide(client, world.users.coord_cse.id, reqId, 'rejected', '   '));
    expect(blankRemarks).toMatch(/Rejection remarks are mandatory/i);
    expect((await getRequest(client, reqId)).status).toBe('awaiting_coordinator');

    const result = await decide(client, world.users.coord_cse.id, reqId, 'rejected', 'Evidence does not match the event dates');
    expect(result.status).toBe('rejected');

    const req = await getRequest(client, reqId);
    expect(req.final_decided_by).toBe(world.users.coord_cse.id);
    const step = (await client.query(`select * from public.approval_steps where request_id = $1`, [reqId])).rows[0];
    expect(step.status).toBe('rejected');
    expect(step.decision_remarks).toBe('Evidence does not match the event dates');

    // Evidence is retained for the appeal window and scheduled for later deletion
    const ev = (await client.query(`select upload_status from public.request_evidence where request_id = $1`, [reqId])).rows[0];
    expect(ev.upload_status).toBe('stored');
    const job = (await client.query(`select *, extract(epoch from (run_after - now())) / 86400 as days_left from public.evidence_deletion_jobs where request_id = $1`, [reqId])).rows[0];
    expect(job.reason).toBe('rejected_retention');
    expect(job.status).toBe('pending');
    // default retention is 30 days
    const days = Number(job.days_left);
    expect(days).toBeGreaterThan(29.9);
    expect(days).toBeLessThanOrEqual(30.01);

    const rejectedNotice = (await client.query(`select payload from public.notification_outbox where request_id = $1 and template = 'request_rejected'`, [reqId])).rows;
    expect(rejectedNotice).toHaveLength(1);
    expect(rejectedNotice[0].payload.remarks).toContain('Evidence does not match');
  });

  it('supports Deputy HOD rejection with mandatory remarks', async () => {
    const reqId = await createSubmittedRequest(
      client,
      world.users.student_a.id,
      hackathon(),
      requestPayload({ permission_end: '2027-01-12T17:00:00+05:30' }),
    );
    await decide(client, world.users.coord_cse.id, reqId, 'approved', 'ok');
    const bad = await expectError(decide(client, world.users.dyhod_cse.id, reqId, 'rejected', ''));
    expect(bad).toMatch(/Rejection remarks are mandatory/i);

    const result = await decide(client, world.users.dyhod_cse.id, reqId, 'rejected', 'Missing approved travel plan');
    expect(result.status).toBe('rejected');
    const req = await getRequest(client, reqId);
    expect(req.final_decision_stage).toBe('dy_hod');
    const steps = (await client.query(`select * from public.approval_steps where request_id = $1 order by step_number`, [reqId])).rows;
    expect(steps.map((s) => s.status)).toEqual(['approved', 'rejected']);
  });

  it('blocks duplicate and concurrent approvals', async () => {
    const reqId = await createSubmittedRequest(client, world.users.student_a.id, hackathon(), requestPayload());
    await decide(client, world.users.coord_cse.id, reqId, 'approved', 'first');
    const duplicate = await expectError(decide(client, world.users.coord_cse.id, reqId, 'approved', 'second'));
    expect(duplicate).toMatch(/not awaiting a decision/i);
    const duplicateReject = await expectError(decide(client, world.users.coord_cse.id, reqId, 'rejected', 'too late'));
    expect(duplicateReject).toMatch(/not awaiting a decision/i);

    // Concurrency: two coordinators race to approve the same request
    const coord2 = await openClient(url);
    const reqId2 = await createSubmittedRequest(client, world.users.student_b.id, hackathon(), requestPayload());
    try {
      const results = await Promise.allSettled([
        asUser(client, world.users.coord_cse.id, () => client.query(`select public.decide_permission_request($1, 'approved', 'A')`, [reqId2])),
        asUser(coord2, world.users.coord_cse.id, () => coord2.query(`select public.decide_permission_request($1, 'approved', 'B')`, [reqId2])),
      ]);
      const fulfilled = results.filter((r) => r.status === 'fulfilled');
      const rejected = results.filter((r) => r.status === 'rejected') as PromiseRejectedResult[];
      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      expect(String(rejected[0].reason?.message)).toMatch(/not awaiting a decision/i);

      const steps = (await client.query(`select * from public.approval_steps where request_id = $1`, [reqId2])).rows;
      expect(steps).toHaveLength(1);
      expect(steps[0].status).toBe('approved');
      const approvedEvents = (await client.query(`select count(*)::int as c from public.request_events where request_id = $1 and event_type = 'request_approved'`, [reqId2])).rows[0].c;
      expect(approvedEvents).toBe(1);
    } finally {
      await coord2.end();
    }
  });

  it('lets students withdraw only while eligible and discards drafts', async () => {
    const type = hackathon();
    // draft discard
    const draftId = await createDraft(client, world.users.student_b.id, type, requestPayload());
    await addStoredEvidence(client, draftId, world.users.student_b.id);
    const discarded = await asUser(client, world.users.student_b.id, () => client.query(`select * from public.withdraw_permission_request($1)`, [draftId]));
    expect(discarded.rows[0].status).toBe('withdrawn');
    expect(discarded.rows[0].withdrawn_at).not.toBeNull();
    const draftJobs = (await client.query(`select reason from public.evidence_deletion_jobs where request_id = $1`, [draftId])).rows;
    expect(draftJobs[0].reason).toBe('withdrawn_retention');

    // pending withdrawal before decision
    const pendingId = await createSubmittedRequest(client, world.users.student_b.id, type, requestPayload());
    const withdrawn = await asUser(client, world.users.student_b.id, () => client.query(`select * from public.withdraw_permission_request($1)`, [pendingId]));
    expect(withdrawn.rows[0].status).toBe('withdrawn');
    const step = (await client.query(`select * from public.approval_steps where request_id = $1`, [pendingId])).rows[0];
    expect(step.status).toBe('cancelled');
    const events = (await client.query(`select event_type from public.request_events where request_id = $1`, [pendingId])).rows.map((r) => r.event_type);
    expect(events).toContain('withdrawn');
    const notes = (await client.query(`select template from public.notification_outbox where request_id = $1`, [pendingId])).rows.map((r) => r.template);
    expect(notes).toContain('withdrawn');
    const jobs = (await client.query(`select reason from public.evidence_deletion_jobs where request_id = $1`, [pendingId])).rows;
    expect(jobs[0].reason).toBe('withdrawn_retention');

    // cannot withdraw after coordinator acted (escalated to D-HOD)
    const escalatedId = await createSubmittedRequest(
      client,
      world.users.student_b.id,
      type,
      requestPayload({ permission_end: '2027-01-12T17:00:00+05:30' }),
    );
    await decide(client, world.users.coord_cse.id, escalatedId, 'approved', 'ok');
    const late = await expectError(asUser(client, world.users.student_b.id, () => client.query(`select public.withdraw_permission_request($1)`, [escalatedId])));
    expect(late).toMatch(/can be withdrawn/i);

    // cannot withdraw an approved request
    const approvedId = await createSubmittedRequest(client, world.users.student_b.id, type, requestPayload());
    await decide(client, world.users.coord_cse.id, approvedId, 'approved', 'ok');
    const lateWithdraw = await expectError(asUser(client, world.users.student_b.id, () => client.query(`select public.withdraw_permission_request($1)`, [approvedId])));
    expect(lateWithdraw).toMatch(/can be withdrawn/i);

    // another student cannot withdraw someone else's request
    const otherId = await createSubmittedRequest(client, world.users.student_a.id, type, requestPayload());
    const notOwner = await expectError(asUser(client, world.users.student_b.id, () => client.query(`select public.withdraw_permission_request($1)`, [otherId])));
    expect(notOwner).toMatch(/your own requests/i);
  });

  it('enforces edit eligibility rules and keeps the submitted policy snapshot', async () => {
    const reqId = await createSubmittedRequest(client, world.users.student_a.id, hackathon(), requestPayload());
    // Student edits while awaiting coordinator (no decision yet): changing the
    // duration beyond the SNAPSHOT threshold (48h) recalculates escalation.
    const edited = await asUser(client, world.users.student_a.id, () =>
      client.query(`select * from public.update_permission_request($1, $2::jsonb)`, [
        reqId,
        JSON.stringify({
          ...requestPayload({ permission_end: '2027-01-12T17:00:00+05:30', title: 'National Hackathon 2027 (updated)' }),
          permission_type_id: hackathon(),
        }),
      ]),
    );
    expect(edited.rows[0].title).toBe('National Hackathon 2027 (updated)');
    expect(edited.rows[0].requires_dy_hod).toBe(true);
    expect(edited.rows[0].status).toBe('awaiting_coordinator');
    const events = (await client.query(`select event_type from public.request_events where request_id = $1`, [reqId])).rows.map((r) => r.event_type);
    expect(events).toContain('request_updated');

    // Once the coordinator has approved (now awaiting D-HOD), editing is blocked
    await decide(client, world.users.coord_cse.id, reqId, 'approved', 'ok');
    const locked = await expectError(
      asUser(client, world.users.student_a.id, () =>
        client.query(`select public.update_permission_request($1, $2::jsonb)`, [
          reqId,
          JSON.stringify({ ...requestPayload(), permission_type_id: hackathon() }),
        ]),
      ),
    );
    expect(locked).toMatch(/can no longer be edited/i);

    // A student cannot edit another student's draft
    const otherDraft = await createDraft(client, world.users.student_b.id, hackathon(), requestPayload());
    const stolen = await expectError(
      asUser(client, world.users.student_a.id, () =>
        client.query(`select public.save_permission_draft($1::jsonb, $2)`, [JSON.stringify({ ...requestPayload(), permission_type_id: hackathon() }), otherDraft]),
      ),
    );
    expect(stolen).toMatch(/only modify your own/i);
  });

  it('keeps policy snapshots stable when the admin later changes the policy', async () => {
    // Existing request captured threshold 48h with a 30h duration -> no escalation
    const existingId = await createSubmittedRequest(
      client,
      world.users.student_c.id,
      hackathon(),
      requestPayload({ permission_start: '2027-03-01T09:00:00+05:30', permission_end: '2027-03-02T15:00:00+05:30' }), // 30h
    );
    expect((await getRequest(client, existingId)).requires_dy_hod).toBe(false);

    // Admin lowers the threshold to 10h (allowed via RLS for super admin)
    await asUser(client, world.users.admin.id, () =>
      client.query(`update public.approval_policies set dy_hod_threshold_hours = 10, attendance_treatment = 'od_eligible' where permission_type_id = $1`, [hackathon()]),
    );

    // Existing request is unchanged and still goes straight to final approval on coordinator approval
    const existing = await getRequest(client, existingId);
    expect(existing.requires_dy_hod).toBe(false);
    expect(existing.policy_snapshot.dy_hod_threshold_hours).toBe(48);
    expect(existing.policy_snapshot.attendance_treatment).toBe('notify_only');

    // New request picks up the new policy and escalates at 30h
    const newId = await createSubmittedRequest(
      client,
      world.users.student_c.id,
      hackathon(),
      requestPayload({ permission_start: '2027-03-05T09:00:00+05:30', permission_end: '2027-03-06T15:00:00+05:30' }),
    );
    const fresh = await getRequest(client, newId);
    expect(fresh.requires_dy_hod).toBe(true);
    expect(fresh.policy_snapshot.dy_hod_threshold_hours).toBe(10);
    expect(fresh.policy_snapshot.attendance_treatment).toBe('od_eligible');

    // Existing pending request edited after the policy change still uses its snapshot (48h)
    const edit = await asUser(client, world.users.student_c.id, () =>
      client.query(`select * from public.update_permission_request($1, $2::jsonb)`, [
        existingId,
        JSON.stringify({
          ...requestPayload({ permission_start: '2027-03-01T09:00:00+05:30', permission_end: '2027-03-02T15:00:00+05:30' }),
          permission_type_id: hackathon(),
        }),
      ]),
    );
    expect(edit.rows[0].requires_dy_hod).toBe(false);
    expect(edit.rows[0].policy_snapshot.dy_hod_threshold_hours).toBe(48);

    // Restore policy for later tests
    await asUser(client, world.users.admin.id, () =>
      client.query(`update public.approval_policies set dy_hod_threshold_hours = 48, attendance_treatment = 'notify_only' where permission_type_id = $1`, [hackathon()]),
    );
  });

  it('validates payloads, required dynamic fields, evidence and coordinator availability on submit', async () => {
    const type = hackathon();
    // draft requires basic fields, but strict checks happen at submit
    const shortReasonDraft = await createDraft(client, world.users.student_a.id, type, requestPayload({ reason: 'short' }));
    const shortReason = await expectError(submitRequest(client, world.users.student_a.id, shortReasonDraft));
    expect(shortReason).toMatch(/Reason must be at least 10 characters/);

    // evidence is required for hackathon
    const noEvidence = await createDraft(client, world.users.student_a.id, type, requestPayload());
    const evErr = await expectError(submitRequest(client, world.users.student_a.id, noEvidence));
    expect(evErr).toMatch(/supporting document is required/i);

    // pending upload blocks submission
    await client.query(
      `insert into public.request_evidence (request_id, student_id, storage_path, declared_mime_type, size_bytes, upload_status)
       values ($1, $2, $3, 'image/png', 1000, 'pending_upload')`,
      [noEvidence, world.users.student_a.id, `${world.users.student_a.id}/${noEvidence}/pending.png`],
    );
    const pendingErr = await expectError(submitRequest(client, world.users.student_a.id, noEvidence));
    expect(pendingErr).toMatch(/still uploading/i);
    expect((await getRequest(client, noEvidence)).status).toBe('draft');

    // required dynamic field (internship.organization)
    const missingField = await createDraft(client, world.users.student_a.id, internship(), requestPayload({
      title: 'Summer Internship at Acme',
      reason: 'Selected for a six week summer internship at Acme Corp.',
      custom_fields: { internship_mode: 'remote' },
    }));
    await addStoredEvidence(client, missingField, world.users.student_a.id);
    const fieldErr = await expectError(submitRequest(client, world.users.student_a.id, missingField));
    expect(fieldErr).toMatch(/Organisation \/ Company is required/i);

    // invalid select option is rejected, and unknown keys are silently dropped
    const badSelectErr = await expectError(createDraft(client, world.users.student_a.id, internship(), requestPayload({
      title: 'Summer Internship at Acme',
      reason: 'Selected for a six week summer internship at Acme Corp.',
      custom_fields: { organization: 'Acme', internship_mode: 'telepathy' },
    })));
    expect(badSelectErr).toMatch(/Internship Mode has an invalid option/i);

    const sanitized = await createDraft(client, world.users.student_a.id, internship(), requestPayload({
      title: 'Summer Internship at Acme',
      reason: 'Selected for a six week summer internship at Acme Corp.',
      custom_fields: { organization: 'Acme', internship_mode: 'remote', injected: '<script>alert(1)</script>' },
    }));
    const storedSanitized = await getRequest(client, sanitized);
    expect(storedSanitized.custom_fields).toEqual({ organization: 'Acme', internship_mode: 'remote' });

    // end before start
    const badRange = await expectError(createDraft(client, world.users.student_a.id, type, requestPayload({ permission_end: '2027-01-10T08:00:00+05:30' })));
    expect(badRange).toMatch(/Permission end must be after permission start/i);

    // duration beyond maximum (90 days)
    const tooLong = await expectError(createDraft(client, world.users.student_a.id, type, requestPayload({ permission_end: '2027-06-10T08:00:00+05:30' })));
    expect(tooLong).toMatch(/exceeds the maximum allowed/i);

    // no coordinator for the student's department: a request cannot be submitted into limbo
    const mech = (await client.query<{ id: string }>(`insert into public.departments (name, code) values ('Mechanical Engineering', 'MECH') returning id`)).rows[0].id;
    const mechSection = (await client.query<{ id: string }>(`insert into public.sections (department_id, academic_year_id, year_of_study, name) values ($1, $2, 2, 'A') returning id`, [mech, world.academicYear.id])).rows[0].id;
    const mechStudent = await createUser(client, {
      key: 'student_mech', email: 'student.mech@college.edu', full_name: 'Mohan MechStudent', account_type: 'student',
      department_id: mech, section_id: mechSection, roll_number: 'MECH-201',
    });
    const orphan = await createDraft(client, mechStudent.id, type, requestPayload({ title: 'Mech Hackathon Participation', reason: 'Participating in a national hackathon with the college team.' }));
    await addStoredEvidence(client, orphan, mechStudent.id);
    const orphanErr = await expectError(submitRequest(client, mechStudent.id, orphan));
    expect(orphanErr).toMatch(/No permission coordinator is currently assigned/i);

    // a student cannot use a category that is inactive / unknown
    const unknown = await expectError(createDraft(client, world.users.student_a.id, '00000000-0000-0000-0000-000000000000', requestPayload()));
    expect(unknown).toMatch(/not available/i);

    // students cannot call the admin RPCs and staff-only helpers cannot be invoked via app schema (not exposed)
    const escalate = await expectError(
      asUser(client, world.users.student_a.id, () =>
        client.query(`select public.admin_grant_role($1, 'super_admin', null, null)`, [world.users.student_a.id]),
      ),
    );
    expect(escalate).toMatch(/Only super admins/i);
  });

  it('allows audited super admin overrides only with a reason and only for pending requests', async () => {
    const reqId = await createSubmittedRequest(
      client,
      world.users.student_a.id,
      hackathon(),
      requestPayload({ permission_end: '2027-01-12T17:00:00+05:30' }),
    );
    // non-admin cannot override
    const denied = await expectError(
      asUser(client, world.users.coord_cse.id, () => client.query(`select public.admin_override_request($1, 'approved', 'coordinator trying override', null)`, [reqId])),
    );
    expect(denied).toMatch(/Only a super admin/i);

    // reason required
    const noReason = await expectError(
      asUser(client, world.users.admin.id, () => client.query(`select public.admin_override_request($1, 'approved', 'no', null)`, [reqId])),
    );
    expect(noReason).toMatch(/override reason/i);

    const res = await asUser(client, world.users.admin.id, () =>
      client.query(`select * from public.admin_override_request($1, 'approved', 'Principal approved directly for national representation', 'Verified offline')`, [reqId]),
    );
    expect(res.rows[0].status).toBe('approved');
    const step = (await client.query(`select * from public.approval_steps where request_id = $1`, [reqId])).rows[0];
    expect(step.is_override).toBe(true);
    expect(step.decided_by_role).toBe('super_admin');
    expect(step.decided_by).toBe(world.users.admin.id);
    // override finalises directly even though the snapshot required D-HOD
    expect((await getRequest(client, reqId)).requires_dy_hod).toBe(true);
    const audit = (await client.query(`select * from public.admin_audit_logs where action = 'request.override_approved' and entity_id = $1`, [reqId])).rows;
    expect(audit).toHaveLength(1);
    expect(audit[0].reason).toContain('Principal approved directly');
    expect(audit[0].actor_id).toBe(world.users.admin.id);

    // cannot override a finalised request
    const late = await expectError(
      asUser(client, world.users.admin.id, () => client.query(`select public.admin_override_request($1, 'rejected', 'changing my mind now', null)`, [reqId])),
    );
    expect(late).toMatch(/not awaiting a decision/i);
  });

  it('keeps audit history append-only', async () => {
    const reqId = await createSubmittedRequest(client, world.users.student_a.id, hackathon(), requestPayload());
    const updateErr = await expectError(client.query(`update public.request_events set event_type = 'tampered' where request_id = $1`, [reqId]));
    expect(updateErr).toMatch(/append-only/i);
    const deleteErr = await expectError(client.query(`delete from public.request_events where request_id = $1`, [reqId]));
    expect(deleteErr).toMatch(/append-only/i);
    const auditUpdate = await expectError(client.query(`update public.admin_audit_logs set action = 'tampered' where id = (select min(id) from public.admin_audit_logs)`));
    expect(auditUpdate).toMatch(/append-only/i);
    // even a super admin through the API cannot modify history (no update policy / privilege)
    const apiUpdate = await expectError(
      asUser(client, world.users.admin.id, () => client.query(`update public.admin_audit_logs set action = 'x'`)),
    );
    expect(apiUpdate).toMatch(/permission denied|append-only/i);
    const apiInsert = await expectError(
      asUser(client, world.users.admin.id, () =>
        client.query(`insert into public.request_events (request_id, event_type) values ($1, 'forged')`, [reqId]),
      ),
    );
    expect(apiInsert).toMatch(/permission denied/i);
  });

  it('returns role context for the signed-in user', async () => {
    const ctx = await asUser(client, world.users.coord_cse.id, () => client.query(`select public.get_my_context() as ctx`));
    const data = ctx.rows[0].ctx;
    expect(data.verified).toBe(true);
    expect(data.profile.email).toBe('coord.cse@college.edu');
    expect(data.roles.some((r: any) => r.role === 'faculty')).toBe(true);
    expect(data.roles.some((r: any) => r.role === 'coordinator' && r.department_code === 'CSE')).toBe(true);
    expect(data.is_super_admin).toBe(false);

    const adminCtx = await asUser(client, world.users.admin.id, () => client.query(`select public.get_my_context() as ctx`));
    expect(adminCtx.rows[0].ctx.is_super_admin).toBe(true);
  });
});
