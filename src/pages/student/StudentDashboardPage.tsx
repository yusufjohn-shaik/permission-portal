import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, CheckCircle2, ClipboardList, FileEdit, FilePlus2, Hourglass, XCircle } from 'lucide-react';
import { listMyRequests } from '@/lib/api';
import { useAuth } from '@/context/auth';
import { usePublicSettings } from '@/hooks/useSettings';
import { formatDateTime, formatDurationHours, formatRelative } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Alert, EmptyState, PageHeader, Skeleton, StatCard } from '@/components/ui/misc';
import { RequestStatusBadge } from '@/components/StatusBadges';

export function StudentDashboardPage() {
  const auth = useAuth();
  const settings = usePublicSettings();
  const tz = settings.collegeTimezone;
  const firstName = auth.context?.profile?.full_name?.split(' ')[0] ?? 'there';

  const { data: requests = [], isLoading, error } = useQuery({
    queryKey: ['requests', 'mine'],
    queryFn: listMyRequests,
  });

  const pending = requests.filter((r) => r.status === 'awaiting_coordinator' || r.status === 'awaiting_dy_hod');
  const approved = requests.filter((r) => r.status === 'approved');
  const drafts = requests.filter((r) => r.status === 'draft');
  const closed = requests.filter((r) => r.status === 'rejected' || r.status === 'withdrawn');
  const recent = requests.slice(0, 5);

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Welcome back, ${firstName}`}
        description="Submit permission requests, track their approval progress and see how approved permissions affect your attendance."
        actions={
          <Button asChild>
            <Link to="/student/requests/new">
              <FilePlus2 /> New request
            </Link>
          </Button>
        }
      />

      {error ? <Alert tone="error">Could not load your requests: {(error as Error).message}</Alert> : null}

      {drafts.length > 0 ? (
        <Alert tone="warning" title={`You have ${drafts.length} unfinished draft${drafts.length === 1 ? '' : 's'}`}>
          Drafts are only visible to you and are not reviewed until you submit them.{' '}
          <Link to="/student/requests" className="font-medium underline">
            Open drafts
          </Link>
        </Alert>
      ) : null}

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <StatCard label="In review" value={pending.length} hint="Awaiting coordinator or Deputy HoD" icon={<Hourglass className="size-4" />} tone="amber" />
        <StatCard label="Approved" value={approved.length} hint="Includes past permissions" icon={<CheckCircle2 className="size-4" />} tone="emerald" />
        <StatCard label="Drafts" value={drafts.length} hint="Not yet submitted" icon={<FileEdit className="size-4" />} tone="slate" />
        <StatCard label="Rejected / withdrawn" value={closed.length} hint="Closed requests" icon={<XCircle className="size-4" />} tone="rose" />
      </div>

      <Card>
        <CardHeader className="flex-row items-center justify-between gap-2">
          <div>
            <CardTitle>Recent requests</CardTitle>
            <CardDescription>Your latest permission requests and where they stand.</CardDescription>
          </div>
          <Button asChild variant="ghost" size="sm">
            <Link to="/student/requests">
              View all <ArrowRight />
            </Link>
          </Button>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="space-y-3">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="h-16 w-full" />
              ))}
            </div>
          ) : recent.length === 0 ? (
            <EmptyState
              icon={<ClipboardList className="size-5" />}
              title="No permission requests yet"
              description="When you need permission for an event, workshop, internship, medical appointment or personal reason, create a request here. You can attach supporting documents and track every approval step."
              action={
                <Button asChild>
                  <Link to="/student/requests/new">
                    <FilePlus2 /> Create your first request
                  </Link>
                </Button>
              }
            />
          ) : (
            <ul className="divide-y divide-slate-100">
              {recent.map((r) => (
                <li key={r.id} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <Link to={`/requests/${r.id}`} className="font-medium text-slate-900 hover:text-brand-700 hover:underline">
                      {r.title || 'Untitled draft'}
                    </Link>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {r.permission_types?.name ?? 'Permission'} · {formatDateTime(r.permission_start, tz)} → {formatDateTime(r.permission_end, tz)} ·{' '}
                      {formatDurationHours(r.requested_duration_hours)}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    <RequestStatusBadge status={r.status} />
                    <span className="hidden text-xs text-slate-400 sm:inline">{formatRelative(r.updated_at)}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>How approvals work</CardTitle>
        </CardHeader>
        <CardContent>
          <ol className="grid gap-3 text-sm text-slate-600 sm:grid-cols-3">
            <li className="rounded-lg border border-slate-100 bg-slate-50/60 p-3">
              <p className="font-medium text-slate-800">1. Coordinator review</p>
              <p className="mt-1 text-xs leading-relaxed">Your department coordinator checks the request and supporting documents.</p>
            </li>
            <li className="rounded-lg border border-slate-100 bg-slate-50/60 p-3">
              <p className="font-medium text-slate-800">2. Deputy HoD review</p>
              <p className="mt-1 text-xs leading-relaxed">Longer requests (over the category threshold) are escalated to the Deputy HoD for a second decision.</p>
            </li>
            <li className="rounded-lg border border-slate-100 bg-slate-50/60 p-3">
              <p className="font-medium text-slate-800">3. Decision & attendance</p>
              <p className="mt-1 text-xs leading-relaxed">
                Approved requests inform your faculty. Whether OD or excused absence can be recorded depends on the category
                policy — approval never changes attendance automatically.
              </p>
            </li>
          </ol>
        </CardContent>
      </Card>
    </div>
  );
}
