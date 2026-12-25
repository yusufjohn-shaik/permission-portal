import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Eye, EyeOff, KeyRound } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { AuthLayout } from './AuthLayout';
import { Alert, PageLoader } from '@/components/ui/misc';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/form';
import { errorMessage } from '@/lib/utils';

export function ResetPasswordPage() {
  const navigate = useNavigate();
  const [ready, setReady] = useState<'checking' | 'form' | 'invalid' | 'done'>('checking');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const check = async () => {
      const url = new URL(window.location.href);
      const hash = new URLSearchParams(url.hash.replace(/^#/, ''));
      const errorDescription = url.searchParams.get('error_description') ?? hash.get('error_description');
      if (errorDescription) {
        if (!cancelled) setReady('invalid');
        return;
      }
      if (url.searchParams.get('code')) {
        const { error } = await supabase.auth.exchangeCodeForSession(url.searchParams.get('code')!);
        if (error) {
          if (!cancelled) setReady('invalid');
          return;
        }
        window.history.replaceState({}, document.title, '/reset-password');
      }
      if (hash.get('type') === 'recovery' || hash.get('access_token')) {
        // supabase-js consumes the hash and emits PASSWORD_RECOVERY.
        await new Promise((r) => setTimeout(r, 400));
      }
      const { data } = await supabase.auth.getSession();
      if (cancelled) return;
      if (data.session) {
        setReady('form');
      } else {
        // Give detectSessionInUrl a brief moment, then show the invalid state.
        await new Promise((r) => setTimeout(r, 1200));
        const retry = await supabase.auth.getSession();
        if (!cancelled) setReady(retry.data.session ? 'form' : 'invalid');
      }
    };
    void check();
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY' && session) setReady('form');
    });
    return () => {
      cancelled = true;
      sub.subscription.unsubscribe();
    };
  }, []);

  const handleSubmit = async (event: React.FormEvent) => {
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
    setSubmitting(true);
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) throw updateError;
      setReady('done');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  if (ready === 'checking') {
    return (
      <AuthLayout title="Checking your reset link" subtitle="One moment…">
        <PageLoader label="Validating link…" />
      </AuthLayout>
    );
  }

  if (ready === 'invalid') {
    return (
      <AuthLayout
        title="Reset link invalid or expired"
        subtitle="Password reset links can only be used once and expire after a short time."
        footer={
          <Link to="/login" className="font-medium text-brand-600 hover:underline">
            Back to sign in
          </Link>
        }
      >
        <div className="space-y-4">
          <Alert tone="error">Request a new reset link from the “Forgot your password?” page.</Alert>
          <Button asChild className="w-full">
            <Link to="/forgot-password">Request a new link</Link>
          </Button>
        </div>
      </AuthLayout>
    );
  }

  if (ready === 'done') {
    return (
      <AuthLayout title="Password updated" subtitle="Your password has been changed and you are signed in.">
        <div className="space-y-4">
          <Alert tone="success">Use your new password the next time you sign in.</Alert>
          <Button className="w-full" onClick={() => navigate('/', { replace: true })}>
            Continue to Permission Portal
          </Button>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Choose a new password" subtitle="Pick a strong password with at least 8 characters that you do not use elsewhere.">
      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        {error ? <Alert tone="error">{error}</Alert> : null}
        <Field label="New password" htmlFor="reset-password" required>
          <div className="relative">
            <Input
              id="reset-password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="pr-10"
              required
              autoFocus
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
        <Field label="Confirm new password" htmlFor="reset-confirm" required>
          <Input
            id="reset-confirm"
            type={showPassword ? 'text' : 'password'}
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            required
          />
        </Field>
        <Button type="submit" className="w-full" loading={submitting} size="lg">
          {!submitting ? <KeyRound /> : null}
          Update password
        </Button>
      </form>
    </AuthLayout>
  );
}
