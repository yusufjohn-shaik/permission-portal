import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { FileText, Search } from 'lucide-react';
import { fetchCategories, listRequests } from '@/lib/api';
import { REQUEST_STATUS_LABELS } from '@/lib/format';
import { formatDateTime, formatDurationHours, formatRelative } from '@/lib/utils';
import { usePublicSettingsQuery } from '@/hooks/useSettings';
import { Card, CardContent } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/form';
import { Alert, EmptyState, PageHeader, Skeleton, TBody, TD, TH, THead, TR, Table, Tabs } from '@/components/ui/misc';
import { RequestStatusBadge } from '@/components/StatusBadges';
import { Button } from '@/components/ui/button';

type Tab = 'all' | 'awaiting_coordinator' | 'awaiting_dy_hod' | 'approved' | 'rejected' | 'withdrawn';

export function AllRequestsPage({ adminMode = false }: { adminMode?: boolean }) {
  const settingsQuery = usePublicSettingsQuery();
  const tz = settingsQuery.data?.collegeTimezone ?? 'Asia/Kolkata';
  const [tab, setTab] = useState<Tab>('all');
  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [sort, setSort] = useState<'newest' | 'oldest'>('newest');

  const requestsQuery = useQuery({ queryKey: ['requests', 'all'], queryFn: () => listRequests({ limit: 300 }) });
  const categoriesQuery = useQuery({ queryKey: ['categories', 'all'], queryFn: () => fetchCategories(false), staleTime: 5 * 60_000 });
  const requests = useMemo(() => requestsQuery.data ?? [], [requestsQuery.data]);

  const counts = useMemo(() => {
    const base: Record<string, number> = { all: requests.length };
    for (const r of requests) base[r.status] = (base[r.status] ?? 0) + 1;
    return base;
  }, [requests]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const rows = requests.filter((r) => {
      if (tab !== 'all' && r.status !== tab) return false;
      if (categoryId && r.permission_type_id !== categoryId) return false;
      if (q) {
        const hay = `${r.title} ${r.student?.full_name ?? ''} ${r.student?.roll_number ?? ''} ${r.permission_types?.name ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    return [...rows].sort((a, b) => {
      const diff = new Date(b.submitted_at ?? b.created_at).getTime() - new Date(a.submitted_at ?? a.created_at).getTime();
      return sort === 'oldest' ? -diff : diff;
    });
  }, [requests, tab, categoryId, search, sort]);

  return (
    <div className="space-y-5">
      <PageHeader
        title={adminMode ? 'All requests' : 'Requests'}
        description={
          adminMode
            ? 'Every submitted request across the college. Drafts remain private to students and are not shown here.'
            : 'Submitted requests you are authorised to view: your department (or all departments for Deputy HoDs and Super Admins).'
        }
      />

      {requestsQuery.error ? <Alert tone="error">{(requestsQuery.error as Error).message}</Alert> : null}

      <div className="flex flex-col gap-3">
        <Tabs
          value={tab}
          onChange={(v) => setTab(v as Tab)}
          tabs={[
            { value: 'all', label: 'All', count: counts.all },
            { value: 'awaiting_coordinator', label: 'Awaiting Coordinator', count: counts.awaiting_coordinator ?? 0 },
            { value: 'awaiting_dy_hod', label: 'Awaiting Deputy HoD', count: counts.awaiting_dy_hod ?? 0 },
            { value: 'approved', label: 'Approved', count: counts.approved ?? 0 },
            { value: 'rejected', label: 'Rejected', count: counts.rejected ?? 0 },
            { value: 'withdrawn', label: 'Withdrawn', count: counts.withdrawn ?? 0 },
          ]}
        />
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          <div className="relative min-w-0 flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <Input
              placeholder="Search student, roll number, title…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-8"
              aria-label="Search requests"
            />
          </div>
          <Select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} className="sm:w-52" aria-label="Filter by category">
            <option value="">All categories</option>
            {(categoriesQuery.data ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
          <Select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} className="sm:w-44" aria-label="Sort requests">
            <option value="newest">Newest submission first</option>
            <option value="oldest">Oldest submission first</option>
          </Select>
        </div>
      </div>

      <Card>
        <CardContent className="p-0">
          {requestsQuery.isLoading ? (
            <div className="space-y-3 p-5">
              {[0, 1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-12 w-full" />
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <div className="p-5">
              <EmptyState
                icon={<FileText className="size-5" />}
                title="No requests match this view"
                description={requests.length === 0 ? 'No requests have been submitted yet.' : 'Try another status tab or clear the filters.'}
              />
            </div>
          ) : (
            <Table>
              <THead>
                <TR className="hover:bg-transparent">
                  <TH>Student</TH>
                  <TH>Request</TH>
                  <TH>Permission period</TH>
                  <TH>Status</TH>
                  <TH>Submitted</TH>
                  <TH className="text-right">Action</TH>
                </TR>
              </THead>
              <TBody>
                {filtered.map((r) => (
                  <TR key={r.id}>
                    <TD>
                      <p className="font-medium text-slate-900">{r.student?.full_name ?? '—'}</p>
                      <p className="text-xs text-slate-500">{r.student?.roll_number ?? r.student?.email ?? ''}</p>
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
                      <Button asChild variant="ghost" size="sm">
                        <Link to={`/requests/${r.id}`}>Open</Link>
                      </Button>
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </CardContent>
      </Card>
      <p className="text-xs text-slate-400">
        Showing {filtered.length} of {requests.length} submitted requests. {Object.values(REQUEST_STATUS_LABELS).length} workflow statuses are defined; drafts are
        deliberately excluded from this list.
      </p>
    </div>
  );
}
