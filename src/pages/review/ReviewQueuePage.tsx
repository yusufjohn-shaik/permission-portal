import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, ClipboardCheck, Clock, Search } from 'lucide-react';
import { listReviewQueue, type RequestListRow } from '@/lib/api';
import { useAuth } from '@/context/auth';
import { usePublicSettingsQuery } from '@/hooks/useSettings';
import { formatDateTime, formatDurationHours, formatRelative } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/form';
import { Alert, EmptyState, PageHeader, Skeleton, StatCard, TBody, TD, TH, THead, TR, Table, Tabs } from '@/components/ui/misc';
import { RequestStatusBadge } from '@/components/StatusBadges';

type Tab = 'all' | 'awaiting_coordinator' | 'awaiting_dy_hod';

export function ReviewQueuePage() {
  const auth = useAuth();
  const settingsQuery = usePublicSettingsQuery();
  const tz = settingsQuery.data?.collegeTimezone ?? 'Asia/Kolkata';
  const [tab, setTab] = useState<Tab>('all');
  const [search, setSearch] = useState('');

  const queueQuery = useQuery({ queryKey: ['review-queue'], queryFn: listReviewQueue });

  const isCoordinator = auth.hasRole('coordinator');
  const isDyHod = auth.hasRole('dy_hod');
  const isAdmin = auth.hasRole('super_admin');

  // RLS already limits rows to what this user may view; this narrows the queue
  // to stages where this user can actually record a decision.
  const actionable = useMemo(() => {
    const all = queueQuery.data ?? [];
    if (isAdmin) return all;
    return all.filter((r) => {
      if (r.status === 'awaiting_coordinator') {
        if (!isCoordinator) return false;
        return (auth.context?.roles ?? []).some(
          (role) => role.role === 'coordinator' && (!role.permission_type_id || role.permission_type_id === r.permission_type_id),
        );
      }
      if (r.status === 'awaiting_dy_hod') return isDyHod;
      return false;
    });
  }, [queueQuery.data, isAdmin, isCoordinator, isDyHod, auth.context?.roles]);

  const counts = useMemo(
    () => ({
      all: actionable.length,
      awaiting_coordinator: actionable.filter((r) => r.status === 'awaiting_coordinator').length,
      awaiting_dy_hod: actionable.filter((r) => r.status === 'awaiting_dy_hod').length,
    }),
    [actionable],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return actionable.filter((r: RequestListRow) => {
      if (tab !== 'all' && r.status !== tab) return false;
      if (q) {
        const hay = `${r.title} ${r.student?.full_name ?? ''} ${r.student?.roll_number ?? ''} ${r.permission_types?.name ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [actionable, tab, search]);

  const oldest = filtered.length > 0 ? filtered[0] : null;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Review queue"
        description="Requests waiting for your decision, oldest first. Open a request to read the reason, inspect the supporting documents and record your decision."
      />

      {queueQuery.error ? <Alert tone="error">{(queueQuery.error as Error).message}</Alert> : null}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-4">
        <StatCard label="Waiting for you" value={counts.all} hint="Across all stages you can decide" icon={<ClipboardCheck className="size-4" />} tone="amber" />
        <StatCard label="Coordinator stage" value={counts.awaiting_coordinator} hint="First-level review" icon={<Clock className="size-4" />} tone="brand" />
        <StatCard label="Deputy HoD stage" value={counts.awaiting_dy_hod} hint="Escalated long requests" icon={<CheckCircle2 className="size-4" />} tone="violet" />
      </div>

      {!isAdmin && !isCoordinator && !isDyHod ? (
        <Alert tone="warning">You do not hold a reviewer role, so there are no requests for you to decide.</Alert>
      ) : null}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Tabs
          value={tab}
          onChange={(v) => setTab(v as Tab)}
          tabs={[
            { value: 'all', label: 'All', count: counts.all },
            { value: 'awaiting_coordinator', label: 'Coordinator stage', count: counts.awaiting_coordinator },
            { value: 'awaiting_dy_hod', label: 'Deputy HoD stage', count: counts.awaiting_dy_hod },
          ]}
        />
        <div className="relative sm:w-64">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
          <Input placeholder="Search student or title…" value={search} onChange={(e) => setSearch(e.target.value)} className="pl-8" aria-label="Search queue" />
        </div>
      </div>

      {oldest && filtered.length > 0 ? (
        <Alert tone="info" title="Oldest waiting request">
          <Link to={`/requests/${oldest.id}`} className="font-medium underline">
            {oldest.title}
          </Link>{' '}
          by {oldest.student?.full_name ?? 'a student'} — submitted {oldest.submitted_at ? formatRelative(oldest.submitted_at) : 'recently'}.
        </Alert>
      ) : null}

      <Card>
        <CardContent className="p-0">
          {queueQuery.isLoading ? (
            <div className="space-y-3 p-5">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="h-12 w-full" />
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <div className="p-5">
              <EmptyState
                icon={<CheckCircle2 className="size-5" />}
                title="Nothing waiting for you"
                description="When a student submits a request that needs your decision, it will appear here. You can still browse earlier requests under All Requests."
                action={
                  <Button asChild variant="outline">
                    <Link to="/requests">Browse all requests</Link>
                  </Button>
                }
              />
            </div>
          ) : (
            <Table>
              <THead>
                <TR className="hover:bg-transparent">
                  <TH>Student</TH>
                  <TH>Request</TH>
                  <TH>Permission period</TH>
                  <TH>Stage</TH>
                  <TH>Waiting since</TH>
                  <TH className="text-right">Action</TH>
                </TR>
              </THead>
              <TBody>
                {filtered.map((r) => (
                  <TR key={r.id}>
                    <TD>
                      <p className="font-medium text-slate-900">{r.student?.full_name ?? '—'}</p>
                      <p className="text-xs text-slate-500">{r.student?.roll_number ?? ''}</p>
                    </TD>
                    <TD className="max-w-xs">
                      <Link to={`/requests/${r.id}`} className="font-medium text-slate-900 hover:text-brand-700 hover:underline">
                        {r.title}
                      </Link>
                      <p className="text-xs text-slate-500">{r.permission_types?.name ?? 'Permission'}</p>
                    </TD>
                    <TD className="whitespace-nowrap text-xs">
                      {formatDateTime(r.permission_start, tz)}
                      <br />
                      <span className="text-slate-500">to {formatDateTime(r.permission_end, tz)}</span>
                      <br />
                      <span className="text-slate-400">{formatDurationHours(r.requested_duration_hours)}</span>
                    </TD>
                    <TD>
                      <RequestStatusBadge status={r.status} />
                    </TD>
                    <TD className="whitespace-nowrap text-xs text-slate-500">{r.submitted_at ? formatRelative(r.submitted_at) : '—'}</TD>
                    <TD className="text-right">
                      <Button asChild size="sm">
                        <Link to={`/requests/${r.id}`}>Review</Link>
                      </Button>
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
