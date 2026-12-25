import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  BookOpen,
  CalendarPlus,
  Clock,
  Plus,
  RefreshCw,
  UserCog,
  UserMinus,
  UserPlus,
  Users,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  generateClassSessions,
  listAcademicYears,
  listCourses,
  listDepartments,
  listOfferings,
  listProfiles,
  listSections,
  reassignOfferingFaculty,
} from '@/lib/api';
import { supabase } from '@/lib/supabase';
import type { Tables } from '@/lib/types';
import { errorMessage, formatDateOnly, formatDateTime, formatTime, titleCase } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox, Field, Input, Select } from '@/components/ui/form';
import { Alert, EmptyState, PageHeader, PageLoader, StatCard, TBody, TD, TH, THead, TR, Table, Tabs } from '@/components/ui/misc';

const DAYS = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export function AdminOfferingDetailPage() {
  const { offeringId } = useParams<{ offeringId: string }>();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<'people' | 'timetable' | 'sessions'>('people');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const offeringQuery = useQuery({ queryKey: ['offerings'], queryFn: listOfferings });
  const courseQuery = useQuery({ queryKey: ['courses'], queryFn: listCourses });
  const deptQuery = useQuery({ queryKey: ['departments'], queryFn: listDepartments });
  const yearQuery = useQuery({ queryKey: ['academic-years'], queryFn: listAcademicYears });
  const sectionQuery = useQuery({ queryKey: ['sections'], queryFn: listSections });
  const profileQuery = useQuery({ queryKey: ['admin-profiles'], queryFn: listProfiles });

  const enrollmentQuery = useQuery({
    queryKey: ['offering-enrollments', offeringId],
    queryFn: async () => {
      const { data, error: err } = await supabase.from('course_enrollments').select('*').eq('offering_id', offeringId!).order('enrolled_at', { ascending: false });
      if (err) throw err;
      return data as Tables<'course_enrollments'>[];
    },
    enabled: Boolean(offeringId),
  });
  const assignmentQuery = useQuery({
    queryKey: ['offering-assignments', offeringId],
    queryFn: async () => {
      const { data, error: err } = await supabase.from('faculty_course_assignments').select('*').eq('offering_id', offeringId!).order('assigned_at');
      if (err) throw err;
      return data as Tables<'faculty_course_assignments'>[];
    },
    enabled: Boolean(offeringId),
  });
  const slotQuery = useQuery({
    queryKey: ['offering-slots', offeringId],
    queryFn: async () => {
      const { data, error: err } = await supabase.from('timetable_slots').select('*').eq('offering_id', offeringId!).order('day_of_week').order('period_number');
      if (err) throw err;
      return data as Tables<'timetable_slots'>[];
    },
    enabled: Boolean(offeringId),
  });
  const sessionQuery = useQuery({
    queryKey: ['offering-sessions', offeringId],
    queryFn: async () => {
      const { data, error: err } = await supabase
        .from('class_sessions')
        .select('*')
        .eq('offering_id', offeringId!)
        .order('session_date', { ascending: false })
        .order('period_number')
        .limit(500);
      if (err) throw err;
      return data as Tables<'class_sessions'>[];
    },
    enabled: Boolean(offeringId),
  });

  const offerings = offeringQuery.data ?? [];
  const offering = offerings.find((o) => o.id === offeringId);
  const course = (courseQuery.data ?? []).find((c) => c.id === offering?.course_id);
  const dept = (deptQuery.data ?? []).find((d) => d.id === offering?.department_id);
  const year = (yearQuery.data ?? []).find((y) => y.id === offering?.academic_year_id);
  const section = (sectionQuery.data ?? []).find((s) => s.id === offering?.section_id);
  const profiles = profileQuery.data ?? [];
  const profileById = useMemo(() => new Map(profiles.map((p) => [p.id, p])), [profiles]);

  const enrollments = enrollmentQuery.data ?? [];
  const assignments = assignmentQuery.data ?? [];
  const slots = slotQuery.data ?? [];
  const sessions = sessionQuery.data ?? [];
  const activeEnrollments = enrollments.filter((e) => e.is_active);
  const activeAssignments = assignments.filter((a) => a.is_active);
  const activeSlots = slots.filter((s) => s.is_active);

  // Enrolment form
  const [studentId, setStudentId] = useState('');
  // Faculty assignment form
  const [facultyId, setFacultyId] = useState('');
  const [facultyPrimary, setFacultyPrimary] = useState(false);
  // Slot form
  const [slotDay, setSlotDay] = useState('1');
  const [slotPeriod, setSlotPeriod] = useState('1');
  const [slotStart, setSlotStart] = useState('09:00');
  const [slotEnd, setSlotEnd] = useState('10:00');
  const [slotRoom, setSlotRoom] = useState('');
  const [slotFaculty, setSlotFaculty] = useState('');
  const [slotFrom, setSlotFrom] = useState('');
  const [slotTo, setSlotTo] = useState('');
  // Generate sessions form
  const [genFrom, setGenFrom] = useState('');
  const [genTo, setGenTo] = useState('');
  // Reassign form
  const [reFrom, setReFrom] = useState('');
  const [reTo, setReTo] = useState('');
  const [reDate, setReDate] = useState('');

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['offering-enrollments', offeringId] }),
      queryClient.invalidateQueries({ queryKey: ['offering-assignments', offeringId] }),
      queryClient.invalidateQueries({ queryKey: ['offering-slots', offeringId] }),
      queryClient.invalidateQueries({ queryKey: ['offering-sessions', offeringId] }),
      queryClient.invalidateQueries({ queryKey: ['faculty-visibility'] }),
    ]);
  };

  const act = async (fn: () => Promise<void>, success: string) => {
    setError(null);
    setBusy(true);
    try {
      await fn();
      toast.success(success);
      await refresh();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (offeringQuery.isLoading || courseQuery.isLoading || profileQuery.isLoading) return <PageLoader label="Loading offering…" />;
  if (!offering) {
    return (
      <div className="space-y-4">
        <Alert tone="error" title="Offering not found">
          This course offering does not exist or has been removed.
        </Alert>
        <Button asChild variant="outline">
          <Link to="/admin/courses">
            <ArrowLeft /> Back to courses
          </Link>
        </Button>
      </div>
    );
  }

  const sectionStudents = profiles.filter((p) => p.account_type === 'student' && p.is_active && p.section_id === offering.section_id);
  const enrolledStudentIds = new Set(activeEnrollments.map((e) => e.student_id));
  const availableStudents = sectionStudents.filter((s) => !enrolledStudentIds.has(s.id));
  const staff = profiles.filter((p) => p.account_type === 'staff' && p.is_active);
  const availableFaculty = staff.filter((s) => !activeAssignments.some((a) => a.faculty_id === s.id));

  const enroll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!studentId) {
      setError('Choose a student to enrol.');
      return;
    }
    await act(async () => {
      const existing = enrollments.find((x) => x.student_id === studentId);
      if (existing) {
        const { error: err } = await supabase
          .from('course_enrollments')
          .update({ is_active: true, unenrolled_at: null, enrolled_at: new Date().toISOString() })
          .eq('id', existing.id);
        if (err) throw err;
      } else {
        const { error: err } = await supabase.from('course_enrollments').insert({ offering_id: offering.id, student_id: studentId });
        if (err) throw err;
      }
    }, 'Student enrolled');
    setStudentId('');
  };

  const unenroll = (enrollmentId: string) =>
    act(async () => {
      const { error: err } = await supabase
        .from('course_enrollments')
        .update({ is_active: false, unenrolled_at: new Date().toISOString() })
        .eq('id', enrollmentId);
      if (err) throw err;
    }, 'Student unenrolled');

  const assignFaculty = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!facultyId) {
      setError('Choose a faculty member to assign.');
      return;
    }
    await act(async () => {
      const existing = assignments.find((a) => a.faculty_id === facultyId);
      if (existing) {
        const { error: err } = await supabase
          .from('faculty_course_assignments')
          .update({ is_active: true, unassigned_at: null, assigned_at: new Date().toISOString(), is_primary: facultyPrimary })
          .eq('id', existing.id);
        if (err) throw err;
      } else {
        const { error: err } = await supabase.from('faculty_course_assignments').insert({ offering_id: offering.id, faculty_id: facultyId, is_primary: facultyPrimary });
        if (err) throw err;
      }
    }, 'Faculty assigned');
    setFacultyId('');
    setFacultyPrimary(false);
  };

  const unassignFaculty = (assignmentId: string) =>
    act(async () => {
      const { error: err } = await supabase
        .from('faculty_course_assignments')
        .update({ is_active: false, unassigned_at: new Date().toISOString() })
        .eq('id', assignmentId);
      if (err) throw err;
    }, 'Faculty unassigned from future scheduling');

  const addSlot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!slotStart || !slotEnd || !slotFaculty) {
      setError('Choose the faculty member and start/end times for this slot.');
      return;
    }
    await act(async () => {
      const { error: err } = await supabase.from('timetable_slots').insert({
        offering_id: offering.id,
        day_of_week: Number(slotDay),
        period_number: Number(slotPeriod),
        start_time: slotStart,
        end_time: slotEnd,
        room: slotRoom.trim() || null,
        faculty_id: slotFaculty,
        valid_from: slotFrom || null,
        valid_to: slotTo || null,
      });
      if (err) throw err;
    }, 'Timetable slot added');
    setSlotRoom('');
  };

  const deactivateSlot = (slotId: string) =>
    act(async () => {
      const { error: err } = await supabase.from('timetable_slots').update({ is_active: false }).eq('id', slotId);
      if (err) throw err;
    }, 'Timetable slot deactivated');

  const runGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!genFrom || !genTo) {
      setError('Choose a date range to generate sessions.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const created = await generateClassSessions(offering.id, genFrom, genTo);
      toast.success(`Generated ${created} class session${created === 1 ? '' : 's'}`);
      await refresh();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const cancelSession = (session: Tables<'class_sessions'>) => {
    const reason = window.prompt('Reason for cancelling this class session:', 'Class cancelled');
    if (reason === null) return;
    if (reason.trim().length < 3) {
      toast.error('Enter a cancellation reason of at least 3 characters.');
      return;
    }
    void act(async () => {
      const { error: err } = await supabase.from('class_sessions').update({ status: 'cancelled', cancellation_reason: reason.trim() }).eq('id', session.id);
      if (err) throw err;
    }, 'Session cancelled');
  };

  const setSubstitute = (sessionId: string, substituteId: string) =>
    act(async () => {
      const { error: err } = await supabase
        .from('class_sessions')
        .update({ substitute_faculty_id: substituteId || null })
        .eq('id', sessionId);
      if (err) throw err;
    }, 'Substitute faculty updated');

  const runReassign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reFrom || !reTo || !reDate) {
      setError('Choose the outgoing and incoming faculty and an effective date.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const res = await reassignOfferingFaculty(offering.id, reFrom, reTo, reDate);
      toast.success(`Reassigned: ${res.slots_updated} slot(s) and ${res.sessions_updated} future session(s) updated`);
      setReFrom('');
      setReTo('');
      await refresh();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <Link to="/admin/courses" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800">
        <ArrowLeft className="size-4" /> Back to courses
      </Link>
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-2">
            <BookOpen className="size-5 text-slate-400" /> {course ? `${course.code} — ${course.title}` : 'Course offering'}
            <Badge tone={offering.is_active ? 'emerald' : 'slate'}>{offering.is_active ? 'Active' : 'Inactive'}</Badge>
          </span>
        }
        description={`${dept?.name ?? 'Department'} · ${section?.name ?? 'Section'} · Year ${offering.year_of_study} · Semester ${offering.semester} · ${year?.name ?? 'Academic year'} · ${titleCase(offering.term)} term${offering.is_elective ? ' · Elective' : ''}`}
        actions={
          <Button variant="outline" onClick={() => void refresh()}>
            <RefreshCw /> Refresh
          </Button>
        }
      />

      {error ? <Alert tone="error">{error}</Alert> : null}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Active enrolment" value={activeEnrollments.length} hint={`${enrollments.length - activeEnrollments.length} unenrolled`} icon={<Users className="size-4" />} tone="brand" />
        <StatCard label="Teaching faculty" value={activeAssignments.length} hint={`${assignments.length - activeAssignments.length} past assignments`} icon={<UserCog className="size-4" />} tone="violet" />
        <StatCard label="Weekly slots" value={activeSlots.length} hint={`${slots.length - activeSlots.length} inactive slots`} icon={<Clock className="size-4" />} tone="amber" />
        <StatCard label="Class sessions" value={sessions.length} hint={`${sessions.filter((s) => s.status === 'scheduled').length} scheduled`} icon={<CalendarPlus className="size-4" />} tone="emerald" />
      </div>

      <Tabs
        value={tab}
        onChange={(v) => setTab(v as typeof tab)}
        tabs={[
          { value: 'people', label: 'Enrolment & faculty', count: activeEnrollments.length + activeAssignments.length },
          { value: 'timetable', label: 'Timetable slots', count: activeSlots.length },
          { value: 'sessions', label: 'Class sessions', count: sessions.length },
        ]}
      />

      {tab === 'people' ? (
        <div className="grid gap-5 xl:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Users className="size-4 text-slate-400" /> Enrolled students
              </CardTitle>
              <CardDescription>Only enrolled students are matched against approved permissions for this offering's sessions.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <form onSubmit={enroll} className="flex flex-col gap-2 sm:flex-row sm:items-end">
                <Field label="Enrol a student" htmlFor="enrol-student" className="flex-1" hint={sectionStudents.length === 0 ? `No active students are placed in section ${section?.name ?? ''}.` : `Students in ${section?.name ?? 'this section'} not yet actively enrolled.`}>
                  <Select id="enrol-student" value={studentId} onChange={(e) => setStudentId(e.target.value)}>
                    <option value="">Select student…</option>
                    {availableStudents.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.full_name} ({s.roll_number})
                      </option>
                    ))}
                  </Select>
                </Field>
                <Button type="submit" loading={busy} disabled={availableStudents.length === 0}>
                  {!busy ? <UserPlus /> : null} Enrol
                </Button>
              </form>
              {activeEnrollments.length === 0 ? (
                <EmptyState className="py-8" icon={<Users className="size-5" />} title="No students enrolled" description="Enrol students so approved permissions can overlap this offering's sessions." />
              ) : (
                <ul className="max-h-96 space-y-2 overflow-y-auto pr-1">
                  {activeEnrollments.map((e) => {
                    const p = profileById.get(e.student_id);
                    return (
                      <li key={e.id} className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 p-2.5">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-slate-800">{p?.full_name ?? 'Unknown student'}</p>
                          <p className="text-xs text-slate-500">
                            {p?.roll_number ?? '—'} · {p?.email ?? ''}
                          </p>
                        </div>
                        <Button size="sm" variant="ghost" className="shrink-0 text-rose-600 hover:bg-rose-50" onClick={() => void unenroll(e.id)} disabled={busy}>
                          <UserMinus /> Unenrol
                        </Button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </CardContent>
          </Card>

          <div className="space-y-5">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <UserCog className="size-4 text-slate-400" /> Teaching faculty
                </CardTitle>
                <CardDescription>A faculty member must be actively assigned before they can own a timetable slot.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <form onSubmit={assignFaculty} className="space-y-2">
                  <Field label="Assign faculty" htmlFor="assign-faculty">
                    <Select id="assign-faculty" value={facultyId} onChange={(e) => setFacultyId(e.target.value)}>
                      <option value="">Select staff member…</option>
                      {availableFaculty.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.full_name} ({s.staff_id ?? s.email})
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="flex items-center gap-2 text-sm text-slate-700">
                      <Checkbox checked={facultyPrimary} onChange={(e) => setFacultyPrimary(e.target.checked)} /> Primary instructor
                    </label>
                    <Button type="submit" size="sm" loading={busy} disabled={availableFaculty.length === 0}>
                      {!busy ? <UserPlus /> : null} Assign
                    </Button>
                  </div>
                </form>
                {activeAssignments.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-3 text-xs text-slate-500">No faculty assigned yet.</p>
                ) : (
                  <ul className="space-y-2">
                    {activeAssignments.map((a) => {
                      const p = profileById.get(a.faculty_id);
                      const hasSlots = activeSlots.some((s) => s.faculty_id === a.faculty_id);
                      return (
                        <li key={a.id} className="flex flex-col gap-2 rounded-lg border border-slate-200 p-3 sm:flex-row sm:items-center sm:justify-between">
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-slate-800">
                              {p?.full_name ?? 'Staff'}{' '}
                              {a.is_primary ? <Badge tone="emerald">Primary</Badge> : null}
                            </p>
                            <p className="text-xs text-slate-500">
                              {p?.staff_id ?? p?.email ?? ''} · assigned {formatDateOnly(a.assigned_at.slice(0, 10))}
                              {hasSlots ? ' · owns active timetable slots' : ''}
                            </p>
                          </div>
                          <Button size="sm" variant="ghost" className="shrink-0 text-rose-600 hover:bg-rose-50" onClick={() => void unassignFaculty(a.id)} disabled={busy}>
                            Unassign
                          </Button>
                        </li>
                      );
                    })}
                  </ul>
                )}
                <p className="text-xs leading-relaxed text-slate-400">
                  Unassigning stops future assignment but does not remove their active timetable slots. To hand a class to another teacher cleanly, use{' '}
                  <strong>Reassign future sessions</strong> below.
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <RefreshCw className="size-4 text-slate-400" /> Reassign future sessions
                </CardTitle>
                <CardDescription>
                  Moves active timetable slots to the incoming faculty and transfers scheduled sessions dated on or after the effective date. Earlier sessions stay
                  with the outgoing teacher for accurate history.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={runReassign} className="space-y-3">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Outgoing faculty" htmlFor="re-from" required>
                      <Select id="re-from" value={reFrom} onChange={(e) => setReFrom(e.target.value)}>
                        <option value="">Select…</option>
                        {activeAssignments.map((a) => (
                          <option key={a.id} value={a.faculty_id}>
                            {profileById.get(a.faculty_id)?.full_name ?? 'Staff'}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="Incoming faculty" htmlFor="re-to" required>
                      <Select id="re-to" value={reTo} onChange={(e) => setReTo(e.target.value)}>
                        <option value="">Select…</option>
                        {staff.filter((s) => s.id !== reFrom).map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.full_name} ({s.staff_id ?? s.email})
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="Effective from" htmlFor="re-date" required className="sm:col-span-2">
                      <Input id="re-date" type="date" value={reDate} onChange={(e) => setReDate(e.target.value)} />
                    </Field>
                  </div>
                  <Button type="submit" variant="outline" loading={busy} disabled={activeAssignments.length === 0}>
                    <RefreshCw /> Reassign offering faculty
                  </Button>
                </form>
              </CardContent>
            </Card>
          </div>
        </div>
      ) : null}

      {tab === 'timetable' ? (
        <div className="grid gap-5 xl:grid-cols-[24rem_minmax(0,1fr)]">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Clock className="size-4 text-slate-400" /> Add weekly slot
              </CardTitle>
              <CardDescription>Times are local to the college timezone. The database rejects section and faculty clashes.</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={addSlot} className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Day" htmlFor="slot-day" required>
                    <Select id="slot-day" value={slotDay} onChange={(e) => setSlotDay(e.target.value)}>
                      {DAYS.slice(1).map((d, i) => (
                        <option key={d} value={String(i + 1)}>
                          {d}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Period" htmlFor="slot-period" required>
                    <Select id="slot-period" value={slotPeriod} onChange={(e) => setSlotPeriod(e.target.value)}>
                      {Array.from({ length: 15 }, (_, i) => i + 1).map((n) => (
                        <option key={n} value={String(n)}>
                          Period {n}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Start time" htmlFor="slot-start" required>
                    <Input id="slot-start" type="time" value={slotStart} onChange={(e) => setSlotStart(e.target.value)} />
                  </Field>
                  <Field label="End time" htmlFor="slot-end" required>
                    <Input id="slot-end" type="time" value={slotEnd} onChange={(e) => setSlotEnd(e.target.value)} />
                  </Field>
                </div>
                <Field label="Faculty" htmlFor="slot-faculty" required hint={activeAssignments.length === 0 ? 'Assign faculty on the previous tab first.' : undefined}>
                  <Select id="slot-faculty" value={slotFaculty} onChange={(e) => setSlotFaculty(e.target.value)}>
                    <option value="">Select assigned faculty…</option>
                    {activeAssignments.map((a) => (
                      <option key={a.id} value={a.faculty_id}>
                        {profileById.get(a.faculty_id)?.full_name ?? 'Staff'}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Room / venue" htmlFor="slot-room">
                  <Input id="slot-room" value={slotRoom} onChange={(e) => setSlotRoom(e.target.value)} placeholder="e.g. LH-204" maxLength={80} />
                </Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Valid from" htmlFor="slot-from" hint="Optional.">
                    <Input id="slot-from" type="date" value={slotFrom} onChange={(e) => setSlotFrom(e.target.value)} />
                  </Field>
                  <Field label="Valid to" htmlFor="slot-to" hint="Optional.">
                    <Input id="slot-to" type="date" value={slotTo} onChange={(e) => setSlotTo(e.target.value)} />
                  </Field>
                </div>
                <Button type="submit" loading={busy} disabled={activeAssignments.length === 0} className="w-full">
                  {!busy ? <Plus /> : null} Add slot
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Timetable slots</CardTitle>
              <CardDescription>Sessions are generated from active slots for the chosen date range, skipping holidays and existing sessions.</CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              {slots.length === 0 ? (
                <div className="p-5">
                  <EmptyState icon={<Clock className="size-5" />} title="No timetable slots" description="Add at least one weekly slot to generate class sessions." />
                </div>
              ) : (
                <Table>
                  <THead>
                    <TR className="hover:bg-transparent">
                      <TH>Day & period</TH>
                      <TH>Time</TH>
                      <TH>Faculty</TH>
                      <TH>Room</TH>
                      <TH>Validity</TH>
                      <TH>Status</TH>
                      <TH className="text-right">Action</TH>
                    </TR>
                  </THead>
                  <TBody>
                    {slots.map((s) => (
                      <TR key={s.id} className={!s.is_active ? 'opacity-55' : undefined}>
                        <TD className="text-xs font-medium text-slate-800">
                          {DAYS[s.day_of_week]} · Period {s.period_number}
                        </TD>
                        <TD className="whitespace-nowrap font-mono text-xs">
                          {String(s.start_time).slice(0, 5)}–{String(s.end_time).slice(0, 5)}
                        </TD>
                        <TD className="text-xs">{profileById.get(s.faculty_id)?.full_name ?? '—'}</TD>
                        <TD className="text-xs">{s.room ?? '—'}</TD>
                        <TD className="text-xs text-slate-500">
                          {s.valid_from ? formatDateOnly(s.valid_from) : 'Any'} → {s.valid_to ? formatDateOnly(s.valid_to) : 'Any'}
                        </TD>
                        <TD>
                          <Badge tone={s.is_active ? 'emerald' : 'slate'}>{s.is_active ? 'Active' : 'Inactive'}</Badge>
                        </TD>
                        <TD className="text-right">
                          {s.is_active ? (
                            <Button size="sm" variant="ghost" className="text-rose-600 hover:bg-rose-50" onClick={() => void deactivateSlot(s.id)} disabled={busy}>
                              Deactivate
                            </Button>
                          ) : null}
                        </TD>
                      </TR>
                    ))}
                  </TBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </div>
      ) : null}

      {tab === 'sessions' ? (
        <div className="space-y-5">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <CalendarPlus className="size-4 text-slate-400" /> Generate class sessions
              </CardTitle>
              <CardDescription>
                Creates dated sessions from the active weekly timetable between the two dates (maximum 366 days). Holidays and existing sessions are skipped. Uses
                the college timezone; slots need at least one active timetable entry.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={runGenerate} className="flex flex-col gap-3 sm:flex-row sm:items-end">
                <Field label="From date" htmlFor="gen-from" required className="sm:w-52">
                  <Input id="gen-from" type="date" value={genFrom} onChange={(e) => setGenFrom(e.target.value)} />
                </Field>
                <Field label="To date" htmlFor="gen-to" required className="sm:w-52">
                  <Input id="gen-to" type="date" value={genTo} onChange={(e) => setGenTo(e.target.value)} />
                </Field>
                <Button type="submit" loading={busy} disabled={activeSlots.length === 0}>
                  {!busy ? <CalendarPlus /> : null} Generate sessions
                </Button>
                {activeSlots.length === 0 ? <p className="pb-2 text-xs text-amber-700">Add an active timetable slot first.</p> : null}
              </form>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    const start = new Date();
                    const end = new Date();
                    end.setDate(end.getDate() + 30);
                    setGenFrom(start.toISOString().slice(0, 10));
                    setGenTo(end.toISOString().slice(0, 10));
                  }}
                >
                  Fill next 30 days
                </Button>
                {year ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      const startDate = new Date(`${year.start_date}T00:00:00Z`);
                      const maxEnd = new Date(startDate);
                      maxEnd.setUTCDate(maxEnd.getUTCDate() + 365);
                      const yearEnd = new Date(`${year.end_date}T00:00:00Z`);
                      setGenFrom(year.start_date);
                      setGenTo((yearEnd < maxEnd ? yearEnd : maxEnd).toISOString().slice(0, 10));
                    }}
                  >
                    Fill {year.name} (capped at 366 days)
                  </Button>
                ) : null}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Class sessions</CardTitle>
              <CardDescription>
                {sessions.length} session{sessions.length === 1 ? '' : 's'} (latest first). Substitute faculty can be set per session; effective teacher is substitute
                if present, otherwise the assigned faculty.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              {sessionQuery.isLoading ? (
                <PageLoader label="Loading sessions…" />
              ) : sessions.length === 0 ? (
                <div className="p-5">
                  <EmptyState icon={<CalendarPlus className="size-5" />} title="No class sessions yet" description="Generate sessions from the active timetable for a date range such as the current term." />
                </div>
              ) : (
                <Table>
                  <THead>
                    <TR className="hover:bg-transparent">
                      <TH>Date & period</TH>
                      <TH>Time</TH>
                      <TH>Teacher</TH>
                      <TH>Substitute</TH>
                      <TH>Room</TH>
                      <TH>Status</TH>
                      <TH className="text-right">Action</TH>
                    </TR>
                  </THead>
                  <TBody>
                    {sessions.map((s) => (
                      <TR key={s.id} className={s.status !== 'scheduled' ? 'opacity-60' : undefined}>
                        <TD className="whitespace-nowrap text-xs">
                          <p className="font-medium text-slate-800">{formatDateOnly(s.session_date)}</p>
                          <p className="text-slate-500">Period {s.period_number}</p>
                        </TD>
                        <TD className="whitespace-nowrap text-xs">{formatTime(s.start_time)}–{formatTime(s.end_time)}</TD>
                        <TD className="text-xs">{profileById.get(s.faculty_id)?.full_name ?? '—'}</TD>
                        <TD className="min-w-40">
                          {s.status === 'scheduled' ? (
                            <Select
                              value={s.substitute_faculty_id ?? ''}
                              onChange={(e) => void setSubstitute(s.id, e.target.value)}
                              disabled={busy}
                              aria-label="Substitute faculty"
                              className="h-8 text-xs"
                            >
                              <option value="">None — assigned teacher</option>
                              {staff.filter((x) => x.id !== s.faculty_id).map((x) => (
                                <option key={x.id} value={x.id}>
                                  {x.full_name}
                                </option>
                              ))}
                            </Select>
                          ) : (
                            <span className="text-xs text-slate-500">{s.substitute_faculty_id ? profileById.get(s.substitute_faculty_id)?.full_name ?? 'Set' : '—'}</span>
                          )}
                        </TD>
                        <TD className="text-xs">{s.room ?? '—'}</TD>
                        <TD>
                          <Badge tone={s.status === 'scheduled' ? 'emerald' : s.status === 'cancelled' ? 'rose' : 'slate'}>{titleCase(s.status)}</Badge>
                          {s.cancellation_reason ? <p className="mt-0.5 text-[11px] text-slate-500">{s.cancellation_reason}</p> : null}
                        </TD>
                        <TD className="text-right">
                          {s.status === 'scheduled' ? (
                            <Button size="sm" variant="ghost" className="text-rose-600 hover:bg-rose-50" onClick={() => cancelSession(s)} disabled={busy}>
                              <XCircle /> Cancel
                            </Button>
                          ) : (
                            <span className="whitespace-nowrap text-[11px] text-slate-400">{formatDateTime(s.updated_at)}</span>
                          )}
                        </TD>
                      </TR>
                    ))}
                  </TBody>
                </Table>
              )}
            </CardContent>
          </Card>

          <Alert tone="info" title="How sessions drive permission visibility">
            When a student's approved permission overlaps a scheduled session here ({'{permission_start < session_end and permission_end > session_start}'}), the
            effective teacher sees the student's name, roll number, category and period — never the reason or evidence. Attendance outcomes can be recorded only
            if the category policy allows it at the time of submission.
          </Alert>
        </div>
      ) : null}
    </div>
  );
}
