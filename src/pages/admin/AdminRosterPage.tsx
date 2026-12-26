import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, FileDown, FileUp, Plus, Search, Upload, Users } from 'lucide-react';
import { toast } from 'sonner';
import {
  adminImportRoster,
  listAcademicYears,
  listDepartments,
  listRoster,
  listSections,
} from '@/lib/api';
import { normalizePortalId, toInternalAuthEmail, validatePortalId } from '@/lib/identity';
import { errorMessage, formatDateOnly, formatRelative } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, Input, Select } from '@/components/ui/form';
import { Alert, EmptyState, PageHeader, Skeleton, StatCard, TBody, TD, TH, THead, TR, Table } from '@/components/ui/misc';

interface CsvRow {
  [key: string]: string;
}

/** Small RFC-4180-ish CSV parser supporting quoted fields and embedded commas/newlines inside quotes. */
export function parseCsv(text: string): CsvRow[] {
  const input = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      cell = '';
      rows.push(row);
      row = [];
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  const nonEmpty = rows.filter((r) => r.some((c) => c.trim() !== ''));
  if (nonEmpty.length === 0) return [];
  const headers = nonEmpty[0].map((h) => h.trim().toLowerCase());
  return nonEmpty.slice(1).map((r) => {
    const obj: CsvRow = {};
    headers.forEach((h, idx) => {
      obj[h] = (r[idx] ?? '').trim();
    });
    return obj;
  });
}

const TEMPLATE = `full_name,account_type,roll_number,employee_id,department_code,year_of_study,section_name,is_active
New Student,student,25B11CS000,,CSE,2,CSE-2A,true
New Employee,staff,,101,CSE,,,true
`;

export function AdminRosterPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [claim, setClaim] = useState<'all' | 'unclaimed' | 'claimed'>('all');
  const [importText, setImportText] = useState('');
  const [importing, setImporting] = useState(false);
  const [result, setResult] = useState<{ inserted: number; updated: number; skipped: number; errors: Array<{ row: number; portal_id?: string; email?: string; error: string }> } | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  // Quick-add form
  const [fullName, setFullName] = useState('');
  const [accountType, setAccountType] = useState<'student' | 'staff'>('student');
  const [roll, setRoll] = useState('');
  const [staffId, setStaffId] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [sectionId, setSectionId] = useState('');
  const [adding, setAdding] = useState(false);

  const rosterQuery = useQuery({ queryKey: ['admin-roster'], queryFn: listRoster });
  const deptQuery = useQuery({ queryKey: ['departments'], queryFn: listDepartments });
  const sectionQuery = useQuery({ queryKey: ['sections'], queryFn: listSections });
  const yearQuery = useQuery({ queryKey: ['academic-years'], queryFn: listAcademicYears });

  const departments = deptQuery.data ?? [];
  const sections = sectionQuery.data ?? [];
  const roster = rosterQuery.data ?? [];

  const deptById = useMemo(() => new Map(departments.map((d) => [d.id, d])), [departments]);
  const sectionById = useMemo(() => new Map(sections.map((s) => [s.id, s])), [sections]);
  const currentYear = useMemo(() => yearQuery.data?.find((y) => y.is_current) ?? yearQuery.data?.[0], [yearQuery.data]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return roster.filter((r) => {
      if (claim === 'claimed' && !r.claimed_by) return false;
      if (claim === 'unclaimed' && r.claimed_by) return false;
      if (q) {
        const hay = `${r.full_name} ${r.roll_number ?? ''} ${r.staff_id ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [roster, search, claim]);

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['admin-roster'] }),
      queryClient.invalidateQueries({ queryKey: ['admin-stats'] }),
    ]);
  };

  const quickAdd = async (event: React.FormEvent) => {
    event.preventDefault();
    setImportError(null);
    if (!fullName.trim() || !departmentId) {
      setImportError('Full name and department are required.');
      return;
    }
    const normalizedId = accountType === 'student' ? normalizePortalId(roll) : normalizePortalId(staffId);
    const entry: Record<string, unknown> = {
      email: toInternalAuthEmail(normalizedId),
      full_name: fullName.trim(),
      account_type: accountType,
      department_id: departmentId,
      is_active: true,
    };
    if (accountType === 'student') {
      entry.roll_number = normalizedId;
      entry.section_id = sectionId || null;
      if (!normalizedId || !sectionId) {
        setImportError('Students need a roll number and a section.');
        return;
      }
      const validation = validatePortalId(normalizedId);
      if (!validation.valid || validation.kind !== 'student') {
        setImportError('Roll number must match 25B11<DEPT><NNN>, for example 25B11CS000.');
        return;
      }
    } else {
      entry.staff_id = normalizedId;
      const validation = validatePortalId(normalizedId);
      if (!validation.valid || validation.kind !== 'staff') {
        setImportError('Employee ID must be 1–4 digits, for example 101.');
        return;
      }
    }
    setAdding(true);
    try {
      const res = await adminImportRoster([entry]);
      if (res.errors.length > 0) throw new Error(res.errors[0].error);
      toast.success('Roster entry added');
      setFullName('');
      setRoll('');
      setStaffId('');
      await refresh();
    } catch (err) {
      setImportError(errorMessage(err));
    } finally {
      setAdding(false);
    }
  };

  const runImport = async () => {
    setImportError(null);
    setResult(null);
    const rows = parseCsv(importText);
    if (rows.length === 0) {
      setImportError('Paste at least one data row (with a header row) or load the template.');
      return;
    }
    if (rows.length > 2000) {
      setImportError(`Too many rows (${rows.length}). Import at most 2000 rows at a time.`);
      return;
    }
    const entries = rows.map((row) => {
      const deptCode = (row.department_code || '').toUpperCase();
      const dept = departments.find((d) => d.code.toUpperCase() === deptCode || d.id === row.department_id);
      let section = row.section_id ? sections.find((s) => s.id === row.section_id) : undefined;
      if (!section && dept && row.section_name) {
        const year = Number(row.year_of_study || 0);
        section =
          sections.find(
            (s) =>
              s.department_id === dept.id &&
              s.name.toLowerCase() === row.section_name.toLowerCase() &&
              (!year || s.year_of_study === year) &&
              (!currentYear || s.academic_year_id === currentYear.id),
          ) ?? sections.find((s) => s.department_id === dept.id && s.name.toLowerCase() === row.section_name.toLowerCase());
      }
      const activeRaw = (row.is_active || 'true').toLowerCase();
      const rowAccountType = (row.account_type || '').toLowerCase();
      const rowRoll = row.roll_number ? normalizePortalId(row.roll_number) : null;
      const rowEmpId = (row.employee_id || row.staff_id) ? normalizePortalId(row.employee_id || row.staff_id) : null;
      const rowPortalId = rowAccountType === 'student' ? rowRoll : rowEmpId;
      return {
        email: rowPortalId ? toInternalAuthEmail(rowPortalId) : '',
        full_name: row.full_name,
        account_type: rowAccountType,
        roll_number: rowRoll,
        staff_id: rowEmpId,
        department_id: dept?.id ?? row.department_id ?? null,
        section_id: section?.id ?? row.section_id ?? null,
        is_active: !['false', '0', 'no'].includes(activeRaw),
      };
    });
    setImporting(true);
    try {
      const res = await adminImportRoster(entries);
      setResult(res);
      if (res.inserted + res.updated > 0) {
        toast.success(`Roster imported: ${res.inserted} added, ${res.updated} updated${res.skipped ? `, ${res.skipped} skipped` : ''}`);
        await refresh();
      } else {
        toast.error('No roster rows were imported. Check the row errors.');
      }
    } catch (err) {
      setImportError(errorMessage(err));
    } finally {
      setImporting(false);
    }
  };

  const downloadTemplate = () => {
    const blob = new Blob([TEMPLATE], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'roster-template.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const studentSections = sections.filter((s) => s.department_id === departmentId && s.is_active && (!currentYear || s.academic_year_id === currentYear.id));

  return (
    <div className="space-y-5">
      <PageHeader
        title="Roster"
        description="Only people on this roster can create an account. Import students and staff before they register; existing unclaimed entries are updated on re-import."
        actions={
          <Button variant="outline" onClick={downloadTemplate}>
            <FileDown /> Download CSV template
          </Button>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Roster entries" value={roster.length} hint="All listed people" icon={<Users className="size-4" />} tone="brand" />
        <StatCard label="Claimed" value={roster.filter((r) => r.claimed_by).length} hint="Accounts registered" icon={<CheckCircle2 className="size-4" />} tone="emerald" />
        <StatCard label="Unclaimed" value={roster.filter((r) => !r.claimed_by).length} hint="Not registered yet" icon={<Users className="size-4" />} tone="amber" />
        <StatCard label="Students" value={roster.filter((r) => r.account_type === 'student').length} hint="Student roster entries" icon={<Users className="size-4" />} tone="violet" />
      </div>

      {departments.length === 0 || sections.length === 0 ? (
        <Alert tone="warning" title="Set up academics first">
          Add at least one department, academic year and section under <strong>Departments & Calendar</strong> before importing students.
        </Alert>
      ) : null}

      <div className="grid gap-5 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Plus className="size-4 text-slate-400" /> Add one person
            </CardTitle>
            <CardDescription>Quickly add a single student or staff member to the roster.</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={quickAdd} className="space-y-4">
              {importError ? <Alert tone="error">{importError}</Alert> : null}
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Full name" htmlFor="roster-name" required>
                  <Input id="roster-name" value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="e.g. Ananya Rao" />
                </Field>
                <Field label="Account type" htmlFor="roster-type" required>
                  <Select id="roster-type" value={accountType} onChange={(e) => setAccountType(e.target.value as 'student' | 'staff')}>
                    <option value="student">Student</option>
                    <option value="staff">Employee</option>
                  </Select>
                </Field>
                <Field label="Department" htmlFor="roster-dept" required>
                  <Select id="roster-dept" value={departmentId} onChange={(e) => { setDepartmentId(e.target.value); setSectionId(''); }}>
                    <option value="">Select department…</option>
                    {departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.code} — {d.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                {accountType === 'student' ? (
                  <>
                    <Field label="Roll number" htmlFor="roster-roll" required>
                      <Input id="roster-roll" value={roll} onChange={(e) => setRoll(e.target.value)} placeholder="e.g. 25B11CS000" />
                    </Field>
                    <Field label="Section" htmlFor="roster-section" required hint={studentSections.length === 0 ? 'No sections for the current academic year in this department.' : undefined}>
                      <Select id="roster-section" value={sectionId} onChange={(e) => setSectionId(e.target.value)}>
                        <option value="">Select section…</option>
                        {studentSections.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name} (Year {s.year_of_study})
                          </option>
                        ))}
                      </Select>
                    </Field>
                  </>
                ) : (
                  <Field label="Employee ID" htmlFor="roster-staff-id" required className="sm:col-span-2">
                    <Input id="roster-staff-id" value={staffId} onChange={(e) => setStaffId(e.target.value)} placeholder="e.g. 101" />
                  </Field>
                )}
              </div>
              <Button type="submit" loading={adding} disabled={departments.length === 0}>
                {!adding ? <Plus /> : null} Add to roster
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Upload className="size-4 text-slate-400" /> Bulk import (CSV)
            </CardTitle>
            <CardDescription>
              Paste CSV with a header row. Required columns: full_name, account_type, department_code. Students also need roll_number (e.g. 25B11CS000), year_of_study and
              section_name (or section_id); employees need employee_id (1–4 digits). Existing unclaimed entries are updated.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <textarea
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              rows={8}
              spellCheck={false}
              placeholder="Paste CSV rows here…"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs leading-relaxed text-slate-800 shadow-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/25"
              aria-label="CSV import data"
            />
            <div className="flex flex-wrap items-center gap-2">
              <Button onClick={() => void runImport()} loading={importing} disabled={importText.trim() === ''}>
                {!importing ? <FileUp /> : null} Import roster
              </Button>
              <Button variant="outline" onClick={() => setImportText(TEMPLATE)} disabled={importing}>
                Load template example
              </Button>
              <Button variant="ghost" onClick={() => { setImportText(''); setResult(null); setImportError(null); }} disabled={importing}>
                Clear
              </Button>
            </div>
            {result ? (
              <Alert tone={result.skipped > 0 ? 'warning' : 'success'} title={`Import finished: ${result.inserted} added, ${result.updated} updated, ${result.skipped} skipped`}>
                {result.errors.length > 0 ? (
                  <ul className="mt-1 max-h-40 space-y-1 overflow-y-auto text-xs">
                    {result.errors.map((e, i) => (
                      <li key={i}>
                        Row {e.row} ({e.portal_id || e.email || 'no ID'}): {e.error}
                      </li>
                    ))}
                  </ul>
                ) : (
                  'All rows imported successfully.'
                )}
              </Alert>
            ) : null}
            <p className="text-xs leading-relaxed text-slate-400">
              Matching department codes: {departments.map((d) => d.code).join(', ') || 'none configured'}. Section names must match exactly (for example CSE-2A).
              Rows with errors are skipped; valid rows are still imported.
            </p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="gap-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle>Roster entries</CardTitle>
              <CardDescription>{filtered.length} shown of {roster.length}.</CardDescription>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
                <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, roll no, employee ID…" className="pl-8 sm:w-64" aria-label="Search roster" />
              </div>
              <Select value={claim} onChange={(e) => setClaim(e.target.value as typeof claim)} className="sm:w-40" aria-label="Filter by claim status">
                <option value="all">All entries</option>
                <option value="unclaimed">Unclaimed</option>
                <option value="claimed">Claimed</option>
              </Select>
            </div>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {rosterQuery.isLoading ? (
            <div className="space-y-3 p-5">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="h-12 w-full" />
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <div className="p-5">
              <EmptyState icon={<Users className="size-5" />} title={roster.length === 0 ? 'Roster is empty' : 'No entries match'} description={roster.length === 0 ? 'Add people one at a time or import a CSV so they can register.' : 'Try a different search or filter.'} />
            </div>
          ) : (
            <Table>
              <THead>
                <TR className="hover:bg-transparent">
                  <TH>Person</TH>
                  <TH>Type</TH>
                  <TH>ID</TH>
                  <TH>Department / Section</TH>
                  <TH>Status</TH>
                  <TH>Registered</TH>
                </TR>
              </THead>
              <TBody>
                {filtered.map((r) => (
                  <TR key={r.id} className={!r.is_active ? 'opacity-60' : undefined}>
                    <TD>
                      <p className="font-medium text-slate-900">{r.full_name}</p>
                      <p className="font-mono text-xs text-slate-500">{r.roll_number ?? r.staff_id ?? '—'}</p>
                    </TD>
                    <TD>
                      <Badge tone={r.account_type === 'student' ? 'sky' : 'violet'}>{r.account_type === 'student' ? 'Student' : 'Staff'}</Badge>
                      {!r.is_active ? <Badge tone="slate" className="ml-1">Inactive</Badge> : null}
                    </TD>
                    <TD className="font-mono text-xs">{r.roll_number ?? r.staff_id ?? '—'}</TD>
                    <TD className="text-xs">
                      {deptById.get(r.department_id)?.code ?? '—'}
                      {r.section_id ? <span className="text-slate-500"> · {sectionById.get(r.section_id)?.name ?? 'Unknown section'}</span> : null}
                    </TD>
                    <TD>{r.claimed_by ? <Badge tone="emerald">Claimed</Badge> : <Badge tone="amber">Unclaimed</Badge>}</TD>
                    <TD className="text-xs text-slate-500">{r.claimed_at ? `${formatDateOnly(r.claimed_at.slice(0, 10))} · ${formatRelative(r.claimed_at)}` : '—'}</TD>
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
