import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { BadgeCheck, Eye, EyeOff, GraduationCap, UserPlus, Users } from 'lucide-react';
import { supabase, siteUrl } from '@/lib/supabase';
import { AuthLayout } from './AuthLayout';
import { Alert } from '@/components/ui/misc';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/form';
import { errorMessage } from '@/lib/utils';
import { usePublicSettings } from '@/hooks/useSettings';

interface Eligibility {
  eligible: boolean;
  account_type?: 'student' | 'staff' | null;
  reason?: string | null;
}

export function RegisterPage() {
  const navigate = useNavigate();
  const settings = usePublicSettings();
  const [email, setEmail] = useState('');
  const [checking, setChecking] = useState(false);
  const [eligibility, setEligibility] = useState<Eligibility | null>(null);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const checkEmail = async () => {
    setError(null);
    setEligibility(null);
    const value = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
      setError('Enter a valid email address.');
      return;
    }
    setChecking(true);
    try {
      const { data, error: rpcError } = await supabase.rpc('check_registration_eligibility', { p_email: value });
      if (rpcError) throw rpcError;
      const result = (data ?? { eligible: false, reason: 'Unable to check this email right now.' }) as unknown as Eligibility;
      setEligibility(result);
      if (!result.eligible) setError(result.reason ?? 'This email cannot be registered. Contact your department office.');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setChecking(false);
    }
  };

  const handleRegister = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!eligibility?.eligible) {
      setError('Verify your college email first.');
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
        email: email.trim().toLowerCase(),
        password,
        options: { emailRedirectTo: `${siteUrl}/auth/callback` },
      });
      if (signUpError) throw signUpError;
      if (data.session) {
        navigate('/', { replace: true });
      } else {
        navigate(`/verify-email?email=${encodeURIComponent(email.trim().toLowerCase())}`, { replace: true });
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
      subtitle="Registration is limited to students and staff listed on the college roster. Your administrator adds you before you sign up."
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
        <Field label="College email" htmlFor="register-email" required hint="Use the exact email address entered by the college."
          error={eligibility && !eligibility.eligible ? undefined : null}>
          <div className="flex gap-2">
            <Input
              id="register-email"
              type="email"
              autoComplete="email"
              placeholder="you@college.edu"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                setEligibility(null);
              }}
              onBlur={() => {
                if (email.trim() && !eligibility && !checking) void checkEmail();
              }}
              required
            />
            <Button type="button" variant="outline" onClick={() => void checkEmail()} loading={checking}>
              Verify
            </Button>
          </div>
        </Field>

        {eligibility?.eligible ? (
          <Alert tone="success" title="You are on the roster">
            <p className="flex flex-wrap items-center gap-2">
              {eligibility.account_type === 'student' ? (
                <>
                  <GraduationCap className="size-4" /> Student account found — choose a password to finish.
                </>
              ) : (
                <>
                  <Users className="size-4" /> Staff account found — choose a password to finish.
                </>
              )}
            </p>
            {settings.allowedEmailDomains.length > 0 ? (
              <p className="mt-1 flex items-center gap-1 text-xs">
                <BadgeCheck className="size-3.5" /> Allowed domains: {settings.allowedEmailDomains.join(', ')}
              </p>
            ) : null}
          </Alert>
        ) : null}

        {eligibility?.eligible ? (
          <>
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
            Enter your email and choose <strong>Verify</strong> to check whether your account has been added to the roster. Once verified, you can set a
            password. After registering you will receive a verification link by email.
          </p>
        )}
      </form>
    </AuthLayout>
  );
}
