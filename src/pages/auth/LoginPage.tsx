import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Eye, EyeOff, LogIn } from 'lucide-react';
import { useAuth } from '@/context/auth';
import { AuthLayout } from './AuthLayout';
import { Alert } from '@/components/ui/misc';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/form';
import { errorMessage } from '@/lib/utils';

export function LoginPage() {
  const auth = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const from = (location.state as { from?: string } | null)?.from;

  useEffect(() => {
    if (auth.session && !auth.loading) {
      if (auth.context?.verified) {
        navigate(from && from !== '/login' ? from : '/', { replace: true });
      } else if (auth.context && !auth.context.verified) {
        navigate('/verify-email', { replace: true });
      }
    }
  }, [auth.session, auth.loading, auth.context, from, navigate]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    if (!email.trim() || !password) {
      setError('Enter your email address and password.');
      return;
    }
    setSubmitting(true);
    try {
      await auth.signIn(email, password);
      // The auth listener refreshes context; navigation is handled by the effect above.
    } catch (err) {
      const msg = errorMessage(err);
      if (/verify your email/i.test(msg)) {
        setNotice(msg);
        navigate(`/verify-email?email=${encodeURIComponent(email.trim().toLowerCase())}`, { replace: false });
      } else {
        setError(msg);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout
      title="Sign in to Permission Portal"
      subtitle="Use the college email address that was added to the roster by your administrator."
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
        {notice ? <Alert tone="warning">{notice}</Alert> : null}
        <Field label="College email" htmlFor="login-email" required>
          <Input
            id="login-email"
            type="email"
            autoComplete="email"
            placeholder="you@college.edu"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            autoFocus
          />
        </Field>
        <Field
          label="Password"
          htmlFor="login-password"
          required
          hint={
            <Link to="/forgot-password" className="font-medium text-brand-600 hover:underline">
              Forgot your password?
            </Link>
          }
        >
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
          Email verification is required. If you just registered, open the verification link sent to your inbox before signing in.
        </p>
      </form>
    </AuthLayout>
  );
}
