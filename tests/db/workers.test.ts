import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  asUser,
  createDraft,
  createSubmittedRequest,
  createTestDb,
  expectError,
  requestPayload,
  seedWorld,
  type Db,
  type World,
} from './helpers';

let client: Db;
let world: World;

beforeAll(async () => {
  const db = await createTestDb('pp_test_workers');
  client = db.client;
  world = await seedWorld(client);
}, 60000);

afterAll(async () => {
  await client.end();
});

const asService = <T>(fn: () => Promise<T>) => asUser(client, null, fn, 'service_role');

const authorize = (userId: string, requestId: string, filename = 'cert.png', mime = 'image/png', size = 2048) =>
  asUser(client, userId, () =>
    client.query<{ u: { evidence_id: string; storage_path: string } }>(`select public.authorize_evidence_upload($1, $2, $3, $4) as u`, [requestId, filename, mime, size]),
  );

describe('Evidence verification worker RPCs', () => {
  it('marks a pending upload as stored exactly once and writes an audit event', async () => {
    const reqId = await createDraft(client, world.users.student_a.id, world.permissionTypes.hackathon, requestPayload());
    const up = (await authorize(world.users.student_a.id, reqId)).rows[0].u;
    const sha = 'a'.repeat(64);

    // API roles cannot call worker RPCs
    for (const uid of [world.users.student_a.id, world.users.admin.id]) {
      const denied = await expectError(
        asUser(client, uid, () =>
          client.query(`select public.worker_mark_evidence_stored($1, 'image/png', $2, 'completed')`, [up.evidence_id, sha]),
        ),
      );
      expect(denied).toMatch(/permission denied/i);
    }

    const stored = (await asService(() => client.query(`select public.worker_mark_evidence_stored($1, 'image/png', $2, 'completed') as r`, [up.evidence_id, sha]))).rows[0].r;
    expect(stored).toMatchObject({ evidence_id: up.evidence_id, request_id: reqId, upload_status: 'stored', already_stored: false });

    const row = (await client.query(`select * from public.request_evidence where id = $1`, [up.evidence_id])).rows[0];
    expect(row.upload_status).toBe('stored');
    expect(row.detected_mime_type).toBe('image/png');
    expect(row.sha256).toBe(sha);
    expect(row.ai_status).toBe('completed');

    const events = (await client.query(`select event_type, actor_role, metadata from public.request_events where request_id = $1 and event_type = 'evidence_stored'`, [reqId])).rows;
    expect(events).toHaveLength(1);
    expect(events[0].actor_role).toBe('system');
    expect(events[0].metadata.evidence_id).toBe(up.evidence_id);

    // idempotent retry
    const again = (await asService(() => client.query(`select public.worker_mark_evidence_stored($1, 'image/png', $2, 'completed') as r`, [up.evidence_id, sha]))).rows[0].r;
    expect(again.already_stored).toBe(true);
    expect((await client.query(`select count(*)::int as c from public.request_events where request_id = $1 and event_type = 'evidence_stored'`, [reqId])).rows[0].c).toBe(1);

    const missing = await expectError(asService(() => client.query(`select public.worker_mark_evidence_stored('00000000-0000-0000-0000-000000000000', 'image/png', null, 'not_started')`)));
    expect(missing).toMatch(/not found/i);
  });

  it('rejects malformed digests and non-pending evidence', async () => {
    const reqId = await createDraft(client, world.users.student_a.id, world.permissionTypes.hackathon, requestPayload());
    const up = (await authorize(world.users.student_a.id, reqId)).rows[0].u;
    const badSha = await expectError(
      asService(() => client.query(`select public.worker_mark_evidence_stored($1, 'image/png', 'not-a-digest', 'not_started')`, [up.evidence_id])),
    );
    expect(badSha).toMatch(/sha256/i);

    await asService(() => client.query(`select public.worker_mark_evidence_invalid($1, 'magic bytes do not match')`, [up.evidence_id]));
    const err = await expectError(
      asService(() => client.query(`select public.worker_mark_evidence_stored($1, 'image/png', null, 'not_started')`, [up.evidence_id])),
    );
    expect(err).toMatch(/cannot be stored from status invalid/i);
  });

  it('marks a bad pending upload invalid, scrubs it and queues storage cleanup', async () => {
    const reqId = await createDraft(client, world.users.student_a.id, world.permissionTypes.hackathon, requestPayload());
    const up = (await authorize(world.users.student_a.id, reqId, 'malware.png', 'image/png', 100)).rows[0].u;

    const denied = await expectError(
      asUser(client, world.users.student_a.id, () => client.query(`select public.worker_mark_evidence_invalid($1, 'x')`, [up.evidence_id])),
    );
    expect(denied).toMatch(/permission denied/i);

    const res = (await asService(() => client.query(`select public.worker_mark_evidence_invalid($1, 'File content is not a PNG image') as r`, [up.evidence_id]))).rows[0].r;
    expect(res).toMatchObject({ upload_status: 'invalid', already_invalid: false });

    const row = (await client.query(`select upload_status, original_filename from public.request_evidence where id = $1`, [up.evidence_id])).rows[0];
    expect(row.upload_status).toBe('invalid');
    expect(row.original_filename).toBeNull();
    const job = (await client.query(`select reason, status, storage_path from public.evidence_deletion_jobs where evidence_id = $1`, [up.evidence_id])).rows[0];
    expect(job).toMatchObject({ reason: 'abandoned_upload', status: 'pending', storage_path: up.storage_path });

    const event = (await client.query(`select metadata from public.request_events where request_id = $1 and event_type = 'evidence_upload_rejected'`, [reqId])).rows[0];
    expect(event.metadata.reason).toContain('not a PNG image');

    // calling again is idempotent and does not create a duplicate job
    const again = (await asService(() => client.query(`select public.worker_mark_evidence_invalid($1, 'again') as r`, [up.evidence_id]))).rows[0].r;
    expect(again.already_invalid).toBe(true);
    expect((await client.query(`select count(*)::int as c from public.evidence_deletion_jobs where evidence_id = $1`, [up.evidence_id])).rows[0].c).toBe(1);

    // stored evidence cannot be invalidated
    const storedReq = await createSubmittedRequest(client, world.users.student_b.id, world.permissionTypes.hackathon, requestPayload());
    const storedId = (await client.query(`select id from public.request_evidence where request_id = $1`, [storedReq])).rows[0].id;
    const storedErr = await expectError(asService(() => client.query(`select public.worker_mark_evidence_invalid($1, 'late')`, [storedId])));
    expect(storedErr).toMatch(/only pending uploads/i);
  });
});

describe('Notification outbox worker RPCs', () => {
  it('claims due notifications with a lease, completes delivery and blocks non-service callers', async () => {
    const reqId = await createSubmittedRequest(client, world.users.student_c.id, world.permissionTypes.hackathon, requestPayload());
    const pending = (await client.query(`select id, recipient_id, status, attempts from public.notification_outbox where request_id = $1 and status = 'pending'`, [reqId])).rows;
    expect(pending.length).toBeGreaterThan(0);

    for (const fn of [
      `select * from public.claim_notification_batch(10)`,
      `select public.complete_notification('${pending[0].id}', 'msg-1')`,
      `select public.fail_notification('${pending[0].id}', 'boom')`,
    ]) {
      const err = await expectError(asUser(client, world.users.admin.id, () => client.query(fn)));
      expect(err).toMatch(/permission denied/i);
    }

    const claimed = await asService(() => client.query(`select * from public.claim_notification_batch(50)`));
    const mine = claimed.rows.filter((r) => r.request_id === reqId);
    expect(mine.length).toBe(pending.length);
    for (const row of mine) {
      expect(row.status).toBe('sending');
      expect(row.attempts).toBe(1);
      const lease = (await client.query(`select extract(epoch from (next_attempt_at - now())) as s from public.notification_outbox where id = $1`, [row.id])).rows[0];
      expect(Number(lease.s)).toBeGreaterThan(200);
    }

    // a second claim does not hand out leased rows
    const second = await asService(() => client.query(`select * from public.claim_notification_batch(50)`));
    expect(second.rows.map((r) => r.id)).not.toContain(mine[0].id);

    // completing works and is not repeatable
    const target = mine[0];
    await asService(() => client.query(`select public.complete_notification($1, 'provider-msg-1')`, [target.id]));
    const sent = (await client.query(`select status, sent_at, provider_message_id, last_error from public.notification_outbox where id = $1`, [target.id])).rows[0];
    expect(sent.status).toBe('sent');
    expect(sent.sent_at).not.toBeNull();
    expect(sent.provider_message_id).toBe('provider-msg-1');
    expect(sent.last_error).toBeNull();
    const again = await expectError(asService(() => client.query(`select public.complete_notification($1, 'x')`, [target.id])));
    expect(again).toMatch(/not in a sendable state/i);

    // an expired lease is reclaimed with the attempt counter incremented
    await client.query(`update public.notification_outbox set next_attempt_at = now() - interval '1 minute' where id = $1`, [mine[1].id]);
    const reclaimed = await asService(() => client.query(`select * from public.claim_notification_batch(50)`));
    const row = reclaimed.rows.find((r) => r.id === mine[1].id);
    expect(row).toBeTruthy();
    expect(row.attempts).toBe(2);
  });

  it('backs off failed notifications and marks them failed at max_attempts', async () => {
    const reqId = await createSubmittedRequest(client, world.users.student_c.id, world.permissionTypes.personal, {
      ...requestPayload(),
      title: 'Personal Leave For Outbox Test',
      reason: 'A personal permission request to generate a notification for delivery failure testing.',
      custom_fields: {},
    }, false);
    // submission notifies coordinators; pick one pending notification for this request
    await client.query(`update public.notification_outbox set max_attempts = 3 where request_id = $1`, [reqId]);
    const n = (await client.query(`select id from public.notification_outbox where request_id = $1 and status = 'pending' limit 1`, [reqId])).rows[0];
    expect(n).toBeTruthy();

    const claimOne = async () => {
      await client.query(`update public.notification_outbox set next_attempt_at = now() - interval '1 second' where id = $1 and status = 'pending'`, [n.id]);
      const claimed = await asService(() => client.query(`select * from public.claim_notification_batch(100)`));
      return claimed.rows.find((r) => r.id === n.id);
    };
    const fail = async (msg: string) =>
      (await asService(() => client.query(`select public.fail_notification($1, $2) as r`, [n.id, msg]))).rows[0].r;

    const c1 = await claimOne();
    expect(c1.attempts).toBe(1);
    const f1 = await fail('smtp unavailable');
    expect(f1).toMatchObject({ status: 'pending', attempts: 1, max_attempts: 3, will_retry: true, retry_in_seconds: 30 });
    // immediate claim is held back by the backoff window
    const early = await asService(() => client.query(`select * from public.claim_notification_batch(100)`));
    expect(early.rows.map((r) => r.id)).not.toContain(n.id);
    let row = (await client.query(`select status, last_error, extract(epoch from (next_attempt_at - now())) as s from public.notification_outbox where id = $1`, [n.id])).rows[0];
    expect(row.status).toBe('pending');
    expect(row.last_error).toBe('smtp unavailable');
    expect(Number(row.s)).toBeGreaterThan(25);
    expect(Number(row.s)).toBeLessThanOrEqual(31);

    const c2 = await claimOne();
    expect(c2.attempts).toBe(2);
    const f2 = await fail('smtp still unavailable');
    expect(f2).toMatchObject({ status: 'pending', attempts: 2, will_retry: true, retry_in_seconds: 60 });

    const c3 = await claimOne();
    expect(c3.attempts).toBe(3);
    const f3 = await fail('gave up');
    expect(f3).toMatchObject({ status: 'failed', attempts: 3, max_attempts: 3, will_retry: false, retry_in_seconds: null });
    row = (await client.query(`select status, last_error from public.notification_outbox where id = $1`, [n.id])).rows[0];
    expect(row).toEqual({ status: 'failed', last_error: 'gave up' });
    // failed notifications are no longer claimed
    const after = await asService(() => client.query(`select * from public.claim_notification_batch(100)`));
    expect(after.rows.map((r) => r.id)).not.toContain(n.id);

    // super admin can retry a failed notification
    const denied = await expectError(
      asUser(client, world.users.coord_cse.id, () => client.query(`select public.admin_retry_notification($1)`, [n.id])),
    );
    expect(denied).toMatch(/only super admins/i);
    await asUser(client, world.users.admin.id, () => client.query(`select public.admin_retry_notification($1)`, [n.id]));
    const retried = (await client.query(`select status, attempts, next_attempt_at <= now() as due, last_error from public.notification_outbox where id = $1`, [n.id])).rows[0];
    expect(retried).toMatchObject({ status: 'pending', attempts: 0, due: true, last_error: null });

    const missing = await expectError(asService(() => client.query(`select public.fail_notification('00000000-0000-0000-0000-000000000000', 'x')`)));
    expect(missing).toMatch(/not found/i);
  });
});
