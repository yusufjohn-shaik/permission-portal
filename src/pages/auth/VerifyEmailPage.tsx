import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { MailCheck, RefreshCw, Send } from 'lucide-react';
import { supabase, siteUrl } from '@/lib/supabase';
import { useAuth } from '@/context/auth';
import { AuthLayout } from './AuthLayout';
import { Alert, PageLoader } from '@/components/ui/misc';
import { Button } from '@/components/ui/button';
import { errorMessage } from '@/lib/utils';

export function VerifyEmailPage() {
  const auth = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [resending, setResending] = useState(false);
  const [checking, setChecking] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const email = auth.context?.profile?.email ?? params.get('email') ?? '';

  useEffect(() => {
    if (auth.context?.verified) navigate('/', { replace: true });
  }, [auth.context, navigate]);

  useEffect(() => {
    if (auth.session) void auth.refreshContext();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth.session?.access_token]);

  if (auth.loading) return <PageLoader label="Checking your session…" />;

  const resend = async () => {
    setError(null);
    setMessage(null);
    const target = (email || '').trim().toLowerCase();
    if (!target) {
      setError('We do not know which email to resend to. Please go back to sign in.');
      return;
    }
    setResending(true);
    try {
      const { error: resendError } = await supabase.auth.resend({
        type: 'signup',
        email: target,
        options: { emailRedirectTo: `${siteUrl}/auth/callback` },
      });
      if (resendError) throw resendError;
      setMessage(`A new verification link has been sent to ${target}. Check your inbox and spam folder.`);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setResending(false);
    }
  };

  const refresh = async () => {
    setError(null);
    setMessage(null);
    setChecking(true);
    try {
      if (auth.session) {
        await supabase.auth.refreshSession();
        const ctx = await auth.refreshContext();
        if (ctx?.verified) {
          navigate('/', { replace: true });
          return;
        }
      }
      setMessage('Still not verified. Open the link in your email, then try again.');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setChecking(false);
    }
  };

  return (
    <AuthLayout
      title="Verify your email address"
      subtitle={
        auth.session
          ? 'Your account exists and is waiting for email verification. Other pages stay locked until your email is confirmed.'
          : 'Open the verification link we emailed you after registration, then sign in.'
      }
      footer={
        <Link to="/login" className="font-medium text-brand-600 hover:underline">
          Back to sign in
        </Link>
      }
    >
      <div className="space-y-4">
        <div className="flex items-start gap-3 rounded-lg border border-sky-200 bg-sky-50 p-4 text-sm text-sky-900">
          <MailCheck className="mt-0.5 size-5 shrink-0" />
          <div className="min-w-0 space-y-1">
            <p className="font-medium">Check your email inbox</p>
            <p className="leading-relaxed">
              We sent a verification link{email ? (
                <>
                  {' '}to <span className="font-semibold break-all">{email}</span>
                </>
              ) : null}
              . The link opens <code className="rounded bg-white/60 px-1 font-mono text-xs">/auth/callback</code> and confirms your address automatically.
            </p>
          </div>
        </div>

        {message ? <Alert tone="success">{message}</Alert> : null}
        {error ? <Alert tone="error">{error}</Alert> : null}

        {auth.session ? (
          <>
            <Button className="w-full" onClick={() => void refresh()} loading={checking} variant="default">
              {!checking ? <RefreshCw /> : null}
              I have verified my email — refresh access
            </Button>
            <Button className="w-full" onClick={() => void resend()} loading={resending} variant="outline">
              {!resending ? <Send /> : null}
              Resend verification email
            </Button>
            <Button className="w-full" variant="ghost" onClick={() => void auth.signOut()}>
              Use a different account
            </Button>
          </>
        ) : (
          <Button asChild className="w-full" variant="outline">
            <Link to="/login">Go to sign in</Link>
          </Button>
        )}

        <p className="text-xs leading-relaxed text-slate-400">
          Did not receive it? Wait a minute, check spam, then resend. Links can only be used once and expire.
        </p>
      </div>
    </AuthLayout>
  );
}
