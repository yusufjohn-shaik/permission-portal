import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  Bell,
  BookOpen,
  ClipboardCheck,
  CheckCircle2,
  Database,
  FileText,
  FolderLock,
  GraduationCap,
  Layers,
  ShieldCheck,
  UserCog,
  Users,
  XCircle,
} from 'lucide-react';
import { adminDashboardStats } from '@/lib/api';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Alert, PageHeader, Skeleton, StatCard } from '@/components/ui/misc';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface Stats {
  requests: {
    total: number;
    drafts: number;
    awaiting_coordinator: number;
    awaiting_dy_hod: number;
    approved: number;
    rejected: number;
    withdrawn: number;
  };
  users: { total: number; active: number; students: number; staff: number; unclaimed_roster_entries: number };
  directory: { departments: number; permission_types: number; active_offerings: number };
  evidence: { stored: number; pending_deletion: number; failed_deletion: number };
  notifications: { pending: number; failed: number };
}

const SHORTCUTS = [
  { to: '/admin/categories', label: 'Permission categories', description: 'Types, custom fields, thresholds and attendance treatment', icon: Layers },
  { to: '/admin/users', label: 'Users & roles', description: 'Assign coordinators, faculty, Deputy HoDs and admins', icon: UserCog },
  { to: '/admin/roster', label: 'Roster', description: 'Pre-authorise students and staff to register', icon: Users },
  { to: '/admin/courses', label: 'Courses & timetable', description: 'Offerings, slots, enrolments and class sessions', icon: BookOpen },
  { to: '/admin/evidence', label: 'Evidence deletion', description: 'Storage cleanup jobs, failures and retries', icon: FolderLock },
  { to: '/admin/notifications', label: 'Notification outbox', description: 'Email delivery status, retries and failures', icon: Bell },
];

export function AdminOverviewPage() {
  const { data: stats, isLoading, error } = useQuery({
    queryKey: ['admin-stats'],
    queryFn: adminDashboardStats as () => Promise<Stats>,
    refetchInterval: 60_000,
  });

  const pipeline = stats
    ? [
        { label: 'In review', value: stats.requests.awaiting_coordinator + stats.requests.awaiting_dy_hod, tone: 'amber' as const, icon: ClipboardCheck },
        { label: 'Approved', value: stats.requests.approved, tone: 'emerald' as const, icon: CheckCircle2 },
        { label: 'Rejected', value: stats.requests.rejected, tone: 'rose' as const, icon: XCircle },
        { label: 'Withdrawn', value: stats.requests.withdrawn, tone: 'slate' as const, icon: FileText },
      ]
    : [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Administration overview"
        description="College-wide view of permission requests, users, evidence handling and background delivery queues."
        actions={
          <>
            <Button asChild variant="outline">
              <Link to="/admin/requests">All requests</Link>
            </Button>
            <Button asChild>
              <Link to="/admin/categories">
                <Layers /> Categories
              </Link>
            </Button>
          </>
        }
      />

      {error ? <Alert tone="error">Could not load statistics: {(error as Error).message}</Alert> : null}

      {isLoading || !stats ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
            <Skeleton key={i} className="h-28 w-full" />
          ))}
        </div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Requests (all time)" value={stats.requests.total} hint={`${stats.requests.drafts} draft${stats.requests.drafts === 1 ? '' : 's'} not yet submitted`} icon={<FileText className="size-4" />} tone="brand" />
            <StatCard
              label="Awaiting decisions"
              value={stats.requests.awaiting_coordinator + stats.requests.awaiting_dy_hod}
              hint={`${stats.requests.awaiting_coordinator} coordinator · ${stats.requests.awaiting_dy_hod} Deputy HoD`}
              icon={<ClipboardCheck className="size-4" />}
              tone="amber"
            />
            <StatCard label="Approved" value={stats.requests.approved} hint="Attendance remains a separate faculty step" icon={<CheckCircle2 className="size-4" />} tone="emerald" />
            <StatCard label="Active users" value={stats.users.active} hint={`${stats.users.total} total profiles · ${stats.users.students} students · ${stats.users.staff} staff`} icon={<Users className="size-4" />} tone="violet" />
          </div>

          <div className="grid gap-5 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <CardHeader>
                <CardTitle>Request pipeline</CardTitle>
                <CardDescription>Current counts by workflow status across the whole college.</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {pipeline.map((item) => {
                    const Icon = item.icon;
                    return (
                      <div key={item.label} className="rounded-xl border border-slate-200 bg-slate-50/50 p-3">
                        <Icon className="size-4 text-slate-400" />
                        <p className="mt-2 text-2xl font-semibold tabular-nums text-slate-900">{item.value}</p>
                        <p className="text-xs text-slate-500">{item.label}</p>
                      </div>
                    );
                  })}
                </div>
                <div className="mt-4 space-y-2">
                  <div className="flex h-2.5 overflow-hidden rounded-full bg-slate-100">
                    {stats.requests.total > 0 ? (
                      <>
                        <span className="bg-amber-400" style={{ width: `${((stats.requests.awaiting_coordinator + stats.requests.awaiting_dy_hod) / stats.requests.total) * 100}%` }} />
                        <span className="bg-emerald-500" style={{ width: `${(stats.requests.approved / stats.requests.total) * 100}%` }} />
                        <span className="bg-rose-500" style={{ width: `${(stats.requests.rejected / stats.requests.total) * 100}%` }} />
                        <span className="bg-slate-300" style={{ width: `${((stats.requests.withdrawn + stats.requests.drafts) / stats.requests.total) * 100}%` }} />
                      </>
                    ) : null}
                  </div>
                  <p className="text-xs text-slate-400">
                    Drafts are excluded from reviewer queues and from evidence access for coordinators and Deputy HoDs.
                  </p>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>System health</CardTitle>
                <CardDescription>Background workers and setup completeness.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <HealthRow
                  icon={<FolderLock className={cn('size-4')} />}
                  label="Evidence stored privately"
                  value={stats.evidence.stored}
                  hint={
                    stats.evidence.failed_deletion > 0
                      ? `${stats.evidence.failed_deletion} deletion job(s) failed`
                      : `${stats.evidence.pending_deletion} deletion job(s) queued`
                  }
                  tone={stats.evidence.failed_deletion > 0 ? 'rose' : 'slate'}
                />
                <HealthRow
                  icon={<Bell className="size-4" />}
                  label="Email outbox"
                  value={stats.notifications.pending + stats.notifications.failed}
                  hint={
                    stats.notifications.failed > 0
                      ? `${stats.notifications.failed} failed delivery(ies) need attention`
                      : stats.notifications.pending > 0
                        ? `${stats.notifications.pending} queued for delivery`
                        : 'No pending or failed emails'
                  }
                  tone={stats.notifications.failed > 0 ? 'rose' : 'slate'}
                />
                <HealthRow
                  icon={<Database className="size-4" />}
                  label="Directory"
                  value={stats.directory.permission_types}
                  hint={`${stats.directory.departments} departments · ${stats.directory.active_offerings} active course offerings`}
                  tone="slate"
                />
                <HealthRow
                  icon={<GraduationCap className="size-4" />}
                  label="Unclaimed roster entries"
                  value={stats.users.unclaimed_roster_entries}
                  hint="Eligible people who have not registered yet"
                  tone="slate"
                />
              </CardContent>
            </Card>
          </div>
        </>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {SHORTCUTS.map((s) => {
          const Icon = s.icon;
          return (
            <Link
              key={s.to}
              to={s.to}
              className="group flex items-start gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-[var(--shadow-card)] transition-colors hover:border-brand-300 hover:bg-brand-50/30"
            >
              <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-700">
                <Icon className="size-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center justify-between gap-2 text-sm font-medium text-slate-900">
                  {s.label} <ArrowRight className="size-3.5 text-slate-300 transition-transform group-hover:translate-x-0.5 group-hover:text-brand-600" />
                </span>
                <span className="mt-0.5 block text-xs leading-relaxed text-slate-500">{s.description}</span>
              </span>
            </Link>
          );
        })}
      </div>

      <Alert tone="info" title="Separation of duties">
        <span className="inline-flex items-start gap-1.5">
          <ShieldCheck className="mt-0.5 size-4 shrink-0" />
          Approval, attendance treatment and evidence deletion are independent steps. Nothing here marks attendance automatically, and the AI pre-check
          never approves or rejects a request.
        </span>
      </Alert>
    </div>
  );
}

function HealthRow({ icon, label, value, hint, tone }: { icon: React.ReactNode; label: string; value: number; hint: string; tone: 'rose' | 'slate' }) {
  return (
    <div className={cn('flex items-start gap-3 rounded-lg border p-3', tone === 'rose' ? 'border-rose-200 bg-rose-50/50' : 'border-slate-200')}>
      <span className="mt-0.5 text-slate-400">{icon}</span>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <p className="text-xs font-medium text-slate-600">{label}</p>
          <p className="text-base font-semibold tabular-nums text-slate-900">{value}</p>
        </div>
        <p className={cn('mt-0.5 text-[11px]', tone === 'rose' ? 'text-rose-700' : 'text-slate-400')}>{hint}</p>
      </div>
    </div>
  );
}
