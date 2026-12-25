import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { CheckCircle2, Eye, EyeOff, GraduationCap, UserPlus, Users } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { normalizePortalId, toInternalAuthEmail } from '@/lib/identity';
import { AuthLayout } from './AuthLayout';
import { Alert } from '@/components/ui/misc';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/form';
import { errorMessage } from '@/lib/utils';

interface Eligibility {
  eligible: boolean;
  account_type?: 'student' | 'staff' | null;
  full_name?: string | null;
  reason?: string | null;
}

export function RegisterPage() {
  const navigate = useNavigate();
  const [portalId, setPortalId] = useState('');
  const [checking, setChecking] = useState(false);
  const [eligibility, setEligibility] = useState<Eligibility | null>(null);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const verifyId = async () => {
    setError(null);
    setEligibility(null);
    const normalizedId = normalizePortalId(portalId);
    if (!normalizedId) {
      setError('Enter your roll number (students) or employee ID (employees).');
      return;
    }
    setChecking(true);
    try {
      const { data, error: lookupError } = await supabase
        .from('roster_entries')
        .select('account_type, full_name, is_active, claimed_by')
        .or(`roll_number.eq.${normalizedId},staff_id.eq.${normalizedId}`)
        .maybeSingle();

      if (lookupError) throw lookupError;
      if (!data) {
        setEligibility({
          eligible: false,
          reason: 'This roll number or employee ID was not found on the roster. Contact your administrator.',
        });
        return;
      }
      if (!data.is_active) {
        setEligibility({
          eligible: false,
          reason: 'This roster entry is inactive. Contact your administrator.',
        });
        return;
      }
      if (data.claimed_by) {
        setEligibility({
          eligible: false,
          reason: 'An account has already been created for this ID. Try signing in instead.',
        });
        return;
      }
      setEligibility({
        eligible: true,
        account_type: data.account_type,
        full_name: data.full_name,
      });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setChecking(false);
    }
  };

  const handleRegister = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    const normalizedId = normalizePortalId(portalId);
    if (!eligibility?.eligible) {
      setError('Verify your roll number or employee ID first.');
      return;
    }
    if (password.length < 8) {
      setError('Choose a password with at least 8 characters.');
      return;
    }
    if (password !== confirm) {
      setError('The passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      const { data, error: signUpError } = await supabase.auth.signUp({
        email: toInternalAuthEmail(normalizedId),
        password,
        options: {
          data: {
            portal_id: normalizedId,
          },
        },
      });
      if (signUpError) throw signUpError;
      if (data.session) {
        navigate('/', { replace: true });
      } else {
        navigate('/login', { replace: true });
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout
      title="Create your account"
      subtitle="Register with your student roll number or employee ID. Your administrator must add you to the roster first."
      footer={
        <>
          Already registered?{' '}
          <Link to="/login" className="font-medium text-brand-600 hover:text-brand-700 hover:underline">
            Sign in
          </Link>
        </>
      }
    >
      <form onSubmit={handleRegister} className="space-y-4" noValidate>
        {error ? <Alert tone="error">{error}</Alert> : null}

        <Field label="Roll number / Employee ID" htmlFor="register-portal-id" required>
          <div className="flex gap-2">
            <Input
              id="register-portal-id"
              type="text"
              autoComplete="username"
              placeholder="e.g. CS2027001 or EMP-001"
              value={portalId}
              onChange={(e) => {
                setPortalId(e.target.value);
                if (eligibility) setEligibility(null);
              }}
              required
              autoFocus
            />
            <Button type="button" variant="outline" onClick={() => void verifyId()} loading={checking}>
              {!checking ? <CheckCircle2 /> : null}
              Verify
            </Button>
          </div>
        </Field>

        {eligibility && !eligibility.eligible ? (
          <Alert tone="warning">{eligibility.reason ?? 'This ID is not eligible for registration.'}</Alert>
        ) : null}

        {eligibility?.eligible ? (
          <>
            <Alert tone="success" title="ID verified on the roster">
              <p className="flex flex-wrap items-center gap-2">
                {eligibility.account_type === 'student' ? (
                  <>
                    <GraduationCap className="size-4" /> Student: <strong>{eligibility.full_name}</strong>
                  </>
                ) : (
                  <>
                    <Users className="size-4" /> Employee: <strong>{eligibility.full_name}</strong>
                  </>
                )}
              </p>
            </Alert>

            <Field label="Password" htmlFor="register-password" required hint="At least 8 characters.">
              <div className="relative">
                <Input
                  id="register-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="pr-10"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-700"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
            </Field>
            <Field label="Confirm password" htmlFor="register-confirm" required>
              <Input
                id="register-confirm"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                required
              />
            </Field>
            <Button type="submit" className="w-full" loading={submitting} size="lg">
              {!submitting ? <UserPlus /> : null}
              Create account
            </Button>
          </>
        ) : (
          <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs leading-relaxed text-slate-500">
            Enter your roll number (students) or employee ID (employees) and choose <strong>Verify</strong> to check whether you are on the roster. Once verified, you can set a password and sign in right away.
          </p>
        )}
      </form>
    </AuthLayout>
  );
}
