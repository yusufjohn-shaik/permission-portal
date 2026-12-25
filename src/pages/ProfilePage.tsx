import { useState } from 'react';
import { KeyRound, ShieldCheck, UserCircle } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/auth';
import { ROLE_LABELS } from '@/lib/types';
import { errorMessage, initials } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, Input } from '@/components/ui/form';
import { Alert, DetailRow, PageHeader } from '@/components/ui/misc';
import { Badge } from '@/components/ui/badge';

export function ProfilePage() {
  const auth = useAuth();
  const profile = auth.context?.profile;
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const changePassword = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    if (password.length < 8) {
      setError('Choose a password with at least 8 characters.');
      return;
    }
    if (password !== confirm) {
      setError('The passwords do not match.');
      return;
    }
    setSaving(true);
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) throw updateError;
      toast.success('Password updated');
      setPassword('');
      setConfirm('');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader title="My profile" description="Your account details and assigned roles. Contact a college administrator if any detail is incorrect." />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <Card>
          <CardHeader className="flex-row items-center gap-3">
            <span className="flex size-12 items-center justify-center rounded-full bg-brand-100 text-sm font-semibold text-brand-700">
              {initials(profile?.full_name)}
            </span>
            <div>
              <CardTitle>{profile?.full_name}</CardTitle>
              <CardDescription>{profile?.email}</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            <dl className="divide-y divide-slate-100">
              <DetailRow label="Account type">{profile?.account_type === 'student' ? 'Student' : 'Staff'}</DetailRow>
              {profile?.roll_number ? <DetailRow label="Roll number">{profile.roll_number}</DetailRow> : null}
              {profile?.staff_id ? <DetailRow label="Staff ID">{profile.staff_id}</DetailRow> : null}
              <DetailRow label="Department">{profile?.department_name ?? '—'}</DetailRow>
              {profile?.section_name ? <DetailRow label="Section">{profile.section_name}</DetailRow> : null}
              <DetailRow label="Email verified">{auth.context?.verified ? 'Yes' : 'No'}</DetailRow>
              <DetailRow label="Account status">
                <Badge tone={profile?.is_active ? 'emerald' : 'rose'}>{profile?.is_active ? 'Active' : 'Deactivated'}</Badge>
              </DetailRow>
            </dl>
          </CardContent>
        </Card>

        <div className="space-y-5">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <ShieldCheck className="size-4 text-slate-400" /> Roles & scopes
              </CardTitle>
              <CardDescription>Permissions are enforced by the database, not by this screen.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {(auth.context?.roles ?? []).length === 0 ? (
                <Alert tone="warning">No active role is assigned to your account yet. Ask a Super Admin to assign one.</Alert>
              ) : (
                <ul className="space-y-2">
                  {(auth.context?.roles ?? []).map((r) => (
                    <li key={r.id} className="rounded-lg border border-slate-200 p-3 text-sm">
                      <p className="font-medium text-slate-900">{ROLE_LABELS[r.role] ?? r.role}</p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {r.department_name ?? 'All departments'}
                        {r.permission_type_name ? ` · ${r.permission_type_name} only` : ''}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
              {auth.context?.is_super_admin ? (
                <p className="text-xs text-slate-500">Super Admin has college-wide access, including administrative overrides and the audit trail.</p>
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <KeyRound className="size-4 text-slate-400" /> Change password
              </CardTitle>
              <CardDescription>Choose a password with at least 8 characters that you do not use elsewhere.</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={changePassword} className="space-y-3" noValidate>
                {error ? <Alert tone="error">{error}</Alert> : null}
                <Field label="New password" htmlFor="profile-new-password" required>
                  <Input id="profile-new-password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
                </Field>
                <Field label="Confirm new password" htmlFor="profile-confirm-password" required>
                  <Input id="profile-confirm-password" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
                </Field>
                <Button type="submit" loading={saving} className="w-full">
                  {!saving ? <UserCircle /> : null} Update password
                </Button>
              </form>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
