import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { FilePlus2, FileText, Pencil, Search } from 'lucide-react';
import { listMyRequests } from '@/lib/api';
import { REQUEST_STATUS_LABELS } from '@/lib/format';
import { formatDateTime, formatDurationHours, formatRelative } from '@/lib/utils';
import { usePublicSettings } from '@/hooks/useSettings';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/form';
import { Alert, EmptyState, PageHeader, Skeleton, TBody, TD, TH, THead, TR, Table, Tabs } from '@/components/ui/misc';
import { RequestStatusBadge } from '@/components/StatusBadges';

type Filter = 'all' | 'pending' | 'approved' | 'drafts' | 'closed';

export function MyRequestsPage() {
  const settings = usePublicSettings();
  const tz = settings.collegeTimezone;
  const [tab, setTab] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<'newest' | 'oldest' | 'start'>('newest');

  const { data: requests = [], isLoading, error } = useQuery({ queryKey: ['requests', 'mine'], queryFn: listMyRequests });

  const counts = useMemo(
    () => ({
      all: requests.length,
      pending: requests.filter((r) => r.status === 'awaiting_coordinator' || r.status === 'awaiting_dy_hod').length,
      approved: requests.filter((r) => r.status === 'approved').length,
      drafts: requests.filter((r) => r.status === 'draft').length,
      closed: requests.filter((r) => r.status === 'rejected' || r.status === 'withdrawn').length,
    }),
    [requests],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    let rows = requests.filter((r) => {
      if (tab === 'pending' && !(r.status === 'awaiting_coordinator' || r.status === 'awaiting_dy_hod')) return false;
      if (tab === 'approved' && r.status !== 'approved') return false;
      if (tab === 'drafts' && r.status !== 'draft') return false;
      if (tab === 'closed' && !(r.status === 'rejected' || r.status === 'withdrawn')) return false;
      if (q) {
        const hay = `${r.title} ${r.permission_types?.name ?? ''} ${r.status}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    rows = [...rows].sort((a, b) => {
      if (sort === 'start') return new Date(a.permission_start).getTime() - new Date(b.permission_start).getTime();
      const diff = new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime();
      return sort === 'oldest' ? -diff : diff;
    });
    return rows;
  }, [requests, tab, search, sort]);

  return (
    <div className="space-y-5">
      <PageHeader
        title="My requests"
        description="Every permission request you have created, including drafts that have not been submitted."
        actions={
          <Button asChild>
            <Link to="/student/requests/new">
              <FilePlus2 /> New request
            </Link>
          </Button>
        }
      />

      {error ? <Alert tone="error">{(error as Error).message}</Alert> : null}

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <Tabs
          value={tab}
          onChange={(v) => setTab(v as Filter)}
          tabs={[
            { value: 'all', label: 'All', count: counts.all },
            { value: 'pending', label: 'In review', count: counts.pending },
            { value: 'approved', label: 'Approved', count: counts.approved },
            { value: 'drafts', label: 'Drafts', count: counts.drafts },
            { value: 'closed', label: 'Rejected / withdrawn', count: counts.closed },
          ]}
        />
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <Input
              placeholder="Search title or category"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-8 sm:w-60"
              aria-label="Search requests"
            />
          </div>
          <Select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} aria-label="Sort requests" className="sm:w-44">
            <option value="newest">Recently updated</option>
            <option value="oldest">Oldest update first</option>
            <option value="start">Permission start date</option>
          </Select>
        </div>
      </div>

      <Card>
        <CardContent className="p-0">
          {isLoading ? (
            <div className="space-y-3 p-5">
              {[0, 1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-12 w-full" />
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <div className="p-5">
              <EmptyState
                icon={<FileText className="size-5" />}
                title={requests.length === 0 ? 'No requests yet' : 'No requests match this view'}
                description={
                  requests.length === 0
                    ? 'Create a permission request and attach the required supporting documents.'
                    : 'Try a different tab or clear the search filter.'
                }
                action={
                  requests.length === 0 ? (
                    <Button asChild>
                      <Link to="/student/requests/new">New request</Link>
                    </Button>
                  ) : undefined
                }
              />
            </div>
          ) : (
            <>
              {/* Desktop table */}
              <div className="hidden md:block">
                <Table>
                  <THead>
                    <TR className="hover:bg-transparent">
                      <TH>Request</TH>
                      <TH>Permission period</TH>
                      <TH>Duration</TH>
                      <TH>Status</TH>
                      <TH>Updated</TH>
                      <TH className="text-right">Actions</TH>
                    </TR>
                  </THead>
                  <TBody>
                    {filtered.map((r) => (
                      <TR key={r.id}>
                        <TD>
                          <Link to={`/requests/${r.id}`} className="font-medium text-slate-900 hover:text-brand-700 hover:underline">
                            {r.title || 'Untitled draft'}
                          </Link>
                          <p className="text-xs text-slate-500">{r.permission_types?.name ?? 'Permission'}</p>
                        </TD>
                        <TD className="whitespace-nowrap text-xs">
                          {formatDateTime(r.permission_start, tz)}
                          <br />
                          <span className="text-slate-500">to {formatDateTime(r.permission_end, tz)}</span>
                        </TD>
                        <TD className="whitespace-nowrap text-xs">{formatDurationHours(r.requested_duration_hours)}</TD>
                        <TD>
                          <RequestStatusBadge status={r.status} />
                        </TD>
                        <TD className="whitespace-nowrap text-xs text-slate-500">{formatRelative(r.updated_at)}</TD>
                        <TD className="text-right">
                          {r.status === 'draft' ? (
                            <Button asChild variant="outline" size="sm">
                              <Link to={`/student/requests/${r.id}/edit`}>
                                <Pencil /> Edit
                              </Link>
                            </Button>
                          ) : (
                            <Button asChild variant="ghost" size="sm">
                              <Link to={`/requests/${r.id}`}>View</Link>
                            </Button>
                          )}
                        </TD>
                      </TR>
                    ))}
                  </TBody>
                </Table>
              </div>
              {/* Mobile cards */}
              <ul className="divide-y divide-slate-100 md:hidden">
                {filtered.map((r) => (
                  <li key={r.id} className="space-y-2 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <Link to={`/requests/${r.id}`} className="font-medium text-slate-900 hover:underline">
                        {r.title || 'Untitled draft'}
                      </Link>
                      <RequestStatusBadge status={r.status} />
                    </div>
                    <p className="text-xs text-slate-500">
                      {r.permission_types?.name ?? 'Permission'} · {formatDurationHours(r.requested_duration_hours)}
                    </p>
                    <p className="text-xs text-slate-500">
                      {formatDateTime(r.permission_start, tz)} → {formatDateTime(r.permission_end, tz)}
                    </p>
                    <div className="flex items-center gap-2 pt-1">
                      {r.status === 'draft' ? (
                        <Button asChild size="sm" variant="outline">
                          <Link to={`/student/requests/${r.id}/edit`}>Edit draft</Link>
                        </Button>
                      ) : null}
                      <Button asChild size="sm" variant="ghost">
                        <Link to={`/requests/${r.id}`}>View details</Link>
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </CardContent>
      </Card>
      <p className="text-xs text-slate-400">
        Showing {filtered.length} of {requests.length} requests. Statuses: {Object.values(REQUEST_STATUS_LABELS).join(', ')}.
      </p>
    </div>
  );
}
