import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { AlertTriangle, LogOut, RefreshCw, ShieldAlert } from 'lucide-react';
import { useAuth } from '@/context/auth';
import type { AppRole } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { PageLoader } from '@/components/ui/misc';

function FullPageMessage({
  icon,
  title,
  description,
  actions,
}: {
  icon: React.ReactNode;
  title: string;
  description: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-7 text-center shadow-[var(--shadow-pop)]">
        <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-full bg-slate-100 text-slate-500">{icon}</div>
        <h1 className="text-lg font-semibold text-slate-900">{title}</h1>
        <div className="mt-2 text-sm leading-relaxed text-slate-600">{description}</div>
        {actions ? <div className="mt-5 flex flex-wrap justify-center gap-2">{actions}</div> : null}
      </div>
    </div>
  );
}

export function RequireAuth() {
  const auth = useAuth();
  const location = useLocation();

  if (auth.loading) return <PageLoader label="Starting Permission Portal…" />;

  if (!auth.session) {
    return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  }

  if (auth.contextError && !auth.context) {
    return (
      <FullPageMessage
        icon={<AlertTriangle className="size-6" />}
        title="Unable to load your account"
        description={
          <>
            <p>{auth.contextError}</p>
            <p className="mt-1 text-slate-500">This is usually a temporary connection problem. Retry, or sign out and sign in again.</p>
          </>
        }
        actions={
          <>
            <Button variant="outline" onClick={() => void auth.refreshContext()}>
              <RefreshCw /> Retry
            </Button>
            <Button variant="ghost" onClick={() => void auth.signOut()}>
              <LogOut /> Sign out
            </Button>
          </>
        }
      />
    );
  }

  if (!auth.context) return <PageLoader label="Loading your permissions…" />;

  if (!auth.context.verified) {
    return <Navigate to="/verify-email" replace />;
  }

  if (!auth.context.is_active_user || !auth.context.profile) {
    return (
      <FullPageMessage
        icon={<ShieldAlert className="size-6" />}
        title="Account deactivated"
        description="Your account has been deactivated by a college administrator. You can no longer access the portal. Please contact your department office if you believe this is a mistake."
        actions={
          <Button variant="outline" onClick={() => void auth.signOut()}>
            <LogOut /> Sign out
          </Button>
        }
      />
    );
  }

  return <Outlet />;
}

export function RequireRole({ roles, children }: { roles: AppRole[]; children: React.ReactNode }) {
  const auth = useAuth();
  if (!auth.hasRole(...roles)) return <Navigate to="/no-access" replace />;
  return <>{children}</>;
}

export function HomeRedirect() {
  const auth = useAuth();
  const role = auth.primaryRole;
  if (role === 'super_admin') return <Navigate to="/admin" replace />;
  if (role === 'coordinator' || role === 'dy_hod') return <Navigate to="/review" replace />;
  if (role === 'faculty') return <Navigate to="/faculty" replace />;
  if (role === 'student') return <Navigate to="/student" replace />;
  return <Navigate to="/no-access" replace />;
}
