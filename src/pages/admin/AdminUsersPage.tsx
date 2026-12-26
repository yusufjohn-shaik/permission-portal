import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, Pencil, Plus, Search, ShieldCheck, UserCheck, UserCog, UserX, Users } from 'lucide-react';
import { toast } from 'sonner';
import {
  adminGrantRole,
  adminRevokeRole,
  adminSetUserActive,
  adminUpdateProfile,
  fetchCategories,
  listAcademicYears,
  listDepartments,
  listProfiles,
  listRoleAssignments,
  listSections,
} from '@/lib/api';
import { ROLE_LABELS, type AppRole, type Tables } from '@/lib/types';
import { errorMessage, formatRelative } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Field, Input, Select, Textarea } from '@/components/ui/form';
import { Alert, DetailRow, EmptyState, PageHeader, Skeleton, StatCard, TBody, TD, TH, THead, TR, Table, Tabs } from '@/components/ui/misc';

const ROLE_TONES: Record<AppRole, 'sky' | 'indigo' | 'amber' | 'violet' | 'emerald'> = {
  student: 'sky',
  faculty: 'indigo',
  coordinator: 'amber',
  dy_hod: 'violet',
  super_admin: 'emerald',
};

type Profile = Tables<'profiles'>;
type Assignment = Tables<'role_assignments'>;

function GrantRoleDialog({
  open,
  onOpenChange,
  presetUserId,
  profiles,
  departments,
  categories,
  onGranted,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  presetUserId?: string;
  profiles: Profile[];
  departments: Tables<'departments'>[];
  categories: { id: string; name: string }[];
  onGranted: () => void;
}) {
  const [userId, setUserId] = useState(presetUserId ?? '');
  const [role, setRole] = useState<AppRole>('coordinator');
  const [departmentId, setDepartmentId] = useState('');
  const [permissionTypeId, setPermissionTypeId] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const needsDepartment = role !== 'super_admin';
  const canScopeType = role === 'coordinator';
  const selectedProfile = profiles.find((p) => p.id === userId);

  const submit = async () => {
    setError(null);
    if (!userId) {
      setError('Choose the user who should receive the role.');
      return;
    }
    if (needsDepartment && !departmentId) {
      setError('Choose the department this role applies to.');
      return;
    }
    if (role === 'student' && selectedProfile?.account_type !== 'student') {
      setError('The student role can only be assigned to a student account.');
      return;
    }
    if ((role === 'faculty' || role === 'coordinator' || role === 'dy_hod') && selectedProfile?.account_type !== 'staff') {
      setError(`${ROLE_LABELS[role]} can only be assigned to a staff account.`);
      return;
    }
    setSaving(true);
    try {
      await adminGrantRole({
        userId,
        role,
        departmentId: needsDepartment ? departmentId : null,
        permissionTypeId: canScopeType && permissionTypeId ? permissionTypeId : null,
      });
      toast.success(`${ROLE_LABELS[role]} role assigned`);
      onGranted();
      onOpenChange(false);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>Assign a role</DialogTitle>
          <DialogDescription>Roles are additive and scoped. The database refuses roles that conflict with the account type or the last Super Admin rule.</DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-4">
          {error ? <Alert tone="error">{error}</Alert> : null}
          <Field label="User" htmlFor="grant-user" required hint={selectedProfile ? `${selectedProfile.roll_number ?? selectedProfile.staff_id ?? '—'} · ${selectedProfile.account_type === 'student' ? 'Student' : 'Employee'} account` : undefined}>
            <Select id="grant-user" value={userId} onChange={(e) => setUserId(e.target.value)} disabled={Boolean(presetUserId)}>
              <option value="">Select a user…</option>
              {profiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.full_name} — {p.roll_number ?? p.staff_id ?? '—'}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Role" htmlFor="grant-role" required>
            <Select id="grant-role" value={role} onChange={(e) => setRole(e.target.value as AppRole)}>
              {(Object.keys(ROLE_LABELS) as AppRole[]).map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABELS[r]}
                </option>
              ))}
            </Select>
          </Field>
          {role === 'super_admin' ? (
            <Alert tone="warning">Super Admin has college-wide access, including overrides, settings and audit logs. Assign only to trusted administrators.</Alert>
          ) : (
            <Field label="Department scope" htmlFor="grant-dept" required>
              <Select id="grant-dept" value={departmentId} onChange={(e) => setDepartmentId(e.target.value)}>
                <option value="">Select department…</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.code} — {d.name}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          {canScopeType ? (
            <Field label="Permission category scope" htmlFor="grant-type" hint="Leave blank to allow this coordinator to review every category for the department.">
              <Select id="grant-type" value={permissionTypeId} onChange={(e) => setPermissionTypeId(e.target.value)}>
                <option value="">All categories</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
          <p className="rounded-lg bg-slate-50 p-3 text-xs leading-relaxed text-slate-500">
            {role === 'coordinator'
              ? 'Coordinators review requests from students in their department (optionally only selected categories).'
              : role === 'dy_hod'
                ? 'Deputy HoDs review escalated requests (duration above the category threshold) from their department.'
                : role === 'faculty'
                  ? 'Faculty see only approved permissions of students in classes they teach or cover, with no reasons or evidence.'
                  : role === 'student'
                    ? 'Students can create and track their own permission requests.'
                    : 'Super Admins configure the system and can override decisions with an audited reason.'}
          </p>
        </DialogBody>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} loading={saving}>
            {!saving ? <UserCheck /> : null} Assign role
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RevokeDialog({
  assignment,
  open,
  onOpenChange,
  onRevoked,
}: {
  assignment: Assignment | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRevoked: () => void;
}) {
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!assignment) return null;
  const submit = async () => {
    setError(null);
    setSaving(true);
    try {
      await adminRevokeRole(assignment.id, reason.trim() || undefined);
      toast.success('Role revoked');
      setReason('');
      onRevoked();
      onOpenChange(false);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>Revoke {ROLE_LABELS[assignment.role]} role</DialogTitle>
          <DialogDescription>The user immediately loses the access granted by this assignment. Existing decisions are kept; history shows who acted.</DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-3">
          {error ? <Alert tone="error">{error}</Alert> : null}
          <Field label="Reason" htmlFor="revoke-reason" hint="Recorded in the administrative audit log.">
            <Textarea id="revoke-reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Role no longer required" />
          </Field>
        </DialogBody>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            Cancel
          </Button>
          <Button variant="destructive" onClick={() => void submit()} loading={saving}>
            {!saving ? <UserX /> : null} Revoke role
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function UserDetailDialog({
  profile,
  open,
  onOpenChange,
  departments,
  sections,
  assignments,
  categories,
  onChanged,
}: {
  profile: Profile | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  departments: Tables<'departments'>[];
  sections: Tables<'sections'>[];
  assignments: Assignment[];
  categories: { id: string; name: string }[];
  onChanged: () => void;
}) {
  const [fullName, setFullName] = useState(profile?.full_name ?? '');
  const [departmentId, setDepartmentId] = useState(profile?.department_id ?? '');
  const [sectionId, setSectionId] = useState(profile?.section_id ?? '');
  const [savingProfile, setSavingProfile] = useState(false);
  const [toggling, setToggling] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [grantOpen, setGrantOpen] = useState(false);
  const [revokeTarget, setRevokeTarget] = useState<Assignment | null>(null);

  if (!profile) return null;
  const mine = assignments.filter((a) => a.user_id === profile.id);
  const profileSections = sections.filter((s) => s.department_id === departmentId);
  const deptById = new Map(departments.map((d) => [d.id, d]));
  const sectionById = new Map(sections.map((s) => [s.id, s]));
  const categoryById = new Map(categories.map((c) => [c.id, c]));

  const saveProfile = async () => {
    setError(null);
    if (fullName.trim().length < 2) {
      setError('Full name must be at least 2 characters.');
      return;
    }
    setSavingProfile(true);
    try {
      await adminUpdateProfile({
        profileId: profile.id,
        fullName: fullName.trim(),
        departmentId,
        sectionId: profile.account_type === 'student' ? sectionId || null : null,
      });
      toast.success('Profile updated');
      onChanged();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSavingProfile(false);
    }
  };

  const toggleActive = async () => {
    setError(null);
    if (profile.is_active && reason.trim().length < 3) {
      setError('Enter a reason of at least 3 characters before deactivating an account.');
      return;
    }
    setToggling(true);
    try {
      await adminSetUserActive(profile.id, !profile.is_active, reason.trim() || undefined);
      toast.success(profile.is_active ? 'Account deactivated' : 'Account reactivated');
      setReason('');
      onChanged();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setToggling(false);
    }
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent size="lg">
          <DialogHeader>
            <DialogTitle className="flex flex-wrap items-center gap-2">
              {profile.full_name}
              <Badge tone={profile.is_active ? 'emerald' : 'rose'}>{profile.is_active ? 'Active' : 'Deactivated'}</Badge>
            </DialogTitle>
            <DialogDescription>
              {profile.roll_number ?? profile.staff_id ?? '—'} · {profile.account_type === 'student' ? 'Student' : 'Employee'} account · Joined {formatRelative(profile.created_at)}
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-5">
            {error ? <Alert tone="error">{error}</Alert> : null}

            <section className="space-y-3">
              <h3 className="text-sm font-semibold text-slate-800">Identity & placement</h3>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Full name" htmlFor="user-full-name" required>
                  <Input id="user-full-name" value={fullName} onChange={(e) => setFullName(e.target.value)} maxLength={120} />
                </Field>
                <Field label="Department" htmlFor="user-department" required>
                  <Select id="user-department" value={departmentId} onChange={(e) => { setDepartmentId(e.target.value); setSectionId(''); }}>
                    {departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.code} — {d.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                {profile.account_type === 'student' ? (
                  <Field label="Section" htmlFor="user-section" hint={profileSections.length === 0 ? 'No sections exist for this department yet.' : undefined}>
                    <Select id="user-section" value={sectionId} onChange={(e) => setSectionId(e.target.value)}>
                      <option value="">No section</option>
                      {profileSections.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} (Year {s.year_of_study})
                        </option>
                      ))}
                    </Select>
                  </Field>
                ) : null}
              </div>
              <dl className="grid gap-x-6 rounded-lg border border-slate-200 p-3 sm:grid-cols-2">
                <DetailRow label="Roll number">{profile.roll_number ?? '—'}</DetailRow>
                <DetailRow label="Employee ID">{profile.staff_id ?? '—'}</DetailRow>
                <DetailRow label="Department">{deptById.get(profile.department_id)?.name ?? '—'}</DetailRow>
                <DetailRow label="Section">{profile.section_id ? sectionById.get(profile.section_id)?.name ?? '—' : '—'}</DetailRow>
              </dl>
              <Button size="sm" onClick={() => void saveProfile()} loading={savingProfile}>
                {!savingProfile ? <Pencil /> : null} Save profile changes
              </Button>
            </section>

            <section className="space-y-3 border-t border-slate-100 pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-slate-800">Roles</h3>
                  <p className="text-xs text-slate-500">Active and past role assignments for this user.</p>
                </div>
                <Button size="sm" onClick={() => setGrantOpen(true)}>
                  <Plus /> Add role
                </Button>
              </div>
              {mine.length === 0 ? (
                <p className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-3 text-xs text-slate-500">No roles assigned yet.</p>
              ) : (
                <ul className="space-y-2">
                  {mine.map((a) => (
                    <li key={a.id} className={`flex flex-col gap-2 rounded-lg border p-3 sm:flex-row sm:items-center sm:justify-between ${a.is_active ? 'border-slate-200 bg-white' : 'border-slate-100 bg-slate-50 opacity-70'}`}>
                      <div className="min-w-0">
                        <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-slate-800">
                          <Badge tone={ROLE_TONES[a.role]}>{ROLE_LABELS[a.role]}</Badge>
                          {!a.is_active ? <Badge tone="slate">Revoked</Badge> : null}
                        </p>
                        <p className="mt-1 text-xs text-slate-500">
                          {a.department_id ? deptById.get(a.department_id)?.name ?? 'Department' : 'All departments'}
                          {a.permission_type_id ? ` · ${categoryById.get(a.permission_type_id)?.name ?? 'Category'} only` : a.role === 'coordinator' ? ' · All categories' : ''}
                          {' · '}
                          {a.is_active ? `Assigned ${formatRelative(a.created_at)}` : `Revoked ${a.revoked_at ? formatRelative(a.revoked_at) : ''}`}
                        </p>
                      </div>
                      {a.is_active ? (
                        <Button size="sm" variant="ghost" className="text-rose-600 hover:bg-rose-50" onClick={() => setRevokeTarget(a)}>
                          Revoke
                        </Button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="space-y-3 border-t border-slate-100 pt-4">
              <h3 className="text-sm font-semibold text-slate-800">Account access</h3>
              <Field
                label={profile.is_active ? 'Reason for deactivation' : 'Reason for reactivation'}
                htmlFor="user-active-reason"
                required={profile.is_active}
                hint="Recorded in the administrative audit log."
              >
                <Textarea id="user-active-reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={profile.is_active ? 'e.g. No longer enrolled / graduated' : 'e.g. Verified with department office'} />
              </Field>
              <Button variant={profile.is_active ? 'destructive' : 'success'} size="sm" onClick={() => void toggleActive()} loading={toggling}>
                {!toggling ? profile.is_active ? <UserX /> : <UserCheck /> : null}
                {profile.is_active ? 'Deactivate account' : 'Reactivate account'}
              </Button>
              {profile.is_active ? (
                <p className="text-xs leading-relaxed text-slate-400">
                  Deactivated users cannot open workflow pages or download evidence. Their historical decisions remain attributed to them. The last active Super Admin cannot be deactivated.
                </p>
              ) : null}
            </section>
          </DialogBody>
        </DialogContent>
      </Dialog>

      {grantOpen ? (
        <GrantRoleDialog
          key={`grant-${profile.id}`}
          open={grantOpen}
          onOpenChange={setGrantOpen}
          presetUserId={profile.id}
          profiles={[profile]}
          departments={departments}
          categories={categories}
          onGranted={onChanged}
        />
      ) : null}
      {revokeTarget ? (
        <RevokeDialog
          key={revokeTarget.id}
          assignment={revokeTarget}
          open={Boolean(revokeTarget)}
          onOpenChange={(next) => !next && setRevokeTarget(null)}
          onRevoked={onChanged}
        />
      ) : null}
    </>
  );
}

export function AdminUsersPage() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<'people' | 'roles'>('people');
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'student' | 'staff'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [selectedProfileId, setSelectedProfileId] = useState<string | null>(null);
  const [grantOpen, setGrantOpen] = useState(false);

  const profilesQuery = useQuery({ queryKey: ['admin-profiles'], queryFn: listProfiles });
  const assignmentsQuery = useQuery({ queryKey: ['admin-role-assignments'], queryFn: listRoleAssignments });
  const deptQuery = useQuery({ queryKey: ['departments'], queryFn: listDepartments });
  const sectionQuery = useQuery({ queryKey: ['sections'], queryFn: listSections });
  const yearQuery = useQuery({ queryKey: ['academic-years'], queryFn: listAcademicYears });
  const categoriesQuery = useQuery({ queryKey: ['categories', 'all'], queryFn: () => fetchCategories(false), staleTime: 5 * 60_000 });

  const profiles = profilesQuery.data ?? [];
  const assignments = assignmentsQuery.data ?? [];
  const departments = deptQuery.data ?? [];
  const sections = sectionQuery.data ?? [];
  const categories = (categoriesQuery.data ?? []).map((c) => ({ id: c.id, name: c.name }));
  const currentYear = yearQuery.data?.find((y) => y.is_current) ?? yearQuery.data?.[0];

  const deptById = useMemo(() => new Map(departments.map((d) => [d.id, d])), [departments]);
  const sectionById = useMemo(() => new Map(sections.map((s) => [s.id, s])), [sections]);
  const selectedProfile = profiles.find((p) => p.id === selectedProfileId) ?? null;
  const activeAssignments = assignments.filter((a) => a.is_active);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return profiles.filter((p) => {
      if (typeFilter !== 'all' && p.account_type !== typeFilter) return false;
      if (statusFilter === 'active' && !p.is_active) return false;
      if (statusFilter === 'inactive' && p.is_active) return false;
      if (q) {
        const hay = `${p.full_name} ${p.roll_number ?? ''} ${p.staff_id ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [profiles, search, typeFilter, statusFilter]);

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['admin-profiles'] }),
      queryClient.invalidateQueries({ queryKey: ['admin-role-assignments'] }),
      queryClient.invalidateQueries({ queryKey: ['admin-stats'] }),
    ]);
  };

  const unassigned = profiles.filter((p) => p.is_active && !activeAssignments.some((a) => a.user_id === p.id));

  return (
    <div className="space-y-5">
      <PageHeader
        title="Users & roles"
        description="Manage registered accounts, assign scoped roles and deactivate accounts that should no longer access the portal. Teacher, coordinator and Deputy HoD scopes apply per department."
        actions={
          <Button onClick={() => setGrantOpen(true)}>
            <UserCog /> Assign role
          </Button>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Registered users" value={profiles.length} hint={`${profiles.filter((p) => p.account_type === 'student').length} students · ${profiles.filter((p) => p.account_type === 'staff').length} staff`} icon={<Users className="size-4" />} tone="brand" />
        <StatCard label="Active accounts" value={profiles.filter((p) => p.is_active).length} hint={`${profiles.filter((p) => !p.is_active).length} deactivated`} icon={<UserCheck className="size-4" />} tone="emerald" />
        <StatCard label="Active role grants" value={activeAssignments.length} hint={`${assignments.length - activeAssignments.length} revoked`} icon={<ShieldCheck className="size-4" />} tone="violet" />
        <StatCard label="Active users without a role" value={unassigned.length} hint={unassigned.length > 0 ? 'These users cannot use the portal yet' : 'Everyone has at least one role'} icon={<KeyRound className="size-4" />} tone={unassigned.length > 0 ? 'amber' : 'slate'} />
      </div>

      {unassigned.length > 0 ? (
        <Alert tone="warning" title={`${unassigned.length} registered user${unassigned.length === 1 ? '' : 's'} without an active role`}>
          Registration verifies roster eligibility but does not grant roles automatically. Assign roles so they can use the portal:{' '}
          {unassigned
            .slice(0, 6)
            .map((p) => p.full_name)
            .join(', ')}
          {unassigned.length > 6 ? ', …' : ''}.
        </Alert>
      ) : null}

      {profilesQuery.error ? <Alert tone="error">{(profilesQuery.error as Error).message}</Alert> : null}

      <Tabs
        value={tab}
        onChange={(v) => setTab(v as typeof tab)}
        tabs={[
          { value: 'people', label: 'People', count: profiles.length },
          { value: 'roles', label: 'Active role grants', count: activeAssignments.length },
        ]}
      />

      {tab === 'people' ? (
        <Card>
          <CardHeader className="gap-3">
            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
              <div className="relative min-w-0 flex-1 sm:max-w-xs">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
                <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, roll no, employee ID…" className="pl-8" aria-label="Search users" />
              </div>
              <Select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value as typeof typeFilter)} className="sm:w-40" aria-label="Account type">
                <option value="all">All types</option>
                <option value="student">Students</option>
                <option value="staff">Staff</option>
              </Select>
              <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)} className="sm:w-40" aria-label="Account status">
                <option value="all">All statuses</option>
                <option value="active">Active</option>
                <option value="inactive">Deactivated</option>
              </Select>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            {profilesQuery.isLoading ? (
              <div className="space-y-3 p-5">
                {[0, 1, 2].map((i) => (
                  <Skeleton key={i} className="h-12 w-full" />
                ))}
              </div>
            ) : filtered.length === 0 ? (
              <div className="p-5">
                <EmptyState icon={<Users className="size-5" />} title={profiles.length === 0 ? 'No registered users yet' : 'No users match these filters'} description={profiles.length === 0 ? 'People appear here after they register on the roster with their roll number or employee ID.' : 'Try another search or filter.'} />
              </div>
            ) : (
              <Table>
                <THead>
                  <TR className="hover:bg-transparent">
                    <TH>User</TH>
                    <TH>Type</TH>
                    <TH>Department / Section</TH>
                    <TH>Roles</TH>
                    <TH>Status</TH>
                    <TH className="text-right">Manage</TH>
                  </TR>
                </THead>
                <TBody>
                  {filtered.map((p) => {
                    const roles = activeAssignments.filter((a) => a.user_id === p.id);
                    return (
                      <TR key={p.id}>
                        <TD>
                          <p className="font-medium text-slate-900">{p.full_name}</p>
                          <p className="font-mono text-xs text-slate-500">{p.roll_number ?? p.staff_id ?? '—'}</p>
                        </TD>
                        <TD>
                          <Badge tone={p.account_type === 'student' ? 'sky' : 'violet'}>{p.account_type === 'student' ? 'Student' : 'Staff'}</Badge>
                          <p className="mt-1 font-mono text-[11px] text-slate-400">{p.roll_number ?? p.staff_id ?? '—'}</p>
                        </TD>
                        <TD className="text-xs">
                          {deptById.get(p.department_id)?.code ?? '—'}
                          {p.section_id ? <span className="block text-slate-500">{sectionById.get(p.section_id)?.name ?? 'Section'}</span> : null}
                        </TD>
                        <TD>
                          {roles.length === 0 ? (
                            <span className="text-xs text-amber-700">No role</span>
                          ) : (
                            <div className="flex flex-wrap gap-1">
                              {[...new Set(roles.map((r) => r.role))].map((role) => (
                                <Badge key={role} tone={ROLE_TONES[role]}>
                                  {ROLE_LABELS[role]}
                                </Badge>
                              ))}
                            </div>
                          )}
                        </TD>
                        <TD>
                          <Badge tone={p.is_active ? 'emerald' : 'rose'}>{p.is_active ? 'Active' : 'Deactivated'}</Badge>
                        </TD>
                        <TD className="text-right">
                          <Button size="sm" variant="outline" onClick={() => setSelectedProfileId(p.id)}>
                            <Pencil /> Manage
                          </Button>
                        </TD>
                      </TR>
                    );
                  })}
                </TBody>
              </Table>
            )}
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="p-0">
            {activeAssignments.length === 0 ? (
              <div className="p-5">
                <EmptyState icon={<ShieldCheck className="size-5" />} title="No active role grants" description="Assign roles to registered users so they can submit or review requests." action={<Button onClick={() => setGrantOpen(true)}>Assign a role</Button>} />
              </div>
            ) : (
              <Table>
                <THead>
                  <TR className="hover:bg-transparent">
                    <TH>User</TH>
                    <TH>Role</TH>
                    <TH>Department</TH>
                    <TH>Category scope</TH>
                    <TH>Assigned</TH>
                  </TR>
                </THead>
                <TBody>
                  {activeAssignments.map((a) => {
                    const p = profiles.find((x) => x.id === a.user_id);
                    return (
                      <TR key={a.id}>
                        <TD>
                          <p className="font-medium text-slate-900">{p?.full_name ?? 'Unknown user'}</p>
                          <p className="font-mono text-xs text-slate-500">{p?.roll_number ?? p?.staff_id ?? ''}</p>
                        </TD>
                        <TD>
                          <Badge tone={ROLE_TONES[a.role]}>{ROLE_LABELS[a.role]}</Badge>
                        </TD>
                        <TD className="text-xs">{a.department_id ? deptById.get(a.department_id)?.name ?? '—' : 'All departments'}</TD>
                        <TD className="text-xs">{a.permission_type_id ? categories.find((c) => c.id === a.permission_type_id)?.name ?? '—' : a.role === 'coordinator' ? 'All categories' : '—'}</TD>
                        <TD className="text-xs text-slate-500">{formatRelative(a.created_at)}</TD>
                      </TR>
                    );
                  })}
                </TBody>
              </Table>
            )}
          </CardContent>
        </Card>
      )}

      {currentYear && sections.length === 0 ? (
        <Alert tone="info">Sections for {currentYear.name} have not been created yet. Students need a section for roster import and enrolment.</Alert>
      ) : null}

      {selectedProfile ? (
        <UserDetailDialog
          key={`${selectedProfile.id}-${selectedProfile.updated_at}`}
          profile={selectedProfile}
          open={Boolean(selectedProfile)}
          onOpenChange={(next) => !next && setSelectedProfileId(null)}
          departments={departments}
          sections={sections}
          assignments={assignments}
          categories={categories}
          onChanged={() => void refresh()}
        />
      ) : null}

      {grantOpen ? (
        <GrantRoleDialog
          key="grant-new"
          open={grantOpen}
          onOpenChange={setGrantOpen}
          profiles={profiles}
          departments={departments}
          categories={categories}
          onGranted={() => void refresh()}
        />
      ) : null}
    </div>
  );
}
