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
  requestPayload,
  seedWorld,
  type Db,
  type World,
} from './helpers';

let client: Db;
let world: World;

beforeAll(async () => {
  const db = await createTestDb('pp_test_onboarding');
  client = db.client;
  world = await seedWorld(client);
}, 60000);

afterAll(async () => {
  await client.end();
});

describe('Onboarding, roster and account lifecycle', () => {
  it('onboards a rostered student on signup and marks the roster entry claimed', async () => {
    const roster = (await client.query(
      `insert into public.roster_entries (email, full_name, account_type, roll_number, department_id, section_id)
       values ('new.student@college.edu', 'Nisha NewStudent', 'student', 'CSE-901', $1, $2) returning id`,
      [world.departments.cse, world.sections.cseA],
    )).rows[0];

    const user = (await client.query<{ id: string }>(`insert into auth.users (email) values ('new.student@college.edu') returning id`)).rows[0];
    const profile = (await client.query(`select * from public.profiles where id = $1`, [user.id])).rows[0];
    expect(profile.full_name).toBe('Nisha NewStudent');
    expect(profile.account_type).toBe('student');
    expect(profile.roll_number).toBe('CSE-901');
    expect(profile.section_id).toBe(world.sections.cseA);
    expect(profile.email).toBe('new.student@college.edu');

    const roles = (await client.query(`select role from public.role_assignments where user_id = $1 and is_active`, [user.id])).rows;
    expect(roles.map((r) => r.role)).toEqual(['student']);

    const after = (await client.query(`select claimed_by, claimed_at from public.roster_entries where id = $1`, [roster.id])).rows[0];
    expect(after.claimed_by).toBe(user.id);
    expect(after.claimed_at).not.toBeNull();
  });

  it('onboards rostered staff with the faculty role', async () => {
    const u = await createUser(client, {
      key: 'new_staff', email: 'new.staff@college.edu', full_name: 'Naveen NewStaff', account_type: 'staff',
      department_id: world.departments.cse, staff_id: 'STF-NEW',
    });
    const roles = (await client.query(`select role from public.role_assignments where user_id = $1 and is_active`, [u.id])).rows;
    expect(roles.map((r) => r.role)).toEqual(['faculty']);
  });

  it('rejects signup for emails that are not on the active roster', async () => {
    const err = await expectError(client.query(`insert into auth.users (email) values ('stranger@college.edu')`));
    expect(err).toMatch(/restricted to active college roster/i);
    // no orphan auth user/profile was left behind
    expect((await client.query(`select count(*)::int as c from auth.users where email = 'stranger@college.edu'`)).rows[0].c).toBe(0);

    // inactive roster entries cannot register
    await client.query(
      `insert into public.roster_entries (email, full_name, account_type, staff_id, department_id, is_active)
       values ('former.staff@college.edu', 'Former Staff', 'staff', 'STF-OLD', $1, false)`,
      [world.departments.cse],
    );
    const inactiveErr = await expectError(client.query(`insert into auth.users (email) values ('former.staff@college.edu')`));
    expect(inactiveErr).toMatch(/restricted to active college roster/i);
  });

  it('prevents a roster entry from being claimed twice', async () => {
    const err = await expectError(client.query(`insert into auth.users (email) values ('student.a@college.edu')`));
    expect(err).toMatch(/restricted to active college roster|already been claimed/i);
  });

  it('exposes eligibility check without leaking personal data', async () => {
    await client.query(
      `insert into public.roster_entries (email, full_name, account_type, roll_number, department_id, section_id)
       values ('eligible.student@college.edu', 'Eligible Student', 'student', 'CSE-902', $1, $2)`,
      [world.departments.cse, world.sections.cseA],
    );
    const ok = await asUser(client, null, () => client.query(`select public.check_registration_eligibility('Eligible.Student@college.edu') as r`), 'anon');
    expect(ok.rows[0].r).toEqual({ eligible: true, account_type: 'student', reason: null });
    expect(JSON.stringify(ok.rows[0].r)).not.toContain('Eligible Student');

    const unknown = await asUser(client, null, () => client.query(`select public.check_registration_eligibility('nobody@college.edu') as r`), 'anon');
    expect(unknown.rows[0].r.eligible).toBe(false);
    const claimed = await asUser(client, null, () => client.query(`select public.check_registration_eligibility('student.a@college.edu') as r`), 'anon');
    expect(claimed.rows[0].r.eligible).toBe(false);
    const malformed = await asUser(client, null, () => client.query(`select public.check_registration_eligibility('not-an-email') as r`), 'anon');
    expect(malformed.rows[0].r.eligible).toBe(false);
  });

  it('restricts registration to configured college email domains', async () => {
    await client.query(`update public.app_settings set value = '["college.edu"]'::jsonb where key = 'allowed_email_domains'`);
    await client.query(
      `insert into public.roster_entries (email, full_name, account_type, staff_id, department_id)
       values ('someone@gmail.com', 'Outside Domain', 'staff', 'STF-X', $1)`,
      [world.departments.cse],
    );
    const check = await asUser(client, null, () => client.query(`select public.check_registration_eligibility('someone@gmail.com') as r`), 'anon');
    expect(check.rows[0].r.eligible).toBe(false);
    expect(check.rows[0].r.reason).toMatch(/college email/i);
    const signupErr = await expectError(client.query(`insert into auth.users (email) values ('someone@gmail.com')`));
    expect(signupErr).toMatch(/domain is not allowed/i);
    await client.query(`update public.app_settings set value = '[]'::jsonb where key = 'allowed_email_domains'`);
  });

  it('blocks unverified accounts from all data access and actions', async () => {
    const unverified = await createUser(client, {
      key: 'unverified', email: 'unverified@college.edu', full_name: 'Uday Unverified', account_type: 'student',
      department_id: world.departments.cse, section_id: world.sections.cseA, roll_number: 'CSE-903', confirmed: false,
    });
    // the profile exists from signup, but nothing can be done until email is confirmed
    const rows = await asUser(client, unverified.id, () => client.query(`select * from public.permission_requests`));
    expect(rows.rowCount).toBe(0);
    const ctx = await asUser(client, unverified.id, () => client.query(`select public.get_my_context() as ctx`));
    expect(ctx.rows[0].ctx.verified).toBe(false);
    expect(ctx.rows[0].ctx.is_active_user).toBe(false);

    const draftErr = await expectError(
      asUser(client, unverified.id, () =>
        client.query(`select public.save_permission_draft($1::jsonb)`, [JSON.stringify({ permission_type_id: world.permissionTypes.hackathon, ...requestPayload() })]),
      ),
    );
    expect(draftErr).toMatch(/verified, active students/i);

    // once confirmed, the same account works
    await client.query(`update auth.users set email_confirmed_at = now() where id = $1`, [unverified.id]);
    const ok = await asUser(client, unverified.id, () =>
      client.query(`select id from public.save_permission_draft($1::jsonb)`, [JSON.stringify({ permission_type_id: world.permissionTypes.hackathon, ...requestPayload() })]),
    );
    expect(ok.rows[0].id).toBeTruthy();
  });

  it('deactivates accounts securely and immediately revokes access', async () => {
    const temp = await createUser(client, {
      key: 'temp', email: 'temp.student@college.edu', full_name: 'Tara Temp', account_type: 'student',
      department_id: world.departments.cse, section_id: world.sections.cseA, roll_number: 'CSE-904',
    });
    const reqId = await createDraft(client, temp.id, world.permissionTypes.hackathon, requestPayload());
    await addStoredEvidence(client, reqId, temp.id);

    // non-admin cannot deactivate
    const denied = await expectError(
      asUser(client, world.users.coord_cse.id, () => client.query(`select public.admin_set_user_active($1, false, 'testing')`, [temp.id])),
    );
    expect(denied).toMatch(/Only super admins/i);

    // reason is mandatory
    const noReason = await expectError(
      asUser(client, world.users.admin.id, () => client.query(`select public.admin_set_user_active($1, false, '')`, [temp.id])),
    );
    expect(noReason).toMatch(/reason/i);

    await asUser(client, world.users.admin.id, () => client.query(`select public.admin_set_user_active($1, false, 'Graduated / no longer enrolled')`, [temp.id]));

    const own = await asUser(client, temp.id, () => client.query(`select * from public.permission_requests where id = $1`, [reqId]));
    expect(own.rowCount).toBe(0);
    const actionErr = await expectError(
      asUser(client, temp.id, () => client.query(`select public.submit_permission_request($1)`, [reqId])),
    );
    expect(actionErr).toMatch(/verified, active students/i);
    const ctx = await asUser(client, temp.id, () => client.query(`select public.get_my_context() as ctx`));
    expect(ctx.rows[0].ctx.is_active_user).toBe(false);

    // reactivation restores access
    await asUser(client, world.users.admin.id, () => client.query(`select public.admin_set_user_active($1, true, 'Reinstated by admin')`, [temp.id]));
    const restored = await asUser(client, temp.id, () => client.query(`select * from public.permission_requests where id = $1`, [reqId]));
    expect(restored.rowCount).toBe(1);
  });

  it('prevents self-deactivation and removal of the last super admin', async () => {
    const selfErr = await expectError(
      asUser(client, world.users.admin.id, () => client.query(`select public.admin_set_user_active($1, false, 'stepping down')`, [world.users.admin.id])),
    );
    expect(selfErr).toMatch(/cannot deactivate your own account/i);

    // revoke admin2's super admin role using admin
    const admin2Role = (await client.query(`select id from public.role_assignments where user_id = $1 and role = 'super_admin' and is_active`, [world.users.admin2.id])).rows[0].id;
    await asUser(client, world.users.admin.id, () => client.query(`select public.admin_revoke_role($1, 'cleanup')`, [admin2Role]));

    // now admin is the only super admin; revoking their own role must fail
    const adminRole = (await client.query(`select id from public.role_assignments where user_id = $1 and role = 'super_admin' and is_active`, [world.users.admin.id])).rows[0].id;
    const lastErr = await expectError(
      asUser(client, world.users.admin.id, () => client.query(`select public.admin_revoke_role($1, 'mistake')`, [adminRole])),
    );
    expect(lastErr).toMatch(/last active super admin/i);

    // trying to deactivate the sole admin via direct SQL as API user also fails at the guard
    const deactivateErr = await expectError(client.query(`update public.profiles set is_active = false where id = $1`, [world.users.admin.id]));
    expect(deactivateErr).toMatch(/last active super admin/i);

    // restore admin2 as super admin for other test files (separate DBs, but keep state sane)
    await asUser(client, world.users.admin.id, () => client.query(`select public.admin_grant_role($1, 'super_admin', null, null)`, [world.users.admin2.id]));
  });

  it('only lets super admins grant roles and validates role scope', async () => {
    const studentErr = await expectError(
      asUser(client, world.users.student_a.id, () => client.query(`select public.admin_grant_role($1, 'coordinator', $2, null)`, [world.users.student_a.id, world.departments.cse])),
    );
    expect(studentErr).toMatch(/Only super admins/i);

    const coordErr = await expectError(
      asUser(client, world.users.coord_cse.id, () => client.query(`select public.admin_grant_role($1, 'super_admin', null, null)`, [world.users.coord_cse.id])),
    );
    expect(coordErr).toMatch(/Only super admins/i);

    // a student account cannot be granted an administrative role
    const studentAdmin = await expectError(
      asUser(client, world.users.admin.id, () => client.query(`select public.admin_grant_role($1, 'coordinator', $2, null)`, [world.users.student_a.id, world.departments.cse])),
    );
    expect(studentAdmin).toMatch(/Only staff accounts/i);

    // duplicate active assignment rejected
    const dup = await expectError(
      asUser(client, world.users.admin.id, () => client.query(`select public.admin_grant_role($1, 'coordinator', $2, null)`, [world.users.coord_cse.id, world.departments.cse])),
    );
    expect(dup).toMatch(/already holds/i);

    // direct table writes are impossible even for super admins (no INSERT privilege/policy)
    const direct = await expectError(
      asUser(client, world.users.admin.id, () =>
        client.query(`insert into public.role_assignments (user_id, role) values ($1, 'super_admin')`, [world.users.student_a.id]),
      ),
    );
    expect(direct).toMatch(/permission denied/i);
    // students cannot modify their own profile (e.g. change section or account type)
    const profileUpdate = await expectError(
      asUser(client, world.users.student_a.id, () => client.query(`update public.profiles set account_type = 'staff' where id = $1`, [world.users.student_a.id])),
    );
    expect(profileUpdate).toMatch(/permission denied/i);
  });

  it('keeps bootstrap functions out of reach of API roles', async () => {
    for (const role of ['authenticated', 'anon'] as const) {
      const err = await expectError(
        asUser(client, world.users.admin.id, () => client.query(`select public.bootstrap_super_admin('admin@college.edu')`), role),
      );
      expect(err).toMatch(/permission denied/i);
    }
  });

  it('supports admin roster import with per-row validation', async () => {
    const res = await asUser(client, world.users.admin.id, () =>
      client.query(`select public.admin_import_roster($1::jsonb) as r`, [
        JSON.stringify([
          { full_name: 'Imported One', account_type: 'student', roll_number: '25B11CS950', department_id: world.departments.cse, section_id: world.sections.cseA },
          { full_name: 'Imported Two', account_type: 'staff', staff_id: '950', department_id: world.departments.cse },
          { full_name: 'Missing Section', account_type: 'student', roll_number: '25B11CS951', department_id: world.departments.cse },
          { full_name: 'Bad Roll', account_type: 'student', roll_number: 'CS-952', department_id: world.departments.cse, section_id: world.sections.cseA },
          { full_name: 'Bad Staff ID', account_type: 'staff', staff_id: 'EMP-952', department_id: world.departments.cse },
        ]),
      ]),
    );
    const r = res.rows[0].r;
    expect(r.inserted).toBe(2);
    expect(r.skipped).toBe(3);
    expect(r.errors.length).toBe(3);
    const stored = (await client.query(`select email, roll_number, staff_id from public.roster_entries where email like '%@portal.internal' order by email`)).rows;
    expect(stored).toEqual([
      { email: '25b11cs950@portal.internal', roll_number: '25B11CS950', staff_id: null },
      { email: '950@portal.internal', roll_number: null, staff_id: '950' },
    ]);

    // Re-importing the same IDs updates the unclaimed entries instead of duplicating them.
    const again = await asUser(client, world.users.admin.id, () =>
      client.query(`select public.admin_import_roster($1::jsonb) as r`, [
        JSON.stringify([
          { full_name: 'Imported One Updated', account_type: 'student', roll_number: '25B11CS950', department_id: world.departments.cse, section_id: world.sections.cseA },
        ]),
      ]),
    );
    expect(again.rows[0].r.updated).toBe(1);
    expect(again.rows[0].r.inserted).toBe(0);
    expect((await client.query(`select full_name from public.roster_entries where staff_id = '950' or roll_number = '25B11CS950' order by full_name`)).rows.map((x) => x.full_name)).toEqual(['Imported One Updated', 'Imported Two']);

    // non-admin cannot import
    const denied = await expectError(
      asUser(client, world.users.coord_cse.id, () => client.query(`select public.admin_import_roster('[]'::jsonb)`)),
    );
    expect(denied).toMatch(/Only super admins/i);
  });

  it('lets the first super admin be bootstrapped via the owner-only function on a fresh install', async () => {
    // Exercise bootstrap on a throwaway database
    const fresh = await createTestDb('pp_test_bootstrap');
    try {
      const bootCollege = await fresh.client.query(
        `select public.bootstrap_college('Test Institute of Technology', 'Founder Admin', '0001', 'Computer Science', 'cse', '2026-27', '2026-07-01', '2027-06-30') as r`,
      );
      expect(bootCollege.rows[0].r.admin_staff_id).toBe('0001');
      expect(bootCollege.rows[0].r.admin_email).toBe('0001@portal.internal');
      const settings = (await fresh.client.query(`select value from public.app_settings where key = 'allowed_email_domains'`)).rows[0].value;
      expect(settings).toEqual(['portal.internal']);
      const roster = (await fresh.client.query(`select staff_id, email from public.roster_entries`)).rows[0];
      expect(roster).toEqual({ staff_id: '0001', email: '0001@portal.internal' });

      // An unverified account cannot be bootstrapped
      const user = (
        await fresh.client.query<{ id: string }>(
          `insert into auth.users (email, raw_user_meta_data) values ('0001@portal.internal', '{"portal_id":"0001"}'::jsonb) returning id`,
        )
      ).rows[0];
      const unverified = await expectError(fresh.client.query(`select public.bootstrap_super_admin('0001')`));
      expect(unverified).toMatch(/verified first/i);

      await fresh.client.query(`update auth.users set email_confirmed_at = now() where id = $1`, [user.id]);
      const boot = await fresh.client.query(`select public.bootstrap_super_admin('0001') as r`);
      expect(boot.rows[0].r.user_id).toBe(user.id);
      // a second bootstrap attempt must fail
      const again = await expectError(fresh.client.query(`select public.bootstrap_super_admin('0001')`));
      expect(again).toMatch(/already exists/i);
      // the role assignment trigger protects the founder from being removed
      const del = await expectError(fresh.client.query(`delete from public.role_assignments where role = 'super_admin'`));
      expect(del).toMatch(/last active super admin/i);
    } finally {
      await fresh.client.end();
    }
  });
});

void createSubmittedRequest;
void decide;
