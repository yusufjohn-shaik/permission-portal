import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { CheckCircle2, MailWarning } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { AuthLayout } from './AuthLayout';
import { Alert, PageLoader } from '@/components/ui/misc';
import { Button } from '@/components/ui/button';
import { errorMessage } from '@/lib/utils';

export function AuthCallbackPage() {
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      const url = new URL(window.location.href);
      const hash = new URLSearchParams(url.hash.replace(/^#/, ''));
      const errorDescription = url.searchParams.get('error_description') ?? hash.get('error_description');
      const errorCode = url.searchParams.get('error_code') ?? hash.get('error_code');
      if (errorDescription || errorCode) {
        if (!cancelled) {
          setError(errorDescription ?? 'This verification link is invalid or has expired.');
          window.history.replaceState({}, document.title, '/auth/callback');
        }
        return;
      }
      const code = url.searchParams.get('code');
      if (code) {
        const { error } = await supabase.auth.exchangeCodeForSession(code);
        if (error && !cancelled) {
          setError(errorMessage(error));
          return;
        }
      }
      // Hash tokens are consumed automatically by supabase-js (detectSessionInUrl).
      const { data } = await supabase.auth.getSession();
      if (cancelled) return;
      if (data.session) {
        window.history.replaceState({}, document.title, '/');
        setDone(true);
        navigate('/', { replace: true });
      } else {
        setError('This verification link is invalid or has expired. Try signing in, or request a new verification email.');
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [navigate]);

  if (done) {
    return (
      <AuthLayout title="Email verified" subtitle="Taking you to your dashboard…">
        <div className="flex flex-col items-center gap-3 py-6 text-center">
          <CheckCircle2 className="size-10 text-emerald-500" />
          <PageLoader label="Redirecting…" />
        </div>
      </AuthLayout>
    );
  }

  if (error) {
    return (
      <AuthLayout
        title="Verification problem"
        subtitle="We could not verify your email address with this link."
        footer={
          <Link to="/login" className="font-medium text-brand-600 hover:underline">
            Back to sign in
          </Link>
        }
      >
        <div className="space-y-4">
          <Alert tone="error" title="Link could not be used">
            <p>{error}</p>
          </Alert>
          <div className="flex items-start gap-2 rounded-lg bg-slate-50 p-3 text-xs leading-relaxed text-slate-500">
            <MailWarning className="mt-0.5 size-4 shrink-0" />
            <p>Verification links expire after a short time and can only be used once. Sign in to request a fresh verification email.</p>
          </div>
          <Button asChild className="w-full" variant="outline">
            <Link to="/login">Go to sign in</Link>
          </Button>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Verifying your email" subtitle="Please wait while we confirm your email address.">
      <PageLoader label="Verifying…" />
    </AuthLayout>
  );
}
