import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BookOpen, CalendarClock, Plus, Users } from 'lucide-react';
import { toast } from 'sonner';
import {
  listAcademicYears,
  listCourses,
  listDepartments,
  listOfferings,
  listSections,
} from '@/lib/api';
import { supabase } from '@/lib/supabase';
import { errorMessage } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox, Field, Input, Select } from '@/components/ui/form';
import { Alert, EmptyState, PageHeader, PageLoader, TBody, TD, TH, THead, TR, Table, Tabs } from '@/components/ui/misc';

export function AdminCoursesPage() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<'offerings' | 'courses'>('offerings');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const deptQuery = useQuery({ queryKey: ['departments'], queryFn: listDepartments });
  const yearQuery = useQuery({ queryKey: ['academic-years'], queryFn: listAcademicYears });
  const sectionQuery = useQuery({ queryKey: ['sections'], queryFn: listSections });
  const courseQuery = useQuery({ queryKey: ['courses'], queryFn: listCourses });
  const offeringQuery = useQuery({ queryKey: ['offerings'], queryFn: listOfferings });

  const departments = deptQuery.data ?? [];
  const years = yearQuery.data ?? [];
  const sections = sectionQuery.data ?? [];
  const courses = courseQuery.data ?? [];
  const offerings = offeringQuery.data ?? [];

  const deptById = useMemo(() => new Map(departments.map((d) => [d.id, d])), [departments]);
  const yearById = useMemo(() => new Map(years.map((y) => [y.id, y])), [years]);
  const sectionById = useMemo(() => new Map(sections.map((s) => [s.id, s])), [sections]);
  const courseById = useMemo(() => new Map(courses.map((c) => [c.id, c])), [courses]);

  // Course form
  const [courseDept, setCourseDept] = useState('');
  const [courseCode, setCourseCode] = useState('');
  const [courseTitle, setCourseTitle] = useState('');
  const [courseCredits, setCourseCredits] = useState('');
  // Offering form
  const [offCourse, setOffCourse] = useState('');
  const [offYear, setOffYear] = useState('');
  const [offSection, setOffSection] = useState('');
  const [offSemester, setOffSemester] = useState('1');
  const [offTerm, setOffTerm] = useState<'odd' | 'even' | 'full' | 'summer' | 'winter'>('full');
  const [offElective, setOffElective] = useState(false);
  const [offGroup, setOffGroup] = useState('');

  const currentYear = years.find((y) => y.is_current);
  const selectedCourse = courseById.get(offCourse);
  const matchingSections = sections.filter(
    (s) => s.is_active && (!offYear || s.academic_year_id === offYear) && (!selectedCourse || s.department_id === selectedCourse.department_id),
  );

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['courses'] }),
      queryClient.invalidateQueries({ queryKey: ['offerings'] }),
      queryClient.invalidateQueries({ queryKey: ['admin-stats'] }),
    ]);
  };

  const addCourse = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!courseDept || courseCode.trim().length < 2 || courseTitle.trim().length < 2) {
      setError('Department, course code and title are required.');
      return;
    }
    setBusy(true);
    try {
      const { error: insertError } = await supabase.from('courses').insert({
        department_id: courseDept,
        code: courseCode.trim().toUpperCase(),
        title: courseTitle.trim(),
        credits: courseCredits.trim() === '' ? null : Number(courseCredits),
      });
      if (insertError) throw insertError;
      toast.success('Course added');
      setCourseCode('');
      setCourseTitle('');
      setCourseCredits('');
      await refresh();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const addOffering = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!offCourse || !offYear || !offSection) {
      setError('Choose a course, academic year and section.');
      return;
    }
    setBusy(true);
    try {
      const { error: insertError } = await supabase.from('course_offerings').insert({
        course_id: offCourse,
        academic_year_id: offYear,
        section_id: offSection,
        department_id: sections.find((s) => s.id === offSection)?.department_id ?? '',
        year_of_study: sections.find((s) => s.id === offSection)?.year_of_study ?? 1,
        semester: Number(offSemester),
        term: offTerm,
        is_elective: offElective,
        elective_group: offElective ? offGroup.trim() || null : null,
      });
      if (insertError) throw insertError;
      toast.success('Course offering created');
      setOffElective(false);
      setOffGroup('');
      await refresh();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const toggleCourse = async (id: string, active: boolean) => {
    const { error: updateError } = await supabase.from('courses').update({ is_active: !active }).eq('id', id);
    if (updateError) toast.error(errorMessage(updateError));
    else {
      toast.success(active ? 'Course deactivated' : 'Course activated');
      void refresh();
    }
  };

  const toggleOffering = async (id: string, active: boolean) => {
    const { error: updateError } = await supabase.from('course_offerings').update({ is_active: !active }).eq('id', id);
    if (updateError) toast.error(errorMessage(updateError));
    else {
      toast.success(active ? 'Offering deactivated' : 'Offering activated');
      void refresh();
    }
  };

  const loading = deptQuery.isLoading || yearQuery.isLoading || sectionQuery.isLoading || courseQuery.isLoading || offeringQuery.isLoading;
  if (loading) return <PageLoader label="Loading courses…" />;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Courses & timetable"
        description="Create courses and offerings, enrol students, assign teaching faculty, define weekly timetable slots and generate dated class sessions used for permission overlap and attendance coordination."
      />

      {error ? <Alert tone="error">{error}</Alert> : null}
      {departments.length === 0 || years.length === 0 || sections.length === 0 ? (
        <Alert tone="warning" title="Academic setup incomplete">
          Add departments, an academic year and sections under <strong>Departments & Calendar</strong> before creating courses and offerings.
        </Alert>
      ) : null}

      <Tabs
        value={tab}
        onChange={(v) => setTab(v as 'offerings' | 'courses')}
        tabs={[
          { value: 'offerings', label: 'Course offerings', count: offerings.length },
          { value: 'courses', label: 'Courses', count: courses.length },
        ]}
      />

      {tab === 'courses' ? (
        <div className="grid gap-5 lg:grid-cols-[22rem_minmax(0,1fr)]">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <BookOpen className="size-4 text-slate-400" /> Add course
              </CardTitle>
              <CardDescription>Course codes are unique within a department.</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={addCourse} className="space-y-3">
                <Field label="Department" htmlFor="course-dept" required>
                  <Select id="course-dept" value={courseDept} onChange={(e) => setCourseDept(e.target.value)}>
                    <option value="">Select department…</option>
                    {departments.filter((d) => d.is_active).map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.code} — {d.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <div className="grid grid-cols-[1fr_7rem] gap-3">
                  <Field label="Course code" htmlFor="course-code" required hint="2–24 characters.">
                    <Input id="course-code" value={courseCode} onChange={(e) => setCourseCode(e.target.value.toUpperCase())} placeholder="CS301" maxLength={24} />
                  </Field>
                  <Field label="Credits" htmlFor="course-credits">
                    <Input id="course-credits" type="number" step="0.5" min={0} max={30} value={courseCredits} onChange={(e) => setCourseCredits(e.target.value)} placeholder="4" />
                  </Field>
                </div>
                <Field label="Course title" htmlFor="course-title" required>
                  <Input id="course-title" value={courseTitle} onChange={(e) => setCourseTitle(e.target.value)} placeholder="e.g. Database Systems" maxLength={160} />
                </Field>
                <Button type="submit" loading={busy} disabled={departments.length === 0} className="w-full">
                  {!busy ? <Plus /> : null} Add course
                </Button>
              </form>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Courses</CardTitle>
              <CardDescription>{courses.length} course{courses.length === 1 ? '' : 's'} defined.</CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              {courses.length === 0 ? (
                <div className="p-5">
                  <EmptyState icon={<BookOpen className="size-5" />} title="No courses yet" description="Add a course before creating an offering for a section." />
                </div>
              ) : (
                <Table>
                  <THead>
                    <TR className="hover:bg-transparent">
                      <TH>Code</TH>
                      <TH>Title</TH>
                      <TH>Department</TH>
                      <TH>Credits</TH>
                      <TH>Status</TH>
                      <TH className="text-right">Action</TH>
                    </TR>
                  </THead>
                  <TBody>
                    {courses.map((c) => (
                      <TR key={c.id} className={!c.is_active ? 'opacity-60' : undefined}>
                        <TD className="font-mono text-xs font-semibold">{c.code}</TD>
                        <TD className="font-medium text-slate-900">{c.title}</TD>
                        <TD className="text-xs">{deptById.get(c.department_id)?.code ?? '—'}</TD>
                        <TD className="text-xs">{c.credits !== null ? Number(c.credits) : '—'}</TD>
                        <TD>
                          <Badge tone={c.is_active ? 'emerald' : 'slate'}>{c.is_active ? 'Active' : 'Inactive'}</Badge>
                        </TD>
                        <TD className="text-right">
                          <Button size="sm" variant="ghost" onClick={() => void toggleCourse(c.id, c.is_active)}>
                            {c.is_active ? 'Deactivate' : 'Activate'}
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
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <CalendarClock className="size-4 text-slate-400" /> Create course offering
              </CardTitle>
              <CardDescription>
                An offering connects a course to a section in an academic year. After creating it, open it to assign faculty, enrol students, add timetable slots
                and generate sessions.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={addOffering} className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <Field label="Course" htmlFor="off-course" required>
                  <Select id="off-course" value={offCourse} onChange={(e) => { setOffCourse(e.target.value); setOffSection(''); }}>
                    <option value="">Select course…</option>
                    {courses.filter((c) => c.is_active).map((c) => (
                      <option key={c.id} value={c.id}>
                        {deptById.get(c.department_id)?.code ?? ''} · {c.code} — {c.title}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Academic year" htmlFor="off-year" required>
                  <Select id="off-year" value={offYear} onChange={(e) => { setOffYear(e.target.value); setOffSection(''); }}>
                    <option value="">Select year…</option>
                    {years.map((y) => (
                      <option key={y.id} value={y.id}>
                        {y.name}{y.is_current ? ' (current)' : ''}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Section" htmlFor="off-section" required hint={selectedCourse ? `Department ${deptById.get(selectedCourse.department_id)?.code ?? ''}` : 'Choose a course first.'}>
                  <Select id="off-section" value={offSection} onChange={(e) => setOffSection(e.target.value)}>
                    <option value="">Select section…</option>
                    {matchingSections.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} (Year {s.year_of_study})
                      </option>
                    ))}
                  </Select>
                </Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Semester" htmlFor="off-semester" required>
                    <Select id="off-semester" value={offSemester} onChange={(e) => setOffSemester(e.target.value)}>
                      {Array.from({ length: 12 }, (_, i) => i + 1).map((n) => (
                        <option key={n} value={String(n)}>
                          {n}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Term" htmlFor="off-term" required>
                    <Select id="off-term" value={offTerm} onChange={(e) => setOffTerm(e.target.value as typeof offTerm)}>
                      {['full', 'odd', 'even', 'summer', 'winter'].map((t) => (
                        <option key={t} value={t}>
                          {t[0].toUpperCase() + t.slice(1)}
                        </option>
                      ))}
                    </Select>
                  </Field>
                </div>
                <div className="sm:col-span-2 xl:col-span-3">
                  <label className="mb-2 flex items-center gap-2 text-sm text-slate-700">
                    <Checkbox checked={offElective} onChange={(e) => setOffElective(e.target.checked)} /> Elective offering
                  </label>
                  {offElective ? (
                    <Field label="Elective group" htmlFor="off-group" hint="Optional label used to group choices, e.g. Open Elective A.">
                      <Input id="off-group" value={offGroup} onChange={(e) => setOffGroup(e.target.value)} maxLength={80} />
                    </Field>
                  ) : (
                    <p className="text-xs text-slate-400">Non-elective offerings are core courses for the section.</p>
                  )}
                </div>
                <div className="flex items-end sm:col-span-1">
                  <Button type="submit" loading={busy} disabled={courses.length === 0 || sections.length === 0} className="w-full">
                    {!busy ? <Plus /> : null} Create offering
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Course offerings</CardTitle>
              <CardDescription>
                {offerings.length} offering{offerings.length === 1 ? '' : 's'}. Open an offering to manage enrolment, faculty, timetable and sessions.
                {currentYear ? ` Current academic year: ${currentYear.name}.` : ' No academic year is marked current yet.'}
              </CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              {offerings.length === 0 ? (
                <div className="p-5">
                  <EmptyState icon={<CalendarClock className="size-5" />} title="No course offerings yet" description="Create an offering above to start building the timetable." />
                </div>
              ) : (
                <Table>
                  <THead>
                    <TR className="hover:bg-transparent">
                      <TH>Course</TH>
                      <TH>Section</TH>
                      <TH>Year / Term</TH>
                      <TH>Type</TH>
                      <TH>Status</TH>
                      <TH className="text-right">Manage</TH>
                    </TR>
                  </THead>
                  <TBody>
                    {offerings.map((o) => {
                      const c = courseById.get(o.course_id);
                      const sec = sectionById.get(o.section_id);
                      const yr = yearById.get(o.academic_year_id);
                      return (
                        <TR key={o.id} className={!o.is_active ? 'opacity-60' : undefined}>
                          <TD>
                            <p className="font-medium text-slate-900">
                              {c ? `${c.code} — ${c.title}` : 'Course'}
                            </p>
                            <p className="text-xs text-slate-500">{deptById.get(o.department_id)?.name ?? ''}</p>
                          </TD>
                          <TD className="text-xs">
                            {sec?.name ?? '—'}
                            <span className="block text-slate-500">Year {o.year_of_study}{yr ? ` · ${yr.name}` : ''}</span>
                          </TD>
                          <TD className="text-xs">
                            Semester {o.semester}
                            <span className="block text-slate-500">{o.term}</span>
                          </TD>
                          <TD>
                            {o.is_elective ? (
                              <Badge tone="violet">Elective{o.elective_group ? `: ${o.elective_group}` : ''}</Badge>
                            ) : (
                              <Badge tone="slate">Core</Badge>
                            )}
                          </TD>
                          <TD>
                            <Badge tone={o.is_active ? 'emerald' : 'slate'}>{o.is_active ? 'Active' : 'Inactive'}</Badge>
                          </TD>
                          <TD className="text-right">
                            <div className="flex items-center justify-end gap-1">
                              <Button size="sm" variant="ghost" onClick={() => void toggleOffering(o.id, o.is_active)}>
                                {o.is_active ? 'Deactivate' : 'Activate'}
                              </Button>
                              <Button asChild size="sm">
                                <Link to={`/admin/courses/${o.id}`}>
                                  <Users /> Open
                                </Link>
                              </Button>
                            </div>
                          </TD>
                        </TR>
                      );
                    })}
                  </TBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
