import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  asUser,
  createTestDb,
  expectError,
  seedWorld,
  type Db,
  type World,
} from './helpers';

let client: Db;
let world: World;

beforeAll(async () => {
  const db = await createTestDb('pp_test_portal_identity');
  client = db.client;
  world = await seedWorld(client);
  await client.query(
    `insert into public.roster_entries (email, full_name, account_type, roll_number, department_id, section_id)
     values ('25b11cs001@portal.internal', 'Portal Student', 'student', '25B11CS001', $1, $2),
            ('25b11cs002@portal.internal', 'Inactive Student', 'student', '25B11CS002', $1, $2),
            ('25b11csa42@portal.internal', 'CS-A Student', 'student', '25B11CSA42', $1, $2)`,
    [world.departments.cse, world.sections.cseA],
  );
  await client.query(
    `insert into public.roster_entries (email, full_name, account_type, staff_id, department_id, is_active)
     values ('101@portal.internal', 'Portal Faculty', 'staff', '101', $1, true),
            ('102@portal.internal', 'Second Faculty', 'staff', '102', $1, true),
            ('103@portal.internal', 'Third Faculty', 'staff', '103', $1, true)`,
    [world.departments.cse],
  );
  await client.query(`update public.roster_entries set is_active = false where roll_number = '25B11CS002'`);
}, 60000);

afterAll(async () => {
  await client.end();
});

describe('Portal ID (roll number / employee ID) identity', () => {
  it('checks registration eligibility by roll number or employee ID without auth', async () => {
    const check = (identifier: string) =>
      asUser(
        client,
        null,
        () => client.query(`select public.check_portal_id_eligibility($1) as r`, [identifier]),
        'anon',
      ).then((res) => res.rows[0].r as Record<string, unknown>);

    expect(await check('25b11cs001')).toEqual({
      eligible: true,
      account_type: 'student',
      full_name: 'Portal Student',
      reason: null,
    });
    expect(await check('101')).toEqual({
      eligible: true,
      account_type: 'staff',
      full_name: 'Portal Faculty',
      reason: null,
    });
    expect((await check('')).eligible).toBe(false);
    expect(String((await check('CS2027001')).reason)).toMatch(/valid roll number/i);
    expect((await check('12345')).eligible).toBe(false);
    expect((await check('25B11CS999')).eligible).toBe(false);
    expect(String((await check('25B11CS999')).reason)).toMatch(/not on the college roster/i);
    expect(String((await check('25B11CS002')).reason)).toMatch(/inactive/i);
    expect(await check('25B11CSA42')).toEqual({
      eligible: true,
      account_type: 'student',
      full_name: 'CS-A Student',
      reason: null,
    });
    expect(String((await check('25B11CSA00')).reason)).toMatch(/valid roll number/i);
    expect(String((await check('25B11CSA100')).reason)).toMatch(/not on the college roster/i);
  });

  it('onboards a student by roll number, derives the internal identifier and claims the roster entry', async () => {
    const user = (
      await client.query<{ id: string }>(
        `insert into auth.users (email, raw_user_meta_data)
         values ('25b11cs001@portal.internal', '{"portal_id":"25B11CS001"}'::jsonb)
         returning id`,
      )
    ).rows[0];

    const profile = (await client.query(`select * from public.profiles where id = $1`, [user.id])).rows[0];
    expect(profile.email).toBe('25b11cs001@portal.internal');
    expect(profile.full_name).toBe('Portal Student');
    expect(profile.account_type).toBe('student');
    expect(profile.roll_number).toBe('25B11CS001');
    expect(profile.department_id).toBe(world.departments.cse);
    expect(profile.section_id).toBe(world.sections.cseA);

    const roles = (await client.query(`select role from public.role_assignments where user_id = $1 and is_active`, [user.id])).rows;
    expect(roles.map((r) => r.role)).toEqual(['student']);

    const roster = (await client.query(`select claimed_by, email from public.roster_entries where roll_number = '25B11CS001'`)).rows[0];
    expect(roster.claimed_by).toBe(user.id);
    expect(roster.email).toBe('25b11cs001@portal.internal');

    const claimed = await asUser(
      client,
      null,
      () => client.query(`select public.check_portal_id_eligibility('25B11CS001') as r`),
      'anon',
    );
    expect(claimed.rows[0].r.eligible).toBe(false);
    expect(String(claimed.rows[0].r.reason)).toMatch(/already been created/i);

    const duplicate = await expectError(
      client.query(
        `insert into auth.users (email, raw_user_meta_data)
         values ('25b11cs001@portal.internal', '{"portal_id":"25B11CS001"}'::jsonb)`,
      ),
    );
    expect(duplicate).toMatch(/already been claimed/i);
  });

  it('onboards staff by employee ID and resolves the ID from the derived email when metadata is absent', async () => {
    const u101 = (
      await client.query<{ id: string }>(
        `insert into auth.users (email, raw_user_meta_data)
         values ('101@portal.internal', '{"portal_id":"101"}'::jsonb) returning id`,
      )
    ).rows[0];
    const p101 = (await client.query(`select email, account_type, staff_id from public.profiles where id = $1`, [u101.id])).rows[0];
    expect(p101).toEqual({ email: '101@portal.internal', account_type: 'staff', staff_id: '101' });
    const r101 = (await client.query(`select role from public.role_assignments where user_id = $1`, [u101.id])).rows;
    expect(r101.map((r) => r.role)).toEqual(['faculty']);

    // Direct auth insert (or an admin-created user) without portal_id metadata still resolves from the email.
    const u103 = (
      await client.query<{ id: string }>(`insert into auth.users (email) values ('103@portal.internal') returning id`)
    ).rows[0];
    const p103 = (await client.query(`select account_type, staff_id from public.profiles where id = $1`, [u103.id])).rows[0];
    expect(p103).toEqual({ account_type: 'staff', staff_id: '103' });
  });

  it('rejects mismatched identifiers, invalid formats, unknown IDs and inactive entries', async () => {
    const mismatch = await expectError(
      client.query(
        `insert into auth.users (email, raw_user_meta_data)
         values ('999@portal.internal', '{"portal_id":"102"}'::jsonb)`,
      ),
    );
    expect(mismatch).toMatch(/does not match the sign-in identifier/i);

    const badRoll = await expectError(
      client.query(
        `insert into auth.users (email, raw_user_meta_data)
         values ('25b11cs1@portal.internal', '{"portal_id":"25B11CS1"}'::jsonb)`,
      ),
    );
    expect(badRoll).toMatch(/valid roll number/i);

    const unknown = await expectError(
      client.query(
        `insert into auth.users (email, raw_user_meta_data)
         values ('25b11cs999@portal.internal', '{"portal_id":"25B11CS999"}'::jsonb)`,
      ),
    );
    expect(unknown).toMatch(/not on the college roster/i);

    // 102 is still unclaimed because the mismatched signup above rolled back.
    const roster102 = (await client.query(`select claimed_by from public.roster_entries where staff_id = '102'`)).rows[0];
    expect(roster102.claimed_by).toBeNull();
  });

  it('checks eligibility format rules for claimed/inactive staff entries', async () => {
    const inactive = await client.query(
      `insert into public.roster_entries (email, full_name, account_type, staff_id, department_id, is_active)
       values ('104@portal.internal', 'Inactive Faculty', 'staff', '104', $1, false)`,
      [world.departments.cse],
    );
    expect(inactive.rowCount).toBe(1);
    const res = await asUser(
      client,
      null,
      () => client.query(`select public.check_portal_id_eligibility('104') as r`),
      'anon',
    );
    expect(res.rows[0].r.eligible).toBe(false);
    expect(String(res.rows[0].r.reason)).toMatch(/inactive/i);
  });
});
