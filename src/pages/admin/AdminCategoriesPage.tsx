import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, ChevronUp, Edit3, GripVertical, Plus, Save, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { fetchCategories, type Category, type CategoryField } from '@/lib/api';
import { supabase } from '@/lib/supabase';
import { FIELD_TYPE_LABELS, ATTENDANCE_TREATMENT_LABELS, ATTENDANCE_TREATMENT_DESCRIPTIONS } from '@/lib/format';
import type { AttendanceTreatment, FieldType } from '@/lib/types';
import { errorMessage, titleCase } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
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
import { Checkbox, Field, Input, Select, Textarea } from '@/components/ui/form';
import { Alert, EmptyState, PageHeader, PageLoader, StatCard } from '@/components/ui/misc';
import { TreatmentBadge } from '@/components/StatusBadges';

const FIELD_TYPES: FieldType[] = ['text', 'textarea', 'number', 'date', 'url', 'select', 'checkbox', 'email'];

interface TypeDraft {
  id?: string;
  code: string;
  name: string;
  description: string;
  is_active: boolean;
  requires_evidence: boolean;
  max_evidence_files: string;
  sort_order: string;
}

const EMPTY_TYPE: TypeDraft = {
  code: '',
  name: '',
  description: '',
  is_active: true,
  requires_evidence: false,
  max_evidence_files: '2',
  sort_order: '0',
};

interface FieldDraft {
  id?: string;
  permission_type_id: string;
  field_key: string;
  label: string;
  field_type: FieldType;
  is_required: boolean;
  optionsText: string;
  placeholder: string;
  help_text: string;
  sort_order: string;
}

function TypeDialog({
  open,
  onOpenChange,
  initial,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initial: TypeDraft;
  onSaved: () => void;
}) {
  const [draft, setDraft] = useState<TypeDraft>(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    setError(null);
    const maxFiles = Number(draft.max_evidence_files);
    if (!/^[a-z][a-z0-9_]{1,40}$/.test(draft.code.trim())) {
      setError('Code must start with a lowercase letter and contain only lowercase letters, digits or underscores (2–41 characters).');
      return;
    }
    if (draft.name.trim().length < 2) {
      setError('Enter a category name.');
      return;
    }
    if (!Number.isInteger(maxFiles) || maxFiles < 0 || maxFiles > 10) {
      setError('Max evidence files must be a whole number between 0 and 10.');
      return;
    }
    setSaving(true);
    try {
      const row = {
        code: draft.code.trim(),
        name: draft.name.trim(),
        description: draft.description.trim() || null,
        is_active: draft.is_active,
        requires_evidence: draft.requires_evidence,
        max_evidence_files: maxFiles,
        sort_order: Number.isFinite(Number(draft.sort_order)) ? Number(draft.sort_order) : 0,
      };
      if (draft.id) {
        const { error: updateError } = await supabase.from('permission_types').update(row).eq('id', draft.id);
        if (updateError) throw updateError;
        toast.success('Category updated');
      } else {
        const { data: created, error: insertError } = await supabase.from('permission_types').insert(row).select('id').single();
        if (insertError) throw insertError;
        // Every permission type needs a policy row; create a conservative default.
        const { error: policyError } = await supabase.from('approval_policies').insert({
          permission_type_id: created.id,
          coordinator_approval_required: true,
          escalation_enabled: true,
          dy_hod_threshold_hours: 24,
          attendance_treatment: 'notify_only' as AttendanceTreatment,
        });
        if (policyError) throw policyError;
        toast.success('Category created with a default policy');
      }
      onSaved();
      onOpenChange(false);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>{draft.id ? 'Edit permission category' : 'New permission category'}</DialogTitle>
          <DialogDescription>Categories drive the student form, evidence requirements and approval rules. Changes affect new submissions.</DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-4">
          {error ? <Alert tone="error">{error}</Alert> : null}
          <div className="grid gap-4 sm:grid-cols-[1fr_10rem]">
            <Field label="Name" htmlFor="cat-name" required>
              <Input id="cat-name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} maxLength={120} placeholder="e.g. Sports Event" />
            </Field>
            <Field label="Code" htmlFor="cat-code" required hint={draft.id ? 'Changing codes can confuse integrations.' : 'Lowercase identifier.'}>
              <Input id="cat-code" value={draft.code} onChange={(e) => setDraft({ ...draft, code: e.target.value })} maxLength={41} placeholder="sports_event" />
            </Field>
          </div>
          <Field label="Description" htmlFor="cat-description" hint="Shown to students when they choose a category.">
            <Textarea id="cat-description" rows={2} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Sort order" htmlFor="cat-sort" hint="Lower numbers appear first.">
              <Input id="cat-sort" type="number" value={draft.sort_order} onChange={(e) => setDraft({ ...draft, sort_order: e.target.value })} />
            </Field>
            <Field label="Max evidence files" htmlFor="cat-max" hint="0–10 files.">
              <Input id="cat-max" type="number" min={0} max={10} value={draft.max_evidence_files} onChange={(e) => setDraft({ ...draft, max_evidence_files: e.target.value })} />
            </Field>
            <div className="space-y-2 pt-6">
              <label className="flex items-center gap-2 text-sm text-slate-700">
                <Checkbox checked={draft.is_active} onChange={(e) => setDraft({ ...draft, is_active: e.target.checked })} /> Active
              </label>
              <label className="flex items-center gap-2 text-sm text-slate-700">
                <Checkbox checked={draft.requires_evidence} onChange={(e) => setDraft({ ...draft, requires_evidence: e.target.checked })} /> Evidence required
              </label>
            </div>
          </div>
          <p className="rounded-lg bg-slate-50 p-3 text-xs leading-relaxed text-slate-500">
            Inactive categories are hidden from new requests but remain attached to past requests. A category with evidence disabled cannot require files.
          </p>
        </DialogBody>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={() => void save()} loading={saving}>
            {!saving ? <Save /> : null} Save category
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function FieldDialog({
  open,
  onOpenChange,
  typeId,
  initial,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  typeId: string;
  initial: FieldDraft;
  onSaved: () => void;
}) {
  const [draft, setDraft] = useState<FieldDraft>(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    setError(null);
    if (!/^[a-z][a-z0-9_]{1,40}$/.test(draft.field_key.trim())) {
      setError('Field key must start with a lowercase letter and use only lowercase letters, digits or underscores.');
      return;
    }
    if (draft.label.trim().length < 2) {
      setError('Enter a field label.');
      return;
    }
    const options = draft.optionsText
      .split(/[,\n]/)
      .map((o) => o.trim())
      .filter(Boolean);
    if (draft.field_type === 'select' && options.length === 0) {
      setError('Dropdown fields need at least one option (comma or newline separated).');
      return;
    }
    setSaving(true);
    try {
      const row = {
        permission_type_id: typeId,
        field_key: draft.field_key.trim(),
        label: draft.label.trim(),
        field_type: draft.field_type,
        is_required: draft.is_required,
        options: draft.field_type === 'select' ? options : null,
        placeholder: draft.placeholder.trim() || null,
        help_text: draft.help_text.trim() || null,
        sort_order: Number.isFinite(Number(draft.sort_order)) ? Number(draft.sort_order) : 0,
      };
      if (draft.id) {
        const { error: updateError } = await supabase.from('permission_type_fields').update(row).eq('id', draft.id);
        if (updateError) throw updateError;
        toast.success('Field updated');
      } else {
        const { error: insertError } = await supabase.from('permission_type_fields').insert(row);
        if (insertError) throw insertError;
        toast.success('Field added');
      }
      onSaved();
      onOpenChange(false);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>{draft.id ? 'Edit custom field' : 'Add custom field'}</DialogTitle>
          <DialogDescription>Custom fields are stored with each request and shown to reviewers. Reserved request fields cannot be redefined.</DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-4">
          {error ? <Alert tone="error">{error}</Alert> : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Label" htmlFor="field-label" required>
              <Input id="field-label" value={draft.label} onChange={(e) => setDraft({ ...draft, label: e.target.value })} placeholder="e.g. Team name" />
            </Field>
            <Field label="Field key" htmlFor="field-key" required hint="Stored as the JSON key.">
              <Input id="field-key" value={draft.field_key} onChange={(e) => setDraft({ ...draft, field_key: e.target.value })} placeholder="team_name" />
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Type" htmlFor="field-type" required>
              <Select id="field-type" value={draft.field_type} onChange={(e) => setDraft({ ...draft, field_type: e.target.value as FieldType })}>
                {FIELD_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {FIELD_TYPE_LABELS[t]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Sort order" htmlFor="field-sort">
              <Input id="field-sort" type="number" value={draft.sort_order} onChange={(e) => setDraft({ ...draft, sort_order: e.target.value })} />
            </Field>
          </div>
          {draft.field_type === 'select' ? (
            <Field label="Options" htmlFor="field-options" required hint="One option per line, or comma separated.">
              <Textarea id="field-options" rows={3} value={draft.optionsText} onChange={(e) => setDraft({ ...draft, optionsText: e.target.value })} placeholder={'offline\nonline\nhybrid'} />
            </Field>
          ) : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Placeholder" htmlFor="field-placeholder">
              <Input id="field-placeholder" value={draft.placeholder} onChange={(e) => setDraft({ ...draft, placeholder: e.target.value })} />
            </Field>
            <Field label="Help text" htmlFor="field-help">
              <Input id="field-help" value={draft.help_text} onChange={(e) => setDraft({ ...draft, help_text: e.target.value })} />
            </Field>
          </div>
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <Checkbox checked={draft.is_required} onChange={(e) => setDraft({ ...draft, is_required: e.target.checked })} /> Required for submission
          </label>
        </DialogBody>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={() => void save()} loading={saving}>
            {!saving ? <Save /> : null} Save field
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function PolicyEditor({ category, onSaved }: { category: Category; onSaved: () => void }) {
  const policy = category.policy;
  const [escalation, setEscalation] = useState(policy?.escalation_enabled ?? true);
  const [threshold, setThreshold] = useState(String(policy?.dy_hod_threshold_hours ?? 24));
  const [treatment, setTreatment] = useState<AttendanceTreatment>((policy?.attendance_treatment as AttendanceTreatment) ?? 'notify_only');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    setError(null);
    const hours = Number(threshold);
    if (!Number.isFinite(hours) || hours < 0 || hours > 8760) {
      setError('Threshold must be between 0 and 8760 hours.');
      return;
    }
    setSaving(true);
    try {
      if (policy) {
        const { error: updateError } = await supabase
          .from('approval_policies')
          .update({ escalation_enabled: escalation, dy_hod_threshold_hours: hours, attendance_treatment: treatment })
          .eq('id', policy.id);
        if (updateError) throw updateError;
      } else {
        const { error: insertError } = await supabase.from('approval_policies').insert({
          permission_type_id: category.id,
          coordinator_approval_required: true,
          escalation_enabled: escalation,
          dy_hod_threshold_hours: hours,
          attendance_treatment: treatment,
        });
        if (insertError) throw insertError;
      }
      toast.success('Approval policy saved');
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/60 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm font-semibold text-slate-800">Approval policy</p>
          <p className="text-xs text-slate-500">Snapshotted onto a request when the student submits it.</p>
        </div>
        <TreatmentBadge treatment={treatment} />
      </div>
      {error ? <Alert tone="error">{error}</Alert> : null}
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="space-y-2 pt-1">
          <label className="flex items-start gap-2 text-sm text-slate-700">
            <Checkbox checked={escalation} onChange={(e) => setEscalation(e.target.checked)} className="mt-0.5" />
            <span>
              Deputy HoD escalation
              <span className="block text-xs text-slate-500">Requires a second stage when duration exceeds the threshold.</span>
            </span>
          </label>
          <p className="text-xs text-slate-400">Coordinator review is always required by the database.</p>
        </div>
        <Field label="Escalation threshold (hours)" htmlFor={`threshold-${category.id}`} hint="Requests longer than this go to the Deputy HoD after coordinator approval.">
          <Input
            id={`threshold-${category.id}`}
            type="number"
            min={0}
            step="0.5"
            value={threshold}
            onChange={(e) => setThreshold(e.target.value)}
            disabled={!escalation}
          />
        </Field>
        <Field label="Attendance treatment" htmlFor={`treatment-${category.id}`} hint={ATTENDANCE_TREATMENT_DESCRIPTIONS[treatment]}>
          <Select id={`treatment-${category.id}`} value={treatment} onChange={(e) => setTreatment(e.target.value as AttendanceTreatment)}>
            {(Object.keys(ATTENDANCE_TREATMENT_LABELS) as AttendanceTreatment[]).map((t) => (
              <option key={t} value={t}>
                {ATTENDANCE_TREATMENT_LABELS[t]}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <div className="flex justify-end">
        <Button size="sm" onClick={() => void save()} loading={saving}>
          {!saving ? <Save /> : null} Save policy
        </Button>
      </div>
    </div>
  );
}

export function AdminCategoriesPage() {
  const queryClient = useQueryClient();
  const { data: categories = [], isLoading, error } = useQuery({ queryKey: ['categories', 'all'], queryFn: () => fetchCategories(false) });
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [typeDialog, setTypeDialog] = useState<{ open: boolean; initial: TypeDraft }>({ open: false, initial: EMPTY_TYPE });
  const [fieldDialog, setFieldDialog] = useState<{ open: boolean; typeId: string; initial: FieldDraft } | null>(null);

  const totals = useMemo(
    () => ({
      active: categories.filter((c) => c.is_active).length,
      fields: categories.reduce((sum, c) => sum + c.fields.length, 0),
      required: categories.filter((c) => c.requires_evidence).length,
      od: categories.filter((c) => c.policy?.attendance_treatment === 'od_eligible' || c.policy?.attendance_treatment === 'excused_absence').length,
    }),
    [categories],
  );

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['categories'] }),
      queryClient.invalidateQueries({ queryKey: ['public-settings'] }),
    ]);
  };

  const deleteField = async (field: CategoryField) => {
    if (!window.confirm(`Delete the field “${field.label}”? Existing request data is kept in custom_fields JSON, but the field will no longer appear on forms.`)) return;
    const { error: delError } = await supabase.from('permission_type_fields').delete().eq('id', field.id);
    if (delError) toast.error(errorMessage(delError));
    else {
      toast.success('Field deleted');
      void refresh();
    }
  };

  const toggleActive = async (category: Category) => {
    const { error: updateError } = await supabase.from('permission_types').update({ is_active: !category.is_active }).eq('id', category.id);
    if (updateError) toast.error(errorMessage(updateError));
    else {
      toast.success(category.is_active ? 'Category deactivated' : 'Category activated');
      void refresh();
    }
  };

  if (isLoading) return <PageLoader label="Loading categories…" />;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Permission categories"
        description="Configure the dynamic categories students can request, the custom fields each one collects, escalation thresholds and the attendance treatment faculty may record."
        actions={
          <Button onClick={() => setTypeDialog({ open: true, initial: EMPTY_TYPE })}>
            <Plus /> New category
          </Button>
        }
      />

      {error ? <Alert tone="error">{(error as Error).message}</Alert> : null}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Categories" value={categories.length} hint={`${totals.active} active`} tone="brand" />
        <StatCard label="Custom fields" value={totals.fields} hint="Across all categories" tone="violet" />
        <StatCard label="Evidence required" value={totals.required} hint="At least one document before submission" tone="amber" />
        <StatCard label="Attendance-recordable" value={totals.od} hint="Categories configured OD-eligible or excused absence" tone="emerald" />
      </div>

      {categories.length === 0 ? (
        <EmptyState icon={<Plus className="size-5" />} title="No categories configured" description="Create a permission category so students can submit requests." />
      ) : (
        <div className="space-y-3">
          {categories.map((category) => {
            const expanded = expandedId === category.id;
            const policy = category.policy;
            return (
              <Card key={category.id} className={!category.is_active ? 'opacity-75' : undefined}>
                <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <CardTitle className="flex flex-wrap items-center gap-2">
                      {category.name}
                      <Badge tone={category.is_active ? 'emerald' : 'slate'}>{category.is_active ? 'Active' : 'Inactive'}</Badge>
                      {category.requires_evidence ? <Badge tone="amber">Evidence required</Badge> : <Badge tone="slate">Evidence optional</Badge>}
                    </CardTitle>
                    <CardDescription>
                      <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[11px]">{category.code}</code>
                      {category.description ? ` · ${category.description}` : ''}
                    </CardDescription>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button variant="ghost" size="sm" onClick={() => setExpandedId(expanded ? null : category.id)}>
                      {expanded ? <ChevronUp /> : <ChevronDown />} {expanded ? 'Hide details' : 'Fields & policy'}
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        setTypeDialog({
                          open: true,
                          initial: {
                            id: category.id,
                            code: category.code,
                            name: category.name,
                            description: category.description ?? '',
                            is_active: category.is_active,
                            requires_evidence: category.requires_evidence,
                            max_evidence_files: String(category.max_evidence_files),
                            sort_order: String(category.sort_order),
                          },
                        })
                      }
                    >
                      <Edit3 /> Edit
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => void toggleActive(category)}>
                      {category.is_active ? 'Deactivate' : 'Activate'}
                    </Button>
                  </div>
                </CardHeader>
                <CardContent>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-500">
                    <span className="inline-flex items-center gap-1.5">
                      Attendance: <TreatmentBadge treatment={policy?.attendance_treatment as AttendanceTreatment | undefined} />
                    </span>
                    <span>
                      Escalation:{' '}
                      {policy?.escalation_enabled ? `after ${Number(policy.dy_hod_threshold_hours)} hours` : 'disabled'}
                    </span>
                    <span>Max files: {category.max_evidence_files}</span>
                    <span>{category.fields.length} custom field{category.fields.length === 1 ? '' : 's'}</span>
                    <span>Order: {category.sort_order}</span>
                  </div>

                  {expanded ? (
                    <div className="mt-4 space-y-4">
                      <PolicyEditor category={category} onSaved={() => void refresh()} />

                      <div className="rounded-xl border border-slate-200 p-4">
                        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <p className="text-sm font-semibold text-slate-800">Custom fields</p>
                            <p className="text-xs text-slate-500">Fields appear on the student request form below the standard details.</p>
                          </div>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              setFieldDialog({
                                open: true,
                                typeId: category.id,
                                initial: {
                                  permission_type_id: category.id,
                                  field_key: '',
                                  label: '',
                                  field_type: 'text',
                                  is_required: false,
                                  optionsText: '',
                                  placeholder: '',
                                  help_text: '',
                                  sort_order: String((category.fields.at(-1)?.sort_order ?? 0) + 1),
                                },
                              })
                            }
                          >
                            <Plus /> Add field
                          </Button>
                        </div>
                        {category.fields.length === 0 ? (
                          <p className="rounded-lg border border-dashed border-slate-300 bg-slate-50/60 p-4 text-center text-xs text-slate-500">
                            No custom fields. The request collects the standard title, reason, period and event details.
                          </p>
                        ) : (
                          <ul className="space-y-2">
                            {category.fields.map((field) => (
                              <li key={field.id} className="flex flex-col gap-2 rounded-lg border border-slate-200 bg-white p-3 sm:flex-row sm:items-center sm:justify-between">
                                <div className="flex min-w-0 items-start gap-2">
                                  <GripVertical className="mt-0.5 size-4 shrink-0 text-slate-300" />
                                  <div className="min-w-0">
                                    <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-slate-800">
                                      {field.label}
                                      {field.is_required ? <Badge tone="rose">Required</Badge> : null}
                                      <Badge tone="slate">{FIELD_TYPE_LABELS[field.field_type] ?? titleCase(field.field_type)}</Badge>
                                    </p>
                                    <p className="mt-0.5 text-xs text-slate-500">
                                      <code className="font-mono">{field.field_key}</code>
                                      {field.placeholder ? ` · placeholder “${field.placeholder}”` : ''}
                                      {field.help_text ? ` · ${field.help_text}` : ''}
                                    </p>
                                    {Array.isArray(field.options) && field.options.length > 0 ? (
                                      <p className="mt-0.5 text-xs text-slate-400">Options: {(field.options as unknown[]).map(String).join(', ')}</p>
                                    ) : null}
                                  </div>
                                </div>
                                <div className="flex shrink-0 items-center gap-1">
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={() =>
                                      setFieldDialog({
                                        open: true,
                                        typeId: category.id,
                                        initial: {
                                          id: field.id,
                                          permission_type_id: category.id,
                                          field_key: field.field_key,
                                          label: field.label,
                                          field_type: field.field_type,
                                          is_required: field.is_required,
                                          optionsText: Array.isArray(field.options) ? (field.options as unknown[]).map(String).join('\n') : '',
                                          placeholder: field.placeholder ?? '',
                                          help_text: field.help_text ?? '',
                                          sort_order: String(field.sort_order),
                                        },
                                      })
                                    }
                                  >
                                    <Edit3 /> Edit
                                  </Button>
                                  <Button variant="ghost" size="sm" onClick={() => void deleteField(field)} className="text-rose-600 hover:bg-rose-50">
                                    <Trash2 /> Delete
                                  </Button>
                                </div>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </div>
                  ) : null}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <Alert tone="info" title="How changes apply">
        Policy changes apply to requests submitted from now on; already-submitted requests keep their original policy snapshot. Deactivating a category hides it
        from new requests without affecting existing ones. Changes are recorded in the admin audit log by database triggers.
      </Alert>

      {typeDialog.open ? (
        <TypeDialog
          key={typeDialog.initial.id ?? 'new'}
          open={typeDialog.open}
          onOpenChange={(open) => setTypeDialog((d) => ({ ...d, open }))}
          initial={typeDialog.initial}
          onSaved={() => void refresh()}
        />
      ) : null}
      {fieldDialog?.open ? (
        <FieldDialog
          key={fieldDialog.initial.id ?? `${fieldDialog.typeId}-new`}
          open={fieldDialog.open}
          onOpenChange={(open) => setFieldDialog((d) => (d ? { ...d, open } : d))}
          typeId={fieldDialog.typeId}
          initial={fieldDialog.initial}
          onSaved={() => void refresh()}
        />
      ) : null}
    </div>
  );
}
