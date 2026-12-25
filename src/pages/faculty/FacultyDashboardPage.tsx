import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, CheckCircle2, GraduationCap, Info, Users } from 'lucide-react';
import { toast } from 'sonner';
import { listFacultyVisibility, recordAttendanceOutcome } from '@/lib/api';
import { usePublicSettingsQuery } from '@/hooks/useSettings';
import {
  ALLOWED_ATTENDANCE_OUTCOMES,
  ATTENDANCE_OUTCOME_LABELS,
  ATTENDANCE_TREATMENT_DESCRIPTIONS,
  ATTENDANCE_TREATMENT_LABELS,
} from '@/lib/format';
import type { AttendanceOutcome, AttendanceTreatment, Views } from '@/lib/types';
import { cn, errorMessage, formatDateOnly, formatDateTime, formatDurationHours, formatTime } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Field, Select, Textarea } from '@/components/ui/form';
import { Alert, EmptyState, PageHeader, Skeleton, StatCard, Tabs } from '@/components/ui/misc';
import { AttendanceOutcomeBadge, TreatmentBadge } from '@/components/StatusBadges';

type VisibilityRow = Views<'faculty_permission_visibility'>;

interface SessionGroup {
  sessionId: string;
  sessionDate: string;
  periodNumber: number;
  start: string;
  end: string;
  room: string | null;
  courseCode: string;
  courseTitle: string;
  sectionName: string;
  isSubstitute: boolean;
  rows: VisibilityRow[];
}

function groupBySession(rows: VisibilityRow[]): SessionGroup[] {
  const map = new Map<string, SessionGroup>();
  for (const row of rows) {
    let group = map.get(row.session_id);
    if (!group) {
      group = {
        sessionId: row.session_id,
        sessionDate: row.session_date,
        periodNumber: row.period_number,
        start: row.session_start,
        end: row.session_end,
        room: row.room,
        courseCode: row.course_code,
        courseTitle: row.course_title,
        sectionName: row.section_name,
        isSubstitute: row.is_substitute ?? false,
        rows: [],
      };
      map.set(row.session_id, group);
    }
    group.rows.push(row);
  }
  return [...map.values()].sort((a, b) => new Date(b.start).getTime() - new Date(a.start).getTime());
}

function AttendanceDialog({
  row,
  open,
  onOpenChange,
}: {
  row: VisibilityRow | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const [outcome, setOutcome] = useState<AttendanceOutcome | ''>('');
  const [remarks, setRemarks] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!row) return null;
  const treatment = row.attendance_treatment as AttendanceTreatment;
  const allowed = ALLOWED_ATTENDANCE_OUTCOMES[treatment] ?? [];
  const initialOutcome = (row.attendance_outcome as AttendanceOutcome | null) ?? allowed[0] ?? '';
  const selected = outcome || initialOutcome;

  const submit = async () => {
    setError(null);
    if (!selected) {
      setError('This permission is notify-only, so no attendance outcome can be recorded.');
      return;
    }
    if (selected === 'not_accepted' && remarks.trim().length < 3) {
      setError('Remarks of at least 3 characters are required when recording “Not accepted”.');
      return;
    }
    setSaving(true);
    try {
      await recordAttendanceOutcome({
        requestId: row.permission_request_id,
        sessionId: row.session_id,
        outcome: selected,
        remarks: remarks.trim() || null,
      });
      toast.success('Attendance outcome saved');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['faculty-visibility'] }),
        queryClient.invalidateQueries({ queryKey: ['request', row.permission_request_id] }),
      ]);
      setRemarks('');
      setOutcome('');
      onOpenChange(false);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          setRemarks('');
          setOutcome('');
          setError(null);
        }
        onOpenChange(next);
      }}
    >
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>Record attendance outcome</DialogTitle>
          <DialogDescription>
            {row.student_name} ({row.roll_number ?? '—'}) · {row.course_code} · {row.session_date} Period {row.period_number} ·{' '}
            {row.permission_type_name}
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-4">
          {error ? <Alert tone="error">{error}</Alert> : null}
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs leading-relaxed text-slate-600">
            <p className="flex items-center gap-1.5 font-semibold text-slate-700">
              <Info className="size-3.5" /> {ATTENDANCE_TREATMENT_LABELS[treatment]}
            </p>
            <p className="mt-1">{ATTENDANCE_TREATMENT_DESCRIPTIONS[treatment]}</p>
            <p className="mt-1">
              Approved period: {formatDateTime(row.permission_start)} → {formatDateTime(row.permission_end)} ·{' '}
              {formatDurationHours(
                (new Date(row.permission_end).getTime() - new Date(row.permission_start).getTime()) / 3_600_000,
              )}
            </p>
          </div>

          {allowed.length === 0 ? (
            <Alert tone="info" title="Notify only">
              The college configured this category as notify-only. You are informed that the student has approved permission, but no attendance outcome
              can be recorded for it.
            </Alert>
          ) : (
            <>
              <Field label="Outcome" htmlFor="attendance-outcome" required>
                <Select id="attendance-outcome" value={selected} onChange={(e) => setOutcome(e.target.value as AttendanceOutcome)}>
                  {allowed.map((o) => (
                    <option key={o} value={o}>
                      {ATTENDANCE_OUTCOME_LABELS[o]}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field
                label="Remarks"
                htmlFor="attendance-remarks"
                required={selected === 'not_accepted'}
                hint={selected === 'not_accepted' ? 'Mandatory when the permission is not accepted for this class.' : 'Optional context for the student and audit trail.'}
              >
                <Textarea
                  id="attendance-remarks"
                  rows={3}
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  placeholder={selected === 'not_accepted' ? 'Explain why the permission does not apply to this session…' : 'Optional remarks…'}
                  maxLength={1000}
                />
              </Field>
            </>
          )}
        </DialogBody>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            Close
          </Button>
          {allowed.length > 0 ? (
            <Button onClick={() => void submit()} loading={saving}>
              {!saving ? <CheckCircle2 /> : null} Save outcome
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function FacultyDashboardPage() {
  const settingsQuery = usePublicSettingsQuery();
  const tz = settingsQuery.data?.collegeTimezone ?? 'Asia/Kolkata';
  const [tab, setTab] = useState<'upcoming' | 'past' | 'recorded'>('upcoming');
  const [selected, setSelected] = useState<VisibilityRow | null>(null);

  const { data: rows = [], isLoading, error, dataUpdatedAt } = useQuery({
    queryKey: ['faculty-visibility'],
    queryFn: listFacultyVisibility,
  });

  // Use the query's last fetch timestamp (updated on focus/refetch) instead of reading the clock during render.
  const now = dataUpdatedAt;
  const upcoming = rows.filter((r) => new Date(r.session_end).getTime() >= now);
  const past = rows.filter((r) => new Date(r.session_end).getTime() < now);

  const counts = useMemo(
    () => ({
      upcoming: upcoming.length,
      past: past.length,
      recorded: rows.filter((r) => r.attendance_record_id).length,
      sessions: new Set(rows.map((r) => r.session_id)).size,
    }),
    [rows, upcoming.length, past.length],
  );

  const groups = useMemo(() => {
    const base = tab === 'upcoming' ? upcoming : tab === 'past' ? past : rows.filter((r) => r.attendance_record_id);
    return groupBySession(base);
  }, [tab, upcoming, past, rows]);

  return (
    <div className="space-y-5">
      <PageHeader
        title="My classes & approved permissions"
        description="Privacy-limited view: only approved permissions of students enrolled in classes you teach (or cover as a substitute), overlapping a class session. Reasons, evidence and AI reviews are not shown."
      />

      <Alert tone="info">
        <span className="inline-flex items-start gap-1.5">
          <Info className="mt-0.5 size-4 shrink-0" />
          <span>
            Approval and attendance are separate. Whether you may record On Duty, excused absence or not accepted depends on the category policy. Approval never
            changes attendance automatically.
          </span>
        </span>
      </Alert>

      {error ? <Alert tone="error">{(error as Error).message}</Alert> : null}

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <StatCard label="Upcoming overlaps" value={counts.upcoming} hint="Sessions that have not ended yet" icon={<CalendarDays className="size-4" />} tone="brand" />
        <StatCard label="Past overlaps" value={counts.past} hint="Ended sessions" icon={<CalendarDays className="size-4" />} tone="slate" />
        <StatCard label="Outcomes recorded" value={counts.recorded} hint="Student-session records" icon={<CheckCircle2 className="size-4" />} tone="emerald" />
        <StatCard label="Affected sessions" value={counts.sessions} hint="Distinct class sessions" icon={<Users className="size-4" />} tone="violet" />
      </div>

      <Tabs
        value={tab}
        onChange={(v) => setTab(v as typeof tab)}
        tabs={[
          { value: 'upcoming', label: 'Upcoming sessions', count: upcoming.length },
          { value: 'past', label: 'Past sessions', count: past.length },
          { value: 'recorded', label: 'Outcomes recorded', count: counts.recorded },
        ]}
      />

      {isLoading ? (
        <div className="space-y-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-32 w-full" />
          ))}
        </div>
      ) : groups.length === 0 ? (
        <EmptyState
          icon={<GraduationCap className="size-5" />}
          title={tab === 'recorded' ? 'No attendance outcomes recorded yet' : 'No approved permissions overlap your sessions'}
          description={
            tab === 'recorded'
              ? 'Once you record On Duty or an excused absence for an approved permission, it will appear here.'
              : 'Only approved permissions of enrolled students whose permission period overlaps a scheduled class session appear here. If you expect to see a session, confirm your timetable and enrolment data with the administrator.'
          }
        />
      ) : (
        <div className="space-y-4">
          {groups.map((group) => (
            <Card key={group.sessionId}>
              <CardHeader className="flex-row flex-wrap items-start justify-between gap-2">
                <div>
                  <CardTitle className="flex flex-wrap items-center gap-2">
                    {group.courseCode} — {group.courseTitle}
                    {group.isSubstitute ? <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800">Substitute</span> : null}
                  </CardTitle>
                  <CardDescription>
                    {formatDateOnly(group.sessionDate)} · Period {group.periodNumber} · {formatTime(group.start, tz)}–{formatTime(group.end, tz)}
                    {group.room ? ` · Room ${group.room}` : ''} · Section {group.sectionName}
                  </CardDescription>
                </div>
                <span className="text-xs text-slate-400">{group.rows.length} student{group.rows.length === 1 ? '' : 's'} with approved permission</span>
              </CardHeader>
              <CardContent className="space-y-2">
                {group.rows.map((row) => {
                  const treatment = row.attendance_treatment as AttendanceTreatment;
                  const outcomes = ALLOWED_ATTENDANCE_OUTCOMES[treatment] ?? [];
                  return (
                    <div
                      key={`${row.session_id}-${row.permission_request_id}`}
                      className={cn(
                        'flex flex-col gap-3 rounded-xl border p-3 sm:flex-row sm:items-center sm:justify-between',
                        row.attendance_record_id ? 'border-slate-200 bg-white' : 'border-slate-200 bg-slate-50/50',
                      )}
                    >
                      <div className="min-w-0">
                        <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-slate-900">
                          {row.student_name} <span className="text-xs font-normal text-slate-500">{row.roll_number ?? ''}</span>
                          {row.attendance_record_id ? <AttendanceOutcomeBadge outcome={row.attendance_outcome as AttendanceOutcome | null} /> : null}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-500">
                          {row.permission_type_name} · {formatDateTime(row.permission_start, tz)} → {formatDateTime(row.permission_end, tz)}
                        </p>
                        <div className="mt-1.5 flex flex-wrap items-center gap-2">
                          <TreatmentBadge treatment={treatment} />
                          {row.attendance_remarks ? <span className="text-xs text-slate-500">“{row.attendance_remarks}”</span> : null}
                        </div>
                      </div>
                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        <Button asChild variant="ghost" size="sm">
                          <Link to={`/requests/${row.permission_request_id}`}>Details</Link>
                        </Button>
                        {outcomes.length > 0 ? (
                          <Button
                            size="sm"
                            variant={row.attendance_record_id ? 'outline' : 'default'}
                            onClick={() => setSelected(row)}
                          >
                            {row.attendance_record_id ? 'Update outcome' : 'Record outcome'}
                          </Button>
                        ) : (
                          <Button size="sm" variant="outline" disabled title="Notify-only category — no attendance outcome can be recorded">
                            Notify only
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <AttendanceDialog row={selected} open={Boolean(selected)} onOpenChange={(open) => !open && setSelected(null)} />
    </div>
  );
}
