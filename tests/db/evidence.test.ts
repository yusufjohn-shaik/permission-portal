import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addStoredEvidence,
  asUser,
  createDraft,
  createSubmittedRequest,
  createTestDb,
  decide,
  expectError,
  getRequest,
  requestPayload,
  seedWorld,
  submitRequest,
  type Db,
  type World,
} from './helpers';

let client: Db;
let world: World;

beforeAll(async () => {
  const db = await createTestDb('pp_test_evidence');
  client = db.client;
  world = await seedWorld(client);
}, 60000);

afterAll(async () => {
  await client.end();
});

const authorize = (userId: string, requestId: string, filename = 'certificate.png', mime = 'image/png', size = 2048) =>
  asUser(client, userId, () => client.query(`select public.authorize_evidence_upload($1, $2, $3, $4) as u`, [requestId, filename, mime, size]));

const evidenceRow = async (id: string) => (await client.query(`select * from public.request_evidence where id = $1`, [id])).rows[0];

describe('Evidence upload authorisation', () => {
  it('creates a pending upload row with a random private path and sanitised metadata', async () => {
    const reqId = await createDraft(client, world.users.student_a.id, world.permissionTypes.hackathon, requestPayload());
    const res = await authorize(world.users.student_a.id, reqId, '..\\..\\C:\\Users\\me\\Offer Letter.PDF', 'application/pdf', 4096);
    const u = res.rows[0].u;
    expect(u.storage_path).toMatch(new RegExp(`^${world.users.student_a.id}/${reqId}/[0-9a-f]{32}\\.pdf$`));
    expect(u.max_size_bytes).toBe(5242880);
    const ev = await evidenceRow(u.evidence_id);
    expect(ev.upload_status).toBe('pending_upload');
    expect(ev.declared_mime_type).toBe('application/pdf');
    expect(ev.original_filename).toBe('Offer Letter.PDF');
    expect(ev.student_id).toBe(world.users.student_a.id);
    expect(ev.size_bytes).toBe('4096');
    expect(ev.storage_path).not.toContain('..');

    // second upload gets a different random path
    const res2 = await authorize(world.users.student_a.id, reqId, 'second.png', 'image/png', 1024);
    expect(res2.rows[0].u.evidence_id).not.toBe(u.evidence_id);
    expect(res2.rows[0].u.storage_path).not.toBe(u.storage_path);
  });

  it('rejects unauthorised uploaders and invalid file metadata', async () => {
    const reqA = await createDraft(client, world.users.student_a.id, world.permissionTypes.hackathon, requestPayload());
    const reqB = await createDraft(client, world.users.student_b.id, world.permissionTypes.hackathon, requestPayload());

    const other = await expectError(authorize(world.users.student_b.id, reqA));
    expect(other).toMatch(/your own requests/i);
    const coord = await expectError(authorize(world.users.coord_cse.id, reqA));
    expect(coord).toMatch(/verified, active students/i);
    const admin = await expectError(authorize(world.users.admin.id, reqA));
    expect(admin).toMatch(/verified, active students/i);
    const missing = await expectError(authorize(world.users.student_a.id, '00000000-0000-0000-0000-000000000000'));
    expect(missing).toMatch(/not found/i);

    const zero = await expectError(authorize(world.users.student_a.id, reqA, 'a.png', 'image/png', 0));
    expect(zero).toMatch(/file size/i);
    const tooBig = await expectError(authorize(world.users.student_a.id, reqA, 'a.png', 'image/png', 5242881));
    expect(tooBig).toMatch(/file size/i);
    for (const mime of ['image/gif', 'image/svg+xml', 'text/html', 'application/x-msdownload', 'application/octet-stream', '']) {
      const bad = await expectError(authorize(world.users.student_a.id, reqA, 'a.bin', mime, 100));
      expect(bad, mime).toMatch(/not allowed/i);
    }
    // all allowed types are accepted (fresh request per type so the per-request file cap is not hit)
    for (const mime of ['image/jpeg', 'image/png', 'image/webp', 'application/pdf']) {
      const fresh = await createDraft(client, world.users.student_a.id, world.permissionTypes.hackathon, requestPayload({ title: `Upload ${mime}`, reason: 'Testing allowed evidence MIME type acceptance.' }));
      const ok = await authorize(world.users.student_a.id, fresh, 'ok', mime, 100);
      expect(ok.rows[0].u.evidence_id).toBeTruthy();
    }
    void reqB;
  });

  it('enforces the per-category evidence count and drops invalid/expired rows from the count', async () => {
    const reqId = await createDraft(client, world.users.student_a.id, world.permissionTypes.workshop, requestPayload({
      title: 'Workshop Uploads', reason: 'Attending a workshop and uploading proof documents.', custom_fields: { mode: 'offline' },
    }));
    // workshop allows 2 files
    const first = (await authorize(world.users.student_a.id, reqId, 'a.png', 'image/png', 100)).rows[0].u;
    await authorize(world.users.student_a.id, reqId, 'b.png', 'image/png', 100);
    const third = await expectError(authorize(world.users.student_a.id, reqId, 'c.png', 'image/png', 100));
    expect(third).toMatch(/maximum of 2/i);

    // removing the pending upload frees the slot
    await asUser(client, world.users.student_a.id, () => client.query(`select public.remove_evidence($1)`, [first.evidence_id]));
    const again = await authorize(world.users.student_a.id, reqId, 'c.png', 'image/png', 100);
    expect(again.rows[0].u.evidence_id).toBeTruthy();
  });

  it('expires stale pending uploads after 60 minutes and queues them for deletion', async () => {
    const reqId = await createDraft(client, world.users.student_a.id, world.permissionTypes.hackathon, requestPayload());
    const first = (await authorize(world.users.student_a.id, reqId, 'old.png', 'image/png', 100)).rows[0].u;
    await client.query(`update public.request_evidence set created_at = now() - interval '61 minutes' where id = $1`, [first.evidence_id]);

    const second = (await authorize(world.users.student_a.id, reqId, 'new.png', 'image/png', 100)).rows[0].u;
    const oldRow = await evidenceRow(first.evidence_id);
    expect(oldRow.upload_status).toBe('invalid');
    expect(oldRow.original_filename).toBeNull();
    const job = (await client.query(`select * from public.evidence_deletion_jobs where evidence_id = $1`, [first.evidence_id])).rows[0];
    expect(job.reason).toBe('abandoned_upload');
    expect(job.status).toBe('pending');
    expect((await evidenceRow(second.evidence_id)).upload_status).toBe('pending_upload');
    // the expired row was an abandoned upload, not a stored object; it is queued with an immediate run_after
    const due = await client.query(`select (run_after <= now() + interval '1 second') as due from public.evidence_deletion_jobs where id = $1`, [job.id]);
    expect(due.rows[0].due).toBe(true);
  });

  it('prevents evidence changes on locked and finalised requests', async () => {
    const longReq = await createSubmittedRequest(
      client, world.users.student_a.id, world.permissionTypes.hackathon,
      requestPayload({ title: 'Long Upload Test', reason: 'A long hackathon request for lock checks.', permission_end: '2027-01-12T17:00:00+05:30' }),
    );
    // still awaiting coordinator with no decision -> student may add another proof
    const editable = await authorize(world.users.student_a.id, longReq, 'extra.png', 'image/png', 500);
    expect(editable.rows[0].u.evidence_id).toBeTruthy();

    // coordinator approves -> awaiting D-HOD -> evidence is now frozen
    await decide(client, world.users.coord_cse.id, longReq, 'approved', 'ok');
    const locked = await expectError(authorize(world.users.student_a.id, longReq, 'late.png', 'image/png', 500));
    expect(locked).toMatch(/status awaiting_dy_hod/i);
    const existing = (await client.query(`select id from public.request_evidence where request_id = $1 and upload_status in ('stored','pending_upload') limit 1`, [longReq])).rows[0];
    const removeLocked = await expectError(
      asUser(client, world.users.student_a.id, () => client.query(`select public.remove_evidence($1)`, [existing.id])),
    );
    expect(removeLocked).toMatch(/cannot be removed/i);

    // final approval -> approved, evidence cannot be changed
    await decide(client, world.users.dyhod_cse.id, longReq, 'approved', 'ok');
    const approvedAdd = await expectError(authorize(world.users.student_a.id, longReq, 'after.png', 'image/png', 500));
    expect(approvedAdd).toMatch(/status approved/i);
    const removeApproved = await expectError(
      asUser(client, world.users.student_a.id, () => client.query(`select public.remove_evidence($1)`, [existing.id])),
    );
    expect(removeApproved).toMatch(/cannot be removed/i);
  });

  it('honours allow_student_edit_while_pending = false', async () => {
    await client.query(`update public.app_settings set value = 'false'::jsonb where key = 'allow_student_edit_while_pending'`);
    try {
      const reqId = await createSubmittedRequest(client, world.users.student_a.id, world.permissionTypes.hackathon, requestPayload());
      const err = await expectError(authorize(world.users.student_a.id, reqId, 'late.png', 'image/png', 500));
      expect(err).toMatch(/request is locked/i);
      const editErr = await expectError(
        asUser(client, world.users.student_a.id, () =>
          client.query(`select public.update_permission_request($1, $2::jsonb)`, [reqId, JSON.stringify({ ...requestPayload(), permission_type_id: world.permissionTypes.hackathon })]),
        ),
      );
      expect(editErr).toMatch(/cannot be edited after submission/i);
      const evId = (await client.query(`select id from public.request_evidence where request_id = $1 and upload_status = 'stored' limit 1`, [reqId])).rows[0].id;
      const removeErr = await expectError(
        asUser(client, world.users.student_a.id, () => client.query(`select public.remove_evidence($1)`, [evId])),
      );
      expect(removeErr).toMatch(/request is locked/i);
    } finally {
      await client.query(`update public.app_settings set value = 'true'::jsonb where key = 'allow_student_edit_while_pending'`);
    }
  });
});

describe('Submission evidence requirements', () => {
  it('blocks submission while uploads are pending or when required evidence is missing, and frees removed proofs', async () => {
    const type = world.permissionTypes.hackathon;
    const reqId = await createDraft(client, world.users.student_a.id, type, requestPayload());
    const pending = (await authorize(world.users.student_a.id, reqId, 'proof.png', 'image/png', 100)).rows[0].u;

    const errPending = await expectError(submitRequest(client, world.users.student_a.id, reqId));
    expect(errPending).toMatch(/still uploading/i);
    expect((await getRequest(client, reqId)).status).toBe('draft');

    // removing the pending upload invalidates it and queues cleanup
    await asUser(client, world.users.student_a.id, () => client.query(`select public.remove_evidence($1)`, [pending.evidence_id]));
    const errMissing = await expectError(submitRequest(client, world.users.student_a.id, reqId));
    expect(errMissing).toMatch(/supporting document is required/i);
    expect((await evidenceRow(pending.evidence_id)).upload_status).toBe('invalid');
    const job = (await client.query(`select * from public.evidence_deletion_jobs where evidence_id = $1`, [pending.evidence_id])).rows[0];
    expect(job.reason).toBe('abandoned_upload');

    // a stored proof allows submission
    const stored = await addStoredEvidence(client, reqId, world.users.student_a.id);
    await submitRequest(client, world.users.student_a.id, reqId);
    expect((await getRequest(client, reqId)).status).toBe('awaiting_coordinator');

    // a category that does not require evidence can be submitted without proof
    const personalReq = await createDraft(client, world.users.student_a.id, world.permissionTypes.personal, requestPayload({
      title: 'Family Function Leave', reason: 'Attending an out-of-town family function.', custom_fields: {},
    }));
    await submitRequest(client, world.users.student_a.id, personalReq);
    expect((await getRequest(client, personalReq)).status).toBe('awaiting_coordinator');
    void stored;
  });
});

describe('Student evidence removal', () => {
  it('queues immediate deletion for stored and pending proofs and records an event', async () => {
    const reqId = await createDraft(client, world.users.student_a.id, world.permissionTypes.hackathon, requestPayload());
    const storedId = await addStoredEvidence(client, reqId, world.users.student_a.id);
    const pending = (await authorize(world.users.student_a.id, reqId, 'pending.png', 'image/png', 100)).rows[0].u;

    // another student cannot remove it
    const other = await expectError(
      asUser(client, world.users.student_b.id, () => client.query(`select public.remove_evidence($1)`, [storedId])),
    );
    expect(other).toMatch(/own requests/i);

    await asUser(client, world.users.student_a.id, () => client.query(`select public.remove_evidence($1)`, [storedId]));
    const ev = await evidenceRow(storedId);
    expect(ev.upload_status).toBe('deletion_queued');
    const job = (await client.query(`select * from public.evidence_deletion_jobs where evidence_id = $1`, [storedId])).rows[0];
    expect(job.reason).toBe('student_removed');
    expect(job.status).toBe('pending');

    const again = await expectError(
      asUser(client, world.users.student_a.id, () => client.query(`select public.remove_evidence($1)`, [storedId])),
    );
    expect(again).toMatch(/can no longer be removed/i);

    await asUser(client, world.users.student_a.id, () => client.query(`select public.remove_evidence($1)`, [pending.evidence_id]));
    expect((await evidenceRow(pending.evidence_id)).upload_status).toBe('invalid');
    const pendingJob = (await client.query(`select reason from public.evidence_deletion_jobs where evidence_id = $1`, [pending.evidence_id])).rows[0];
    expect(pendingJob.reason).toBe('abandoned_upload');

    const events = (await client.query(`select event_type, metadata from public.request_events where request_id = $1 and event_type like 'evidence_%' order by id`, [reqId])).rows;
    expect(events.some((e) => e.event_type === 'evidence_removal_requested' && e.metadata.evidence_id === storedId)).toBe(true);
    expect(events.some((e) => e.event_type === 'evidence_removal_requested' && e.metadata.evidence_id === pending.evidence_id)).toBe(true);
  });
});

describe('Evidence deletion queue worker (service_role RPCs)', () => {
  it('claims due jobs with locking, recovers stale locks, and completes idempotently with scrubbing', async () => {
    const reqId = await createSubmittedRequest(
      client, world.users.student_a.id, world.permissionTypes.hackathon,
      requestPayload({ title: 'Deletion Worker Test', reason: 'A short hackathon request to test final deletion.' }),
    );
    const evidenceId = (await client.query(`select id from public.request_evidence where request_id = $1`, [reqId])).rows[0].id;
    await client.query(`update public.request_evidence set sha256 = 'abc123' where id = $1`, [evidenceId]);
    // final approval queues immediate deletion
    await decide(client, world.users.coord_cse.id, reqId, 'approved', 'ok');
    const job = (await client.query(`select * from public.evidence_deletion_jobs where evidence_id = $1`, [evidenceId])).rows[0];
    expect(job.reason).toBe('final_approved');
    expect(job.status).toBe('pending');

    // authenticated users cannot drive the worker
    for (const sql of [
      `select * from public.claim_evidence_deletion_jobs(10)`,
      `select public.complete_evidence_deletion('${job.id}')`,
      `select public.fail_evidence_deletion('${job.id}', 'nope')`,
    ]) {
      const err = await expectError(asUser(client, world.users.admin.id, () => client.query(sql)));
      expect(err).toMatch(/permission denied/i);
    }

    // a future-retention job must not be claimed
    const futureReq = await createSubmittedRequest(client, world.users.student_b.id, world.permissionTypes.hackathon, requestPayload({ title: 'Future Retention', reason: 'A request whose rejection retention job is in the future.' }));
    await decide(client, world.users.coord_cse.id, futureReq, 'rejected', 'Not acceptable');
    const futureJob = (await client.query(`select * from public.evidence_deletion_jobs where request_id = $1`, [futureReq])).rows[0];
    expect(futureJob.reason).toBe('rejected_retention');

    // service_role claims only due jobs
    const claimed = await asUser(client, null, () => client.query(`select * from public.claim_evidence_deletion_jobs(50)`), 'service_role');
    const claimedIds = claimed.rows.map((r) => r.id);
    expect(claimedIds).toContain(job.id);
    expect(claimedIds).not.toContain(futureJob.id);
    const lockedJob = claimed.rows.find((r) => r.id === job.id);
    expect(lockedJob.status).toBe('processing');
    expect(lockedJob.locked_at).not.toBeNull();

    // a second claim does not hand out the same in-flight job
    const second = await asUser(client, null, () => client.query(`select * from public.claim_evidence_deletion_jobs(50)`), 'service_role');
    expect(second.rows.map((r) => r.id)).not.toContain(job.id);

    // stale lock recovery: locks older than 15 minutes are reclaimed
    await client.query(`update public.evidence_deletion_jobs set locked_at = now() - interval '16 minutes' where id = $1`, [job.id]);
    const recovered = await asUser(client, null, () => client.query(`select * from public.claim_evidence_deletion_jobs(50)`), 'service_role');
    expect(recovered.rows.map((r) => r.id)).toContain(job.id);

    // complete the job
    const done = await asUser(client, null, () => client.query(`select public.complete_evidence_deletion($1) as r`, [job.id]), 'service_role');
    expect(done.rows[0].r.status).toBe('completed');
    expect(done.rows[0].r.evidence_id).toBe(evidenceId);

    const finishedJob = (await client.query(`select * from public.evidence_deletion_jobs where id = $1`, [job.id])).rows[0];
    expect(finishedJob.status).toBe('completed');
    expect(finishedJob.completed_at).not.toBeNull();
    expect(finishedJob.locked_at).toBeNull();
    expect(finishedJob.last_error).toBeNull();

    const scrubbed = await evidenceRow(evidenceId);
    expect(scrubbed.upload_status).toBe('deleted');
    expect(scrubbed.deleted_at).not.toBeNull();
    expect(scrubbed.original_filename).toBeNull();
    expect(scrubbed.sha256).toBeNull();
    expect(scrubbed.storage_path).toBe(`deleted/${evidenceId}`);
    // non-sensitive metadata retained
    expect(scrubbed.declared_mime_type).toBe('image/png');
    expect(scrubbed.request_id).toBe(reqId);

    const events = (await client.query(`select event_type, actor_role, metadata from public.request_events where request_id = $1 and event_type = 'evidence_deleted'`, [reqId])).rows;
    expect(events).toHaveLength(1);
    expect(events[0].actor_role).toBe('system');
    expect(events[0].metadata.evidence_id).toBe(evidenceId);
    expect(events[0].metadata.reason).toBe('final_approved');
    const audit = (await client.query(`select * from public.admin_audit_logs where action = 'evidence.deleted' and entity_id = $1`, [evidenceId])).rows;
    expect(audit).toHaveLength(1);
    expect(audit[0].metadata.job_id).toBe(job.id);

    // idempotent completion
    const again = await asUser(client, null, () => client.query(`select public.complete_evidence_deletion($1) as r`, [job.id]), 'service_role');
    expect(again.rows[0].r.already_completed).toBe(true);
    const deletedEvents = (await client.query(`select count(*)::int as c from public.request_events where request_id = $1 and event_type = 'evidence_deleted'`, [reqId])).rows[0].c;
    expect(deletedEvents).toBe(1);

    const unknown = await expectError(
      asUser(client, null, () => client.query(`select public.complete_evidence_deletion('00000000-0000-0000-0000-000000000000')`), 'service_role'),
    );
    expect(unknown).toMatch(/not found/i);
  });

  it('backs off failed deletions, exhausts attempts, notifies super admins and supports admin retry', async () => {
    const reqId = await createSubmittedRequest(
      client, world.users.student_a.id, world.permissionTypes.hackathon,
      requestPayload({ title: 'Failure Backoff Test', reason: 'A short request whose deletion job will fail repeatedly.' }),
    );
    const evidenceId = (await client.query(`select id from public.request_evidence where request_id = $1`, [reqId])).rows[0].id;
    await decide(client, world.users.coord_cse.id, reqId, 'approved', 'ok');
    const job = (await client.query(`select * from public.evidence_deletion_jobs where evidence_id = $1`, [evidenceId])).rows[0];
    await client.query(`update public.evidence_deletion_jobs set max_attempts = 3 where id = $1`, [job.id]);

    const fail = (error: string) =>
      asUser(client, null, () => client.query(`select public.fail_evidence_deletion($1, $2) as r`, [job.id, error]), 'service_role');

    let r = (await fail('storage timeout')).rows[0].r;
    expect(r.attempts).toBe(1);
    expect(r.status).toBe('pending');
    expect(r.will_retry).toBe(true);
    let row = (await client.query(`select *, extract(epoch from (run_after - now())) as delay from public.evidence_deletion_jobs where id = $1`, [job.id])).rows[0];
    expect(Number(row.delay)).toBeGreaterThan(100);
    expect(Number(row.delay)).toBeLessThanOrEqual(125);
    expect(row.last_error).toBe('storage timeout');
    // still not claimable until backoff elapses
    const early = await asUser(client, null, () => client.query(`select * from public.claim_evidence_deletion_jobs(50)`), 'service_role');
    expect(early.rows.map((x) => x.id)).not.toContain(job.id);

    await client.query(`update public.evidence_deletion_jobs set run_after = now() - interval '1 second' where id = $1`, [job.id]);
    r = (await fail('storage timeout again')).rows[0].r;
    expect(r.attempts).toBe(2);
    expect(r.status).toBe('pending');
    row = (await client.query(`select extract(epoch from (run_after - now())) as delay from public.evidence_deletion_jobs where id = $1`, [job.id])).rows[0];
    expect(Number(row.delay)).toBeGreaterThan(200);
    expect(Number(row.delay)).toBeLessThanOrEqual(245);

    r = (await fail('bucket unreachable')).rows[0].r;
    expect(r.attempts).toBe(3);
    expect(r.status).toBe('failed');
    expect(r.will_retry).toBe(false);

    row = (await client.query(`select * from public.evidence_deletion_jobs where id = $1`, [job.id])).rows[0];
    expect(row.status).toBe('failed');
    expect(row.locked_at).toBeNull();

    const events = (await client.query(`select metadata from public.request_events where request_id = $1 and event_type = 'evidence_deletion_failed' order by id`, [reqId])).rows;
    expect(events).toHaveLength(3);
    expect(events[2].metadata.will_retry).toBe(false);

    const notices = (await client.query(`select recipient_id, template, payload from public.notification_outbox where template = 'evidence_deletion_failed'`)).rows;
    const recipients = notices.map((n) => n.recipient_id);
    expect(recipients).toContain(world.users.admin.id);
    expect(recipients).toContain(world.users.admin2.id);
    expect(recipients).not.toContain(world.users.coord_cse.id);
    expect(notices[0].payload.evidence_id).toBe(evidenceId);

    // a failed job is no longer claimed automatically
    const afterFail = await asUser(client, null, () => client.query(`select * from public.claim_evidence_deletion_jobs(50)`), 'service_role');
    expect(afterFail.rows.map((x) => x.id)).not.toContain(job.id);

    // only a super admin can retry
    const denied = await expectError(
      asUser(client, world.users.coord_cse.id, () => client.query(`select public.admin_retry_evidence_deletion($1)`, [job.id])),
    );
    expect(denied).toMatch(/only super admins/i);
    const retry = await asUser(client, world.users.admin.id, () => client.query(`select public.admin_retry_evidence_deletion($1) as r`, [job.id]));
    expect(retry.rows[0].r.status).toBe('pending');
    const retried = (await client.query(`select status, attempts, last_error from public.evidence_deletion_jobs where id = $1`, [job.id])).rows[0];
    expect(retried).toEqual({ status: 'pending', attempts: 0, last_error: null });
    const audit = (await client.query(`select * from public.admin_audit_logs where action = 'evidence.deletion_retry_requested' and entity_id = $1`, [job.id])).rows;
    expect(audit).toHaveLength(1);

    // completed jobs cannot be retried
    await client.query(`update public.evidence_deletion_jobs set status = 'completed', completed_at = now() where id = $1`, [job.id]);
    const completed = await expectError(
      asUser(client, world.users.admin.id, () => client.query(`select public.admin_retry_evidence_deletion($1)`, [job.id])),
    );
    expect(completed).toMatch(/already completed/i);
  });

  it('keeps evidence and AI review rows available during retention, then deletes when due', async () => {
    const reqId = await createSubmittedRequest(
      client, world.users.student_b.id, world.permissionTypes.hackathon,
      requestPayload({ title: 'Retention Test', reason: 'A request used to verify retention-based deletion timing.' }),
    );
    const evidenceId = (await client.query(`select id from public.request_evidence where request_id = $1`, [reqId])).rows[0].id;
    await client.query(
      `insert into public.evidence_reviews (evidence_id, request_id, provider, model, status, summary) values ($1, $2, 'openai', 'test', 'completed', 'summary')`,
      [evidenceId, reqId],
    );
    await decide(client, world.users.coord_cse.id, reqId, 'rejected', 'Insufficient proof');

    // evidence is retained (stored) for the appeal window, job is scheduled in the future
    expect((await evidenceRow(evidenceId)).upload_status).toBe('stored');
    const job = (await client.query(`select *, extract(epoch from (run_after - now())) / 86400 as days_left from public.evidence_deletion_jobs where request_id = $1`, [reqId])).rows[0];
    expect(job.reason).toBe('rejected_retention');
    expect(Number(job.days_left)).toBeGreaterThan(29.9);

    const claimed = await asUser(client, null, () => client.query(`select * from public.claim_evidence_deletion_jobs(100)`), 'service_role');
    expect(claimed.rows.map((x) => x.id)).not.toContain(job.id);

    // when the appeal window expires the job becomes claimable and completes
    await client.query(`update public.evidence_deletion_jobs set run_after = now() - interval '1 second' where id = $1`, [job.id]);
    const due = await asUser(client, null, () => client.query(`select * from public.claim_evidence_deletion_jobs(100)`), 'service_role');
    expect(due.rows.map((x) => x.id)).toContain(job.id);
    await asUser(client, null, () => client.query(`select public.complete_evidence_deletion($1)`, [job.id]), 'service_role');
    const deleted = await evidenceRow(evidenceId);
    expect(deleted.upload_status).toBe('deleted');
    expect(deleted.original_filename).toBeNull();
    // AI review metadata is kept (linked to the evidence row, which is scrubbed not removed)
    const reviews = (await client.query(`select count(*)::int as c from public.evidence_reviews where evidence_id = $1`, [evidenceId])).rows[0].c;
    expect(reviews).toBe(1);
  });
});

describe('Withdrawal, AI reviews and notification read state', () => {
  it('keeps evidence on withdrawal until retention expires', async () => {
    const reqId = await createSubmittedRequest(client, world.users.student_c.id, world.permissionTypes.hackathon, requestPayload());
    const evId = (await client.query(`select id from public.request_evidence where request_id = $1`, [reqId])).rows[0].id;
    await asUser(client, world.users.student_c.id, () => client.query(`select public.withdraw_permission_request($1)`, [reqId]));
    expect((await evidenceRow(evId)).upload_status).toBe('stored');
    const job = (await client.query(`select *, extract(epoch from (run_after - now())) / 86400 as days_left from public.evidence_deletion_jobs where request_id = $1`, [reqId])).rows[0];
    expect(job.reason).toBe('withdrawn_retention');
    expect(Number(job.days_left)).toBeGreaterThan(29.9);
    // evidence from withdrawn requests is no longer served via get_evidence_access
    const access = await expectError(
      asUser(client, world.users.coord_cse.id, () => client.query(`select public.get_evidence_access($1)`, [evId])),
    );
    expect(access).toMatch(/not authorised/i);
  });

  it('lets recipients mark only their own notifications as read', async () => {
    const n = (await client.query(`select id from public.notification_outbox where recipient_id = $1 and is_read = false limit 1`, [world.users.student_a.id])).rows[0];
    expect(n).toBeTruthy();
    const denied = await expectError(
      asUser(client, world.users.student_b.id, () => client.query(`select public.mark_notification_read($1)`, [n.id])),
    );
    expect(denied).toMatch(/not found/i);
    await asUser(client, world.users.student_a.id, () => client.query(`select public.mark_notification_read($1)`, [n.id]));
    const row = (await client.query(`select is_read, read_at from public.notification_outbox where id = $1`, [n.id])).rows[0];
    expect(row.is_read).toBe(true);
    expect(row.read_at).not.toBeNull();
  });

  it('does not let staff or other students read a student’s evidence reviews', async () => {
    const reqId = await createSubmittedRequest(client, world.users.student_a.id, world.permissionTypes.hackathon, requestPayload({ title: 'Review Privacy', reason: 'A request to verify AI review row access controls.' }));
    const evId = (await client.query(`select id from public.request_evidence where request_id = $1`, [reqId])).rows[0].id;
    const reviewId = (
      await client.query<{ id: string }>(
        `insert into public.evidence_reviews (evidence_id, request_id, provider, model, status, summary) values ($1, $2, 'openai', 'test', 'completed', 'review') returning id`,
        [evId, reqId],
      )
    ).rows[0].id;

    const visible = (uid: string) => asUser(client, uid, () => client.query(`select id from public.evidence_reviews where id = $1`, [reviewId])).then((r) => r.rowCount);
    expect(await visible(world.users.student_a.id)).toBe(1);
    expect(await visible(world.users.student_b.id)).toBe(0);
    expect(await visible(world.users.coord_cse.id)).toBe(1);
    expect(await visible(world.users.coord_workshop.id)).toBe(0);
    expect(await visible(world.users.dyhod_cse.id)).toBe(0);
    expect(await visible(world.users.faculty_a.id)).toBe(0);
    expect(await visible(world.users.admin.id)).toBe(1);
  });
});
