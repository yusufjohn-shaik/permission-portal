import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Eye, EyeOff, LogIn } from 'lucide-react';
import { useAuth } from '@/context/auth';
import { AuthLayout } from './AuthLayout';
import { Alert } from '@/components/ui/misc';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/form';
import { normalizePortalId } from '@/lib/identity';
import { errorMessage } from '@/lib/utils';

export function LoginPage() {
  const auth = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [portalId, setPortalId] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const from = (location.state as { from?: string } | null)?.from;

  useEffect(() => {
    if (auth.session && !auth.loading && auth.context) {
      navigate(from && from !== '/login' ? from : '/', { replace: true });
    }
  }, [auth.session, auth.loading, auth.context, from, navigate]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    const normalizedId = normalizePortalId(portalId);
    if (!normalizedId || !password) {
      setError('Enter your roll number or employee ID and password.');
      return;
    }
    setSubmitting(true);
    try {
      await auth.signIn(normalizedId, password);
      // The auth listener refreshes context; navigation is handled by the effect above.
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout
      title="Sign in to Permission Portal"
      subtitle="Use your student roll number or employee ID added to the roster by your administrator."
      footer={
        <>
          New here?{' '}
          <Link to="/register" className="font-medium text-brand-600 hover:text-brand-700 hover:underline">
            Create your account
          </Link>
        </>
      }
    >
      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        {error ? <Alert tone="error">{error}</Alert> : null}
        <Field label="Roll number / Employee ID" htmlFor="login-portal-id" required>
          <Input
            id="login-portal-id"
            type="text"
            autoComplete="username"
            placeholder="e.g. CS2027001 or EMP-001"
            value={portalId}
            onChange={(e) => setPortalId(e.target.value)}
            required
            autoFocus
          />
        </Field>
        <Field label="Password" htmlFor="login-password" required>
          <div className="relative">
            <Input
              id="login-password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              placeholder="••••••••"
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
        <Button type="submit" className="w-full" loading={submitting} size="lg">
          {!submitting ? <LogIn /> : null}
          Sign in
        </Button>
        <p className="text-center text-xs leading-relaxed text-slate-400">
          Need help signing in? Contact your college administrator to reset your password or verify your ID on the roster.
        </p>
      </form>
    </AuthLayout>
  );
}
