import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Clock, Globe2, Save, ShieldCheck, SlidersHorizontal } from 'lucide-react';
import { toast } from 'sonner';
import { listAppSettings } from '@/lib/api';
import { supabase } from '@/lib/supabase';
import type { Tables } from '@/lib/types';
import { errorMessage } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox, Field, Input, Textarea } from '@/components/ui/form';
import { Alert, PageHeader, PageLoader } from '@/components/ui/misc';

const MIME_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'image/jpeg', label: 'JPEG image' },
  { value: 'image/png', label: 'PNG image' },
  { value: 'image/webp', label: 'WebP image' },
  { value: 'application/pdf', label: 'PDF document' },
];

interface SettingsForm {
  college_name: string;
  college_timezone: string;
  allowed_email_domains: string;
  allowed_evidence_mime_types: string[];
  max_upload_size_mb: string;
  max_evidence_files_per_request: string;
  max_permission_duration_hours: string;
  ai_analysis_enabled: boolean;
  rejected_evidence_retention_days: string;
  withdrawn_evidence_retention_days: string;
  allow_student_edit_while_pending: boolean;
}

function readString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}
function readBool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}
function readNumberString(value: unknown, fallback: number): string {
  return typeof value === 'number' ? String(value) : String(fallback);
}

function isValidTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

function buildSettingsForm(rows: Tables<'app_settings'>[]): SettingsForm {
  const byKey = new Map(rows.map((r) => [r.key, r]));
  return {
    college_name: readString(byKey.get('college_name')?.value) || 'College Permission Portal',
    college_timezone: readString(byKey.get('college_timezone')?.value) || 'Asia/Kolkata',
    allowed_email_domains: Array.isArray(byKey.get('allowed_email_domains')?.value)
      ? (byKey.get('allowed_email_domains')!.value as unknown[]).filter((d): d is string => typeof d === 'string').join('\n')
      : '',
    allowed_evidence_mime_types: Array.isArray(byKey.get('allowed_evidence_mime_types')?.value)
      ? (byKey.get('allowed_evidence_mime_types')!.value as unknown[]).filter((d): d is string => typeof d === 'string')
      : ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'],
    max_upload_size_mb: String(Math.round((Number(byKey.get('max_upload_size_bytes')?.value ?? 5242880) / (1024 * 1024)) * 100) / 100),
    max_evidence_files_per_request: readNumberString(byKey.get('max_evidence_files_per_request')?.value, 5),
    max_permission_duration_hours: readNumberString(byKey.get('max_permission_duration_hours')?.value, 2160),
    ai_analysis_enabled: readBool(byKey.get('ai_analysis_enabled')?.value, true),
    rejected_evidence_retention_days: readNumberString(byKey.get('rejected_evidence_retention_days')?.value, 30),
    withdrawn_evidence_retention_days: readNumberString(byKey.get('withdrawn_evidence_retention_days')?.value, 30),
    allow_student_edit_while_pending: readBool(byKey.get('allow_student_edit_while_pending')?.value, true),
  };
}

export function AdminSettingsPage() {
  const { data: rows, isLoading, error } = useQuery({ queryKey: ['app-settings'], queryFn: listAppSettings });

  if (isLoading) return <PageLoader label="Loading settings…" />;
  if (error) return <Alert tone="error">Could not load settings: {(error as Error).message}</Alert>;
  if (!rows) return null;

  return <SettingsEditor key={rows.map((r) => `${r.key}:${r.updated_at}`).join('|')} rows={rows} />;
}

function SettingsEditor({ rows }: { rows: Tables<'app_settings'>[] }) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<SettingsForm>(() => buildSettingsForm(rows));
  const [errors, setErrors] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  const byKey = useMemo(() => new Map(rows.map((r) => [r.key, r])), [rows]);

  const update = <K extends keyof SettingsForm>(key: K, value: SettingsForm[K]) => setForm((f) => ({ ...f, [key]: value }));

  const save = async () => {
    const problems: string[] = [];
    const name = form.college_name.trim();
    const tz = form.college_timezone.trim();
    const maxMb = Number(form.max_upload_size_mb);
    const maxFiles = Number(form.max_evidence_files_per_request);
    const maxDuration = Number(form.max_permission_duration_hours);
    const rejectedDays = Number(form.rejected_evidence_retention_days);
    const withdrawnDays = Number(form.withdrawn_evidence_retention_days);

    if (name.length < 2) problems.push('College name must be at least 2 characters.');
    if (!isValidTimezone(tz)) problems.push('Enter a valid IANA timezone, for example Asia/Kolkata.');
    if (!Number.isFinite(maxMb) || maxMb < 0.1 || maxMb > 50) problems.push('Maximum upload size must be between 0.1 and 50 MB.');
    if (!Number.isInteger(maxFiles) || maxFiles < 1 || maxFiles > 20) problems.push('Max evidence files must be a whole number between 1 and 20.');
    if (!Number.isFinite(maxDuration) || maxDuration < 1 || maxDuration > 8760) problems.push('Max permission duration must be between 1 and 8760 hours.');
    if (!Number.isInteger(rejectedDays) || rejectedDays < 1 || rejectedDays > 365) problems.push('Rejected evidence retention must be between 1 and 365 days.');
    if (!Number.isInteger(withdrawnDays) || withdrawnDays < 1 || withdrawnDays > 365) problems.push('Withdrawn evidence retention must be between 1 and 365 days.');
    if (form.allowed_evidence_mime_types.length === 0) problems.push('Allow at least one evidence file type.');
    const domains = form.allowed_email_domains
      .split(/[\n,]/)
      .map((d) => d.trim().toLowerCase().replace(/^@/, ''))
      .filter(Boolean);
    if (domains.some((d) => !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(d))) problems.push('Email domains must look like college.edu (one per line, no @).');
    if (problems.length > 0) {
      setErrors(problems);
      return;
    }
    setErrors([]);
    setSaving(true);
    try {
      const updates: Array<{ key: string; value: Tables<'app_settings'>['value'] }> = [
        { key: 'college_name', value: name },
        { key: 'college_timezone', value: tz },
        { key: 'allowed_email_domains', value: [...new Set(domains)] },
        { key: 'allowed_evidence_mime_types', value: form.allowed_evidence_mime_types },
        { key: 'max_upload_size_bytes', value: Math.round(maxMb * 1024 * 1024) },
        { key: 'max_evidence_files_per_request', value: maxFiles },
        { key: 'max_permission_duration_hours', value: maxDuration },
        { key: 'ai_analysis_enabled', value: form.ai_analysis_enabled },
        { key: 'rejected_evidence_retention_days', value: rejectedDays },
        { key: 'withdrawn_evidence_retention_days', value: withdrawnDays },
        { key: 'allow_student_edit_while_pending', value: form.allow_student_edit_while_pending },
      ];
      for (const item of updates) {
        const existing = byKey.get(item.key);
        if (existing) {
          const { error: updateError } = await supabase.from('app_settings').update({ value: item.value }).eq('key', item.key);
          if (updateError) throw updateError;
        } else {
          const { error: insertError } = await supabase.from('app_settings').insert({ key: item.key, value: item.value });
          if (insertError) throw insertError;
        }
      }
      toast.success('Settings saved');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['app-settings'] }),
        queryClient.invalidateQueries({ queryKey: ['public-settings'] }),
      ]);
    } catch (err) {
      setErrors([errorMessage(err)]);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Portal settings"
        description="College-wide configuration used by request forms, evidence validation, background workers and notifications. Changes apply to new actions immediately."
        actions={
          <Button onClick={() => void save()} loading={saving}>
            {!saving ? <Save /> : null} Save all settings
          </Button>
        }
      />

      {errors.length > 0 ? (
        <Alert tone="error" title="Please fix the following">
          <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs">
            {errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        </Alert>
      ) : null}

      <div className="grid gap-5 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Globe2 className="size-4 text-slate-400" /> College identity & access
            </CardTitle>
            <CardDescription>Name shown across the portal. The legacy email allow-list only affects the backwards-compatible email roster path; roll number / employee ID registration is always governed by the roster.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <Field label="College name" htmlFor="setting-college-name" required>
              <Input id="setting-college-name" value={form.college_name} onChange={(e) => update('college_name', e.target.value)} maxLength={120} />
            </Field>
            <Field
              label="Legacy allowed email domains"
              htmlFor="setting-domains"
              hint="Used only for the legacy email-registration path. Roll number / employee ID registration does not use email."
            >
              <Textarea
                id="setting-domains"
                rows={3}
                value={form.allowed_email_domains}
                onChange={(e) => update('allowed_email_domains', e.target.value)}
                placeholder={'college.edu\nstudents.college.edu'}
              />
            </Field>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Clock className="size-4 text-slate-400" /> Time & attendance boundaries
            </CardTitle>
            <CardDescription>Timezone used to convert timetable periods into dated sessions and display datetimes.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <Field
              label="College timezone (IANA)"
              htmlFor="setting-timezone"
              required
              hint={isValidTimezone(form.college_timezone.trim()) ? 'Valid timezone identifier.' : 'Not a recognised timezone.'}
            >
              <Input
                id="setting-timezone"
                value={form.college_timezone}
                onChange={(e) => update('college_timezone', e.target.value)}
                placeholder="Asia/Kolkata"
                maxLength={64}
              />
            </Field>
            <Field
              label="Maximum permission duration (hours)"
              htmlFor="setting-max-duration"
              hint="Students cannot submit a request longer than this. 2160 hours = 90 days."
            >
              <Input
                id="setting-max-duration"
                type="number"
                min={1}
                max={8760}
                value={form.max_permission_duration_hours}
                onChange={(e) => update('max_permission_duration_hours', e.target.value)}
              />
            </Field>
            <label className="flex items-start gap-2 rounded-lg border border-slate-200 p-3 text-sm text-slate-700">
              <Checkbox
                checked={form.allow_student_edit_while_pending}
                onChange={(e) => update('allow_student_edit_while_pending', e.target.checked)}
                className="mt-0.5"
              />
              <span>
                Allow editing while awaiting coordinator
                <span className="block text-xs leading-relaxed text-slate-500">
                  When allowed, a student may edit and resubmit a submitted request until the coordinator records a decision. Every edit creates a new policy
                  snapshot.
                </span>
              </span>
            </label>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ShieldCheck className="size-4 text-slate-400" /> Evidence handling & AI pre-check
            </CardTitle>
            <CardDescription>Controls applied by upload, analysis and deletion workers. Files are always stored in a private bucket.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Max upload size (MB)" htmlFor="setting-max-upload" hint="Between 0.1 and 50 MB.">
                <Input
                  id="setting-max-upload"
                  type="number"
                  step="0.1"
                  min={0.1}
                  max={50}
                  value={form.max_upload_size_mb}
                  onChange={(e) => update('max_upload_size_mb', e.target.value)}
                />
              </Field>
              <Field label="Max evidence files per request" htmlFor="setting-max-files" hint="Global cap; categories can set a lower limit.">
                <Input
                  id="setting-max-files"
                  type="number"
                  min={1}
                  max={20}
                  value={form.max_evidence_files_per_request}
                  onChange={(e) => update('max_evidence_files_per_request', e.target.value)}
                />
              </Field>
            </div>
            <div>
              <p className="mb-2 text-sm font-medium text-slate-700">Allowed evidence file types</p>
              <div className="grid gap-2 sm:grid-cols-2">
                {MIME_OPTIONS.map((opt) => (
                  <label key={opt.value} className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700">
                    <Checkbox
                      checked={form.allowed_evidence_mime_types.includes(opt.value)}
                      onChange={(e) => {
                        const next = e.target.checked
                          ? [...form.allowed_evidence_mime_types, opt.value]
                          : form.allowed_evidence_mime_types.filter((m) => m !== opt.value);
                        update('allowed_evidence_mime_types', next);
                      }}
                    />
                    <span>
                      {opt.label}
                      <span className="block font-mono text-[11px] text-slate-400">{opt.value}</span>
                    </span>
                  </label>
                ))}
              </div>
            </div>
            <label className="flex items-start gap-2 rounded-lg border border-slate-200 p-3 text-sm text-slate-700">
              <Checkbox
                checked={form.ai_analysis_enabled}
                onChange={(e) => update('ai_analysis_enabled', e.target.checked)}
                className="mt-0.5"
              />
              <span>
                Enable AI-assisted evidence pre-check
                <span className="block text-xs leading-relaxed text-slate-500">
                  Requires the <code className="font-mono">AI_PROVIDER</code> and provider key secrets on the Edge Function. When disabled or unconfigured, uploads
                  are still validated and marked stored without an AI review. AI output is advisory and never approves or rejects a request.
                </span>
              </span>
            </label>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Rejected evidence retention (days)" htmlFor="setting-rejected-days" hint="After this period the deletion worker removes the files.">
                <Input
                  id="setting-rejected-days"
                  type="number"
                  min={1}
                  max={365}
                  value={form.rejected_evidence_retention_days}
                  onChange={(e) => update('rejected_evidence_retention_days', e.target.value)}
                />
              </Field>
              <Field label="Withdrawn evidence retention (days)" htmlFor="setting-withdrawn-days" hint="After this period the deletion worker removes the files.">
                <Input
                  id="setting-withdrawn-days"
                  type="number"
                  min={1}
                  max={365}
                  value={form.withdrawn_evidence_retention_days}
                  onChange={(e) => update('withdrawn_evidence_retention_days', e.target.value)}
                />
              </Field>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <SlidersHorizontal className="size-4 text-slate-400" /> Configuration summary
            </CardTitle>
            <CardDescription>A snapshot of how the current settings affect the portal.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <SummaryRow label="Evidence types accepted" value={`${form.allowed_evidence_mime_types.length} of ${MIME_OPTIONS.length} file types`} />
            <SummaryRow label="Max upload per file" value={`${form.max_upload_size_mb || '—'} MB`} />
            <SummaryRow label="Max evidence per request" value={`${form.max_evidence_files_per_request || '—'} files (category limit may be lower)`} />
            <SummaryRow label="Longest permitted request" value={`${form.max_permission_duration_hours || '—'} hours`} />
            <SummaryRow label="AI evidence pre-check" value={form.ai_analysis_enabled ? 'Enabled (subject to server secrets)' : 'Disabled'} />
            <SummaryRow
              label="Student editing while pending"
              value={form.allow_student_edit_while_pending ? 'Allowed until coordinator acts' : 'Locked after submission'}
            />
            <p className="pt-2 text-xs leading-relaxed text-slate-400">
              Approval thresholds and attendance treatment are configured per category under Categories. Working hours, holidays and sessions live under Courses &
              timetable. Only super admins can change settings; edits are recorded in the admin audit log by database triggers.
            </p>
          </CardContent>
        </Card>
      </div>

      <div className="flex justify-end">
        <Button onClick={() => void save()} loading={saving}>
          {!saving ? <Save /> : null} Save all settings
        </Button>
      </div>
    </div>
  );
}

function SummaryRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-2 last:border-0">
      <span className="text-slate-500">{label}</span>
      <span className="text-right font-medium text-slate-800">{value}</span>
    </div>
  );
}
