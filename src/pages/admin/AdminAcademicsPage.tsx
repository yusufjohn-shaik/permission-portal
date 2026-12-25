import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, CalendarDays, CalendarOff, GraduationCap, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { listAcademicYears, listDepartments, listHolidays, listSections } from '@/lib/api';
import { supabase } from '@/lib/supabase';
import { errorMessage, formatDateOnly } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox, Field, Input, Select } from '@/components/ui/form';
import { Alert, EmptyState, PageHeader, PageLoader, TBody, TD, TH, THead, TR, Table, Tabs } from '@/components/ui/misc';

type Tab = 'departments' | 'years' | 'sections' | 'holidays';

export function AdminAcademicsPage() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<Tab>('departments');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const deptQuery = useQuery({ queryKey: ['departments'], queryFn: listDepartments });
  const yearQuery = useQuery({ queryKey: ['academic-years'], queryFn: listAcademicYears });
  const sectionQuery = useQuery({ queryKey: ['sections'], queryFn: listSections });
  const holidayQuery = useQuery({ queryKey: ['holidays'], queryFn: listHolidays });

  const departments = deptQuery.data ?? [];
  const years = yearQuery.data ?? [];
  const sections = sectionQuery.data ?? [];
  const holidays = holidayQuery.data ?? [];

  const deptById = useMemo(() => new Map(departments.map((d) => [d.id, d])), [departments]);
  const yearById = useMemo(() => new Map(years.map((y) => [y.id, y])), [years]);

  // Department form
  const [deptName, setDeptName] = useState('');
  const [deptCode, setDeptCode] = useState('');
  const [hodName, setHodName] = useState('');
  // Year form
  const [yearName, setYearName] = useState('');
  const [yearStart, setYearStart] = useState('');
  const [yearEnd, setYearEnd] = useState('');
  const [yearCurrent, setYearCurrent] = useState(false);
  // Section form
  const [secDept, setSecDept] = useState('');
  const [secYear, setSecYear] = useState('');
  const [secStudyYear, setSecStudyYear] = useState('1');
  const [secName, setSecName] = useState('');
  // Holiday form
  const [holidayDate, setHolidayDate] = useState('');
  const [holidayName, setHolidayName] = useState('');
  const [holidayDept, setHolidayDept] = useState('');

  const refreshAll = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['departments'] }),
      queryClient.invalidateQueries({ queryKey: ['academic-years'] }),
      queryClient.invalidateQueries({ queryKey: ['sections'] }),
      queryClient.invalidateQueries({ queryKey: ['holidays'] }),
      queryClient.invalidateQueries({ queryKey: ['public-settings'] }),
    ]);
  };

  const run = async (fn: () => Promise<void>, success: string, clear?: () => void) => {
    setError(null);
    setBusy(true);
    try {
      await fn();
      toast.success(success);
      clear?.();
      await refreshAll();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const addDepartment = (e: React.FormEvent) => {
    e.preventDefault();
    void run(
      async () => {
        const { error: insertError } = await supabase.from('departments').insert({
          name: deptName.trim(),
          code: deptCode.trim().toUpperCase(),
          hod_name: hodName.trim() || null,
        });
        if (insertError) throw insertError;
      },
      'Department added',
      () => {
        setDeptName('');
        setDeptCode('');
        setHodName('');
      },
    );
  };

  const addYear = (e: React.FormEvent) => {
    e.preventDefault();
    void run(
      async () => {
        if (yearCurrent) {
          const { error: resetError } = await supabase.from('academic_years').update({ is_current: false }).eq('is_current', true);
          if (resetError) throw resetError;
        }
        const { error: insertError } = await supabase.from('academic_years').insert({
          name: yearName.trim(),
          start_date: yearStart,
          end_date: yearEnd,
          is_current: yearCurrent,
        });
        if (insertError) throw insertError;
      },
      'Academic year added',
      () => {
        setYearName('');
        setYearStart('');
        setYearEnd('');
        setYearCurrent(false);
      },
    );
  };

  const makeCurrent = (id: string) =>
    run(
      async () => {
        const { error: resetError } = await supabase.from('academic_years').update({ is_current: false }).eq('is_current', true);
        if (resetError) throw resetError;
        const { error: setError } = await supabase.from('academic_years').update({ is_current: true }).eq('id', id);
        if (setError) throw setError;
      },
      'Current academic year updated',
    );

  const addSection = (e: React.FormEvent) => {
    e.preventDefault();
    void run(
      async () => {
        const { error: insertError } = await supabase.from('sections').insert({
          department_id: secDept,
          academic_year_id: secYear,
          year_of_study: Number(secStudyYear),
          name: secName.trim(),
        });
        if (insertError) throw insertError;
      },
      'Section added',
      () => setSecName(''),
    );
  };

  const addHoliday = (e: React.FormEvent) => {
    e.preventDefault();
    void run(
      async () => {
        const { error: insertError } = await supabase.from('holidays').insert({
          holiday_date: holidayDate,
          name: holidayName.trim(),
          department_id: holidayDept || null,
        });
        if (insertError) throw insertError;
      },
      'Holiday added',
      () => {
        setHolidayDate('');
        setHolidayName('');
        setHolidayDept('');
      },
    );
  };

  const toggleDept = (id: string, active: boolean) =>
    run(async () => {
      const { error: updateError } = await supabase.from('departments').update({ is_active: !active }).eq('id', id);
      if (updateError) throw updateError;
    }, active ? 'Department deactivated' : 'Department activated');

  const toggleSection = (id: string, active: boolean) =>
    run(async () => {
      const { error: updateError } = await supabase.from('sections').update({ is_active: !active }).eq('id', id);
      if (updateError) throw updateError;
    }, active ? 'Section deactivated' : 'Section activated');

  const deleteHoliday = (id: string) =>
    run(async () => {
      const { error: deleteError } = await supabase.from('holidays').delete().eq('id', id);
      if (deleteError) throw deleteError;
    }, 'Holiday removed');

  const loading = deptQuery.isLoading || yearQuery.isLoading || sectionQuery.isLoading || holidayQuery.isLoading;
  if (loading) return <PageLoader label="Loading academic setup…" />;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Departments & calendar"
        description="Set up the organisational structure used everywhere: departments scope staff and coordinators, sections place students, academic years organise offerings and holidays suppress session generation."
      />

      {error ? <Alert tone="error">{error}</Alert> : null}

      <Tabs
        value={tab}
        onChange={(v) => setTab(v as Tab)}
        tabs={[
          { value: 'departments', label: 'Departments', count: departments.length },
          { value: 'years', label: 'Academic years', count: years.length },
          { value: 'sections', label: 'Sections', count: sections.length },
          { value: 'holidays', label: 'Holidays', count: holidays.length },
        ]}
      />

      {tab === 'departments' ? (
        <div className="grid gap-5 lg:grid-cols-[22rem_minmax(0,1fr)]">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Building2 className="size-4 text-slate-400" /> Add department
              </CardTitle>
              <CardDescription>Codes are short uppercase identifiers used in CSV imports.</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={addDepartment} className="space-y-3">
                <Field label="Name" htmlFor="dept-name" required>
                  <Input id="dept-name" value={deptName} onChange={(e) => setDeptName(e.target.value)} placeholder="e.g. Computer Science and Engineering" maxLength={120} />
                </Field>
                <Field label="Code" htmlFor="dept-code" required hint="1–16 uppercase letters, digits, underscore or hyphen.">
                  <Input id="dept-code" value={deptCode} onChange={(e) => setDeptCode(e.target.value.toUpperCase())} placeholder="CSE" maxLength={16} />
                </Field>
                <Field label="Head of Department" htmlFor="dept-hod">
                  <Input id="dept-hod" value={hodName} onChange={(e) => setHodName(e.target.value)} placeholder="Optional" maxLength={120} />
                </Field>
                <Button type="submit" loading={busy} className="w-full">
                  {!busy ? <Plus /> : null} Add department
                </Button>
              </form>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Departments</CardTitle>
              <CardDescription>Deactivated departments are hidden from new roster entries and offerings; historic data stays intact.</CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              {departments.length === 0 ? (
                <div className="p-5">
                  <EmptyState icon={<Building2 className="size-5" />} title="No departments yet" description="Add your first department to get started." />
                </div>
              ) : (
                <Table>
                  <THead>
                    <TR className="hover:bg-transparent">
                      <TH>Code</TH>
                      <TH>Name</TH>
                      <TH>HoD</TH>
                      <TH>Status</TH>
                      <TH className="text-right">Action</TH>
                    </TR>
                  </THead>
                  <TBody>
                    {departments.map((d) => (
                      <TR key={d.id} className={!d.is_active ? 'opacity-60' : undefined}>
                        <TD className="font-mono text-xs font-semibold">{d.code}</TD>
                        <TD>{d.name}</TD>
                        <TD className="text-xs text-slate-500">{d.hod_name ?? '—'}</TD>
                        <TD>
                          <Badge tone={d.is_active ? 'emerald' : 'slate'}>{d.is_active ? 'Active' : 'Inactive'}</Badge>
                        </TD>
                        <TD className="text-right">
                          <Button size="sm" variant="ghost" onClick={() => void toggleDept(d.id, d.is_active)} disabled={busy}>
                            {d.is_active ? 'Deactivate' : 'Activate'}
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
      ) : null}

      {tab === 'years' ? (
        <div className="grid gap-5 lg:grid-cols-[22rem_minmax(0,1fr)]">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <CalendarDays className="size-4 text-slate-400" /> Add academic year
              </CardTitle>
              <CardDescription>Offerings belong to an academic year; session generation only runs for active offerings in their year.</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={addYear} className="space-y-3">
                <Field label="Name" htmlFor="year-name" required hint="e.g. 2026-2027">
                  <Input id="year-name" value={yearName} onChange={(e) => setYearName(e.target.value)} placeholder="2026-2027" maxLength={40} />
                </Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Start date" htmlFor="year-start" required>
                    <Input id="year-start" type="date" value={yearStart} onChange={(e) => setYearStart(e.target.value)} />
                  </Field>
                  <Field label="End date" htmlFor="year-end" required>
                    <Input id="year-end" type="date" value={yearEnd} onChange={(e) => setYearEnd(e.target.value)} />
                  </Field>
                </div>
                <label className="flex items-center gap-2 text-sm text-slate-700">
                  <Checkbox checked={yearCurrent} onChange={(e) => setYearCurrent(e.target.checked)} /> Mark as current academic year
                </label>
                <Button type="submit" loading={busy} className="w-full">
                  {!busy ? <Plus /> : null} Add academic year
                </Button>
              </form>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Academic years</CardTitle>
              <CardDescription>Exactly one year should be marked current; new sections and offerings default to it.</CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              {years.length === 0 ? (
                <div className="p-5">
                  <EmptyState icon={<CalendarDays className="size-5" />} title="No academic years yet" description="Add the current academic year (for example 2026-2027)." />
                </div>
              ) : (
                <Table>
                  <THead>
                    <TR className="hover:bg-transparent">
                      <TH>Year</TH>
                      <TH>Period</TH>
                      <TH>Current</TH>
                      <TH className="text-right">Action</TH>
                    </TR>
                  </THead>
                  <TBody>
                    {years.map((y) => (
                      <TR key={y.id}>
                        <TD className="font-medium text-slate-900">{y.name}</TD>
                        <TD className="text-xs text-slate-500">
                          {formatDateOnly(y.start_date)} → {formatDateOnly(y.end_date)}
                        </TD>
                        <TD>{y.is_current ? <Badge tone="emerald">Current</Badge> : <Badge tone="slate">Not current</Badge>}</TD>
                        <TD className="text-right">
                          {!y.is_current ? (
                            <Button size="sm" variant="outline" onClick={() => void makeCurrent(y.id)} disabled={busy}>
                              Make current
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

      {tab === 'sections' ? (
        <div className="grid gap-5 lg:grid-cols-[22rem_minmax(0,1fr)]">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <GraduationCap className="size-4 text-slate-400" /> Add section
              </CardTitle>
              <CardDescription>Students are placed in a section for roster eligibility and course enrolment.</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={addSection} className="space-y-3">
                <Field label="Department" htmlFor="sec-dept" required>
                  <Select id="sec-dept" value={secDept} onChange={(e) => setSecDept(e.target.value)}>
                    <option value="">Select department…</option>
                    {departments.filter((d) => d.is_active).map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.code} — {d.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Academic year" htmlFor="sec-year" required>
                  <Select id="sec-year" value={secYear} onChange={(e) => setSecYear(e.target.value)}>
                    <option value="">Select academic year…</option>
                    {years.map((y) => (
                      <option key={y.id} value={y.id}>
                        {y.name}{y.is_current ? ' (current)' : ''}
                      </option>
                    ))}
                  </Select>
                </Field>
                <div className="grid grid-cols-[7rem_1fr] gap-3">
                  <Field label="Study year" htmlFor="sec-study" required>
                    <Select id="sec-study" value={secStudyYear} onChange={(e) => setSecStudyYear(e.target.value)}>
                      {[1, 2, 3, 4, 5, 6].map((n) => (
                        <option key={n} value={String(n)}>
                          Year {n}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Section name" htmlFor="sec-name" required hint="e.g. CSE-2A">
                    <Input id="sec-name" value={secName} onChange={(e) => setSecName(e.target.value)} maxLength={40} />
                  </Field>
                </div>
                <Button type="submit" loading={busy} disabled={departments.length === 0 || years.length === 0} className="w-full">
                  {!busy ? <Plus /> : null} Add section
                </Button>
              </form>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Sections</CardTitle>
              <CardDescription>Deactivated sections remain linked to historic profiles and offerings.</CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              {sections.length === 0 ? (
                <div className="p-5">
                  <EmptyState icon={<GraduationCap className="size-5" />} title="No sections yet" description="Add a department and academic year, then create sections such as CSE-2A." />
                </div>
              ) : (
                <Table>
                  <THead>
                    <TR className="hover:bg-transparent">
                      <TH>Section</TH>
                      <TH>Department</TH>
                      <TH>Year</TH>
                      <TH>Academic year</TH>
                      <TH>Status</TH>
                      <TH className="text-right">Action</TH>
                    </TR>
                  </THead>
                  <TBody>
                    {sections.map((s) => (
                      <TR key={s.id} className={!s.is_active ? 'opacity-60' : undefined}>
                        <TD className="font-medium text-slate-900">{s.name}</TD>
                        <TD className="text-xs">{deptById.get(s.department_id)?.code ?? '—'}</TD>
                        <TD className="text-xs">Year {s.year_of_study}</TD>
                        <TD className="text-xs">{yearById.get(s.academic_year_id)?.name ?? '—'}</TD>
                        <TD>
                          <Badge tone={s.is_active ? 'emerald' : 'slate'}>{s.is_active ? 'Active' : 'Inactive'}</Badge>
                        </TD>
                        <TD className="text-right">
                          <Button size="sm" variant="ghost" onClick={() => void toggleSection(s.id, s.is_active)} disabled={busy}>
                            {s.is_active ? 'Deactivate' : 'Activate'}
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
      ) : null}

      {tab === 'holidays' ? (
        <div className="grid gap-5 lg:grid-cols-[22rem_minmax(0,1fr)]">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <CalendarOff className="size-4 text-slate-400" /> Add holiday
              </CardTitle>
              <CardDescription>Holidays prevent class sessions from being generated and cancels existing sessions on that date when added or changed.</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={addHoliday} className="space-y-3">
                <Field label="Date" htmlFor="holiday-date" required>
                  <Input id="holiday-date" type="date" value={holidayDate} onChange={(e) => setHolidayDate(e.target.value)} />
                </Field>
                <Field label="Name" htmlFor="holiday-name" required>
                  <Input id="holiday-name" value={holidayName} onChange={(e) => setHolidayName(e.target.value)} placeholder="e.g. Independence Day" maxLength={120} />
                </Field>
                <Field label="Applies to" htmlFor="holiday-dept" hint="Leave as college-wide unless only one department closes.">
                  <Select id="holiday-dept" value={holidayDept} onChange={(e) => setHolidayDept(e.target.value)}>
                    <option value="">College-wide</option>
                    {departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.code} — {d.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Button type="submit" loading={busy} className="w-full">
                  {!busy ? <Plus /> : null} Add holiday
                </Button>
              </form>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Holidays</CardTitle>
              <CardDescription>College-wide holidays apply to every department.</CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              {holidays.length === 0 ? (
                <div className="p-5">
                  <EmptyState icon={<CalendarOff className="size-5" />} title="No holidays configured" description="Add closed days so class sessions are not scheduled on them." />
                </div>
              ) : (
                <Table>
                  <THead>
                    <TR className="hover:bg-transparent">
                      <TH>Date</TH>
                      <TH>Name</TH>
                      <TH>Applies to</TH>
                      <TH className="text-right">Action</TH>
                    </TR>
                  </THead>
                  <TBody>
                    {holidays.map((h) => (
                      <TR key={h.id}>
                        <TD className="whitespace-nowrap text-xs font-medium text-slate-900">{formatDateOnly(h.holiday_date)}</TD>
                        <TD>{h.name}</TD>
                        <TD className="text-xs text-slate-500">{h.department_id ? deptById.get(h.department_id)?.name ?? 'Department' : 'College-wide'}</TD>
                        <TD className="text-right">
                          <Button size="sm" variant="ghost" className="text-rose-600 hover:bg-rose-50" onClick={() => void deleteHoliday(h.id)} disabled={busy}>
                            <Trash2 /> Remove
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
      ) : null}
    </div>
  );
}
