import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { GraduationCap, Search } from 'lucide-react';
import { listAllAttendanceRecords } from '@/lib/api';
import { ATTENDANCE_OUTCOME_LABELS } from '@/lib/format';
import type { AttendanceOutcome } from '@/lib/types';
import { formatDateOnly, formatDateTime, formatTime } from '@/lib/utils';
import { usePublicSettingsQuery } from '@/hooks/useSettings';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/form';
import { Alert, EmptyState, PageHeader, Skeleton, StatCard, TBody, TD, TH, THead, TR, Table } from '@/components/ui/misc';
import { AttendanceOutcomeBadge } from '@/components/StatusBadges';

export function AdminAttendancePage() {
  const settingsQuery = usePublicSettingsQuery();
  const tz = settingsQuery.data?.collegeTimezone ?? 'Asia/Kolkata';
  const [search, setSearch] = useState('');
  const [outcome, setOutcome] = useState<'all' | AttendanceOutcome>('all');

  const { data: records = [], isLoading, error } = useQuery({
    queryKey: ['admin-attendance'],
    queryFn: listAllAttendanceRecords,
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return records.filter((r) => {
      if (outcome !== 'all' && r.outcome !== outcome) return false;
      if (q) {
        const hay = `${r.student?.full_name ?? ''} ${r.student?.roll_number ?? ''} ${r.request?.title ?? ''} ${r.remarks ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [records, outcome, search]);

  const counts = useMemo(
    () => ({
      od: records.filter((r) => r.outcome === 'od_marked').length,
      excused: records.filter((r) => r.outcome === 'excused_absence').length,
      notAccepted: records.filter((r) => r.outcome === 'not_accepted').length,
    }),
    [records],
  );

  return (
    <div className="space-y-5">
      <PageHeader
        title="Attendance outcomes"
        description="Read-only oversight of outcomes faculty recorded against approved permissions. Approval never records attendance automatically; every outcome here was explicitly entered by a faculty member for a specific class session."
      />

      {error ? <Alert tone="error">{(error as Error).message}</Alert> : null}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatCard label="On Duty marked" value={counts.od} hint="od_marked outcomes" icon={<GraduationCap className="size-4" />} tone="emerald" />
        <StatCard label="Excused absence" value={counts.excused} hint="excused_absence outcomes" tone="brand" />
        <StatCard label="Not accepted" value={counts.notAccepted} hint="Faculty did not accept the permission for that class" tone="rose" />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Recorded outcomes</CardTitle>
          <CardDescription>{filtered.length} shown of {records.length} most recent records.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-col gap-2 sm:flex-row">
            <div className="relative min-w-0 flex-1 sm:max-w-sm">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search student, request, remarks…" className="pl-8" aria-label="Search attendance records" />
            </div>
            <Select value={outcome} onChange={(e) => setOutcome(e.target.value as typeof outcome)} className="sm:w-52" aria-label="Filter by outcome">
              <option value="all">All outcomes</option>
              {(Object.keys(ATTENDANCE_OUTCOME_LABELS) as AttendanceOutcome[]).map((o) => (
                <option key={o} value={o}>
                  {ATTENDANCE_OUTCOME_LABELS[o]}
                </option>
              ))}
            </Select>
          </div>

          {isLoading ? (
            <div className="space-y-3">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="h-12 w-full" />
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <EmptyState
              icon={<GraduationCap className="size-5" />}
              title={records.length === 0 ? 'No attendance outcomes recorded yet' : 'No records match these filters'}
              description={
                records.length === 0
                  ? 'Faculty can record On Duty, excused absence or not accepted only when the category policy snapshot allows it. Notify-only permissions never create records.'
                  : 'Try another outcome or clear the search.'
              }
            />
          ) : (
            <div className="-mx-5 border-t border-slate-100">
              <Table>
                <THead>
                  <TR className="hover:bg-transparent">
                    <TH>Student</TH>
                    <TH>Request</TH>
                    <TH>Class session</TH>
                    <TH>Outcome</TH>
                    <TH>Remarks</TH>
                    <TH>Recorded / updated</TH>
                  </TR>
                </THead>
                <TBody>
                  {filtered.map((r) => (
                    <TR key={r.id}>
                      <TD>
                        <p className="font-medium text-slate-900">{r.student?.full_name ?? '—'}</p>
                        <p className="text-xs text-slate-500">{r.student?.roll_number ?? ''}</p>
                      </TD>
                      <TD className="max-w-[14rem]">
                        <Link to={`/requests/${r.request_id}`} className="text-sm font-medium text-brand-700 hover:underline">
                          {r.request?.title ?? 'View request'}
                        </Link>
                        {r.request ? (
                          <p className="text-xs text-slate-500">
                            {formatDateTime(r.request.permission_start, tz)} → {formatDateTime(r.request.permission_end, tz)}
                          </p>
                        ) : null}
                      </TD>
                      <TD className="whitespace-nowrap text-xs">
                        {r.session ? (
                          <>
                            <p className="font-medium text-slate-800">{formatDateOnly(r.session.session_date)}</p>
                            <p className="text-slate-500">
                              Period {r.session.period_number} · {formatTime(r.session.start_time, tz)}–{formatTime(r.session.end_time, tz)}
                            </p>
                          </>
                        ) : (
                          '—'
                        )}
                      </TD>
                      <TD>
                        <AttendanceOutcomeBadge outcome={r.outcome} />
                      </TD>
                      <TD className="max-w-[16rem] text-xs text-slate-600">{r.remarks ?? <span className="text-slate-300">—</span>}</TD>
                      <TD className="whitespace-nowrap text-xs text-slate-500">
                        {formatDateTime(r.recorded_at, tz)}
                        {r.updated_at !== r.recorded_at ? <span className="block text-slate-400">Updated {formatDateTime(r.updated_at, tz)}</span> : null}
                      </TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      <Alert tone="info">
        To change an outcome, the faculty member who teaches the session updates it from their dashboard (remarks remain mandatory for “Not accepted”). This page is
        for oversight only and cannot edit attendance.
      </Alert>
    </div>
  );
}
