import { Link } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import { usePublicSettings } from '@/hooks/useSettings';

export function AuthLayout({
  title,
  subtitle,
  children,
  footer,
}: {
  title: string;
  subtitle?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  const settings = usePublicSettings();
  return (
    <div className="flex min-h-screen flex-col bg-gradient-to-br from-slate-50 via-white to-brand-50/60">
      <header className="flex items-center justify-between px-4 py-4 sm:px-8">
        <Link to="/" className="flex items-center gap-2.5">
          <span className="flex size-9 items-center justify-center rounded-xl bg-brand-600 text-white shadow-sm">
            <ShieldCheck className="size-5" />
          </span>
          <span className="min-w-0">
            <span className="block text-sm font-semibold leading-tight text-slate-900">Permission Portal</span>
            <span className="block max-w-[16rem] truncate text-xs leading-tight text-slate-500">{settings.collegeName}</span>
          </span>
        </Link>
      </header>
      <main className="flex flex-1 items-center justify-center px-4 py-8">
        <div className="w-full max-w-md">
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-[var(--shadow-pop)] sm:p-8">
            <div className="mb-6">
              <h1 className="text-balance text-xl font-semibold tracking-tight text-slate-900">{title}</h1>
              {subtitle ? <p className="mt-1.5 text-sm leading-relaxed text-slate-500">{subtitle}</p> : null}
            </div>
            {children}
          </div>
          {footer ? <div className="mt-5 text-center text-sm text-slate-500">{footer}</div> : null}
        </div>
      </main>
      <footer className="px-4 py-4 text-center text-[11px] text-slate-400">
        Access is limited to registered students and staff of the college. All actions are logged.
      </footer>
    </div>
  );
}
