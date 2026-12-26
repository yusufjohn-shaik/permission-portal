import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ArrowLeft, Clock, Info, Save, Send, ShieldAlert, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { fetchCategories, getRequestDetail, saveDraft, submitRequest, updateRequest, type Category } from '@/lib/api';
import { usePublicSettingsQuery } from '@/hooks/useSettings';
import {
  isoToZonedInput,
  isValidHttpUrl,
  normalizeHttpUrl,
  titleCase,
  zonedInputToIso,
} from '@/lib/utils';
import { ATTENDANCE_TREATMENT_DESCRIPTIONS, ATTENDANCE_TREATMENT_LABELS, ALLOWED_ATTENDANCE_OUTCOMES } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox, Field, Input, Select, Textarea } from '@/components/ui/form';
import { Alert, PageHeader, PageLoader } from '@/components/ui/misc';
import { Badge } from '@/components/ui/badge';
import { RequestStatusBadge } from '@/components/StatusBadges';

const optionalText = (max: number, label: string) => z.string().max(max, `${label} must be ${max} characters or fewer.`);

const schema = z
  .object({
    permission_type_id: z.string().min(1, 'Choose a permission category.'),
    title: z
      .string()
      .trim()
      .min(3, 'Title must be at least 3 characters.')
      .max(150, 'Title must be 150 characters or fewer.'),
    reason: z
      .string()
      .trim()
      .min(10, 'Describe the reason in at least 10 characters.')
      .max(3000, 'Reason must be 3000 characters or fewer.'),
    organizer: optionalText(200, 'Organizer'),
    event_name: optionalText(200, 'Event name'),
    event_url: z
      .string()
      .max(500, 'Event URL must be 500 characters or fewer.')
      .refine((v) => !v.trim() || /^https?:\/\/[^\s]+$/i.test(v.trim()), 'Event URL must start with http:// or https://'),
    venue: optionalText(200, 'Venue'),
    event_start_date: z.string(),
    event_end_date: z.string(),
    permission_start: z.string().min(1, 'Permission start date & time is required.'),
    permission_end: z.string().min(1, 'Permission end date & time is required.'),
    custom_fields: z.record(z.string(), z.union([z.string(), z.boolean()])),
  })
  .superRefine((values, ctx) => {
    let start: number;
    let end: number;
    try {
      start = new Date(zonedInputToIso(values.permission_start)).getTime();
      end = new Date(zonedInputToIso(values.permission_end)).getTime();
    } catch {
      ctx.addIssue({ code: 'custom', path: ['permission_start'], message: 'Enter valid start and end date-times.' });
      return;
    }
    if (end <= start) {
      ctx.addIssue({ code: 'custom', path: ['permission_end'], message: 'Permission end must be after permission start.' });
    }
    if (values.event_start_date && values.event_end_date && values.event_end_date < values.event_start_date) {
      ctx.addIssue({ code: 'custom', path: ['event_end_date'], message: 'Event end date cannot be before the event start date.' });
    }
  });

type FormValues = z.infer<typeof schema>;

const EMPTY_VALUES: FormValues = {
  permission_type_id: '',
  title: '',
  reason: '',
  organizer: '',
  event_name: '',
  event_url: '',
  venue: '',
  event_start_date: '',
  event_end_date: '',
  permission_start: '',
  permission_end: '',
  custom_fields: {},
};

function normalizeCustomFields(raw: unknown): Record<string, string | boolean> {
  const out: Record<string, string | boolean> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (v === null || v === undefined) continue;
    out[k] = typeof v === 'boolean' ? v : String(v);
  }
  return out;
}

function categorySummary(category: Category | undefined, durationHours: number | null) {
  if (!category) return null;
  const policy = category.policy;
  const threshold = Number(policy?.dy_hod_threshold_hours ?? 0);
  const needsDyHod = Boolean(policy?.escalation_enabled) && durationHours !== null && durationHours > threshold;
  return { policy, threshold, needsDyHod };
}

export function RequestFormPage({ mode }: { mode: 'new' | 'edit' }) {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const settingsQuery = usePublicSettingsQuery();
  const settings = settingsQuery.data;
  const tz = settings?.collegeTimezone ?? 'Asia/Kolkata';

  const [savingAction, setSavingAction] = useState<'draft' | 'submit' | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const initializedRef = useRef(false);

  const categoriesQuery = useQuery({
    queryKey: ['categories', mode === 'new' ? 'active' : 'all'],
    queryFn: () => fetchCategories(mode === 'new'),
  });
  const detailQuery = useQuery({
    queryKey: ['request', id],
    queryFn: () => getRequestDetail(id!),
    enabled: mode === 'edit' && Boolean(id),
  });

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    getValues,
    trigger,
    formState: { errors, isDirty },
  } = useForm<FormValues>({
    defaultValues: EMPTY_VALUES,
    resolver: zodResolver(schema) as any,
  });

  const detail = detailQuery.data;
  const categories = useMemo(() => categoriesQuery.data ?? [], [categoriesQuery.data]);
  const editable = mode === 'new' || (detail && (detail.status === 'draft' || detail.status === 'awaiting_coordinator'));

  // Wait for settings before converting timezone-dependent fields in edit mode.
  useEffect(() => {
    if (mode !== 'edit' || !detail || !settings || initializedRef.current) return;
    initializedRef.current = true;
    reset({
      permission_type_id: detail.permission_type_id,
      title: detail.title,
      reason: detail.reason,
      organizer: detail.organizer ?? '',
      event_name: detail.event_name ?? '',
      event_url: detail.event_url ?? '',
      venue: detail.venue ?? '',
      event_start_date: detail.event_start_date ?? '',
      event_end_date: detail.event_end_date ?? '',
      permission_start: isoToZonedInput(detail.permission_start, tz),
      permission_end: isoToZonedInput(detail.permission_end, tz),
      custom_fields: normalizeCustomFields(detail.custom_fields),
    });
  }, [mode, detail, settings, tz, reset]);

  const values = watch();
  const selectedCategory = categories.find((c) => c.id === values.permission_type_id);

  const durationHours = useMemo(() => {
    if (!values.permission_start || !values.permission_end) return null;
    try {
      const start = new Date(zonedInputToIso(values.permission_start, tz)).getTime();
      const end = new Date(zonedInputToIso(values.permission_end, tz)).getTime();
      if (!(end > start)) return null;
      return Math.round(((end - start) / 3_600_000) * 100) / 100;
    } catch {
      return null;
    }
  }, [values.permission_start, values.permission_end, tz]);

  const summary = categorySummary(selectedCategory, durationHours);

  if (mode === 'edit' && (detailQuery.isLoading || settingsQuery.isLoading || categoriesQuery.isLoading)) {
    return <PageLoader label="Loading request…" />;
  }
  if (mode === 'edit' && detailQuery.isError) {
    return (
      <div className="space-y-4">
        <Alert tone="error" title="Request could not be loaded">
          {(detailQuery.error as Error).message}
        </Alert>
        <Button asChild variant="outline">
          <Link to="/student/requests">
            <ArrowLeft /> Back to my requests
          </Link>
        </Button>
      </div>
    );
  }

  const buildPayload = (): { payload: Record<string, unknown>; validationError: string | null } => {
    const v = getValues();
    const custom: Record<string, string | boolean> = {};
    let validationError: string | null = null;
    for (const [key, val] of Object.entries(v.custom_fields ?? {})) {
      const field = selectedCategory?.fields.find((f) => f.field_key === key);
      if (typeof val === 'boolean') {
        // unchecked checkboxes are omitted unless explicitly defined as required
        if (val || field) custom[key] = val;
      } else if (typeof val === 'string' && val.trim() !== '') {
        let text = val.trim();
        if (field?.field_type === 'url') {
          text = normalizeHttpUrl(text);
          if (!isValidHttpUrl(text)) {
            validationError =
              validationError ?? `${field.label} must be a valid http(s) URL (for example https://example.com).`;
          }
        } else if (
          field?.field_type === 'email' &&
          !/^[^@\s]+@[^@\s]+\.[^@\s]+$/i.test(text)
        ) {
          validationError = validationError ?? `${field.label} must be a valid email address.`;
        }
        custom[key] = text;
      }
    }
    return {
      payload: {
        permission_type_id: v.permission_type_id,
        title: v.title.trim(),
        reason: v.reason.trim(),
        organizer: v.organizer.trim() || null,
        event_name: v.event_name.trim() || null,
        event_url: v.event_url.trim() || null,
        venue: v.venue.trim() || null,
        event_start_date: v.event_start_date || null,
        event_end_date: v.event_end_date || null,
        permission_start: zonedInputToIso(v.permission_start, tz),
        permission_end: zonedInputToIso(v.permission_end, tz),
        custom_fields: custom,
      },
      validationError,
    };
  };

  const save = async (action: 'draft' | 'submit') => {
    setServerError(null);
    if (!editable) return;
    const v = getValues();
    if (!v.permission_type_id) {
      setServerError('Choose a permission category first.');
      return;
    }
    if (action === 'submit') {
      const valid = await trigger();
      if (!valid) {
        setServerError('Please fix the highlighted fields before submitting.');
        return;
      }
    } else {
      // Drafts may be incomplete, but the server still needs a title, reason and permission window.
      if (!v.title.trim() || !v.reason.trim()) {
        setServerError('Add a title and a short reason before saving a draft.');
        return;
      }
      if (!v.permission_start || !v.permission_end) {
        setServerError('Set the permission start and end date-times before saving a draft.');
        return;
      }
      try {
        zonedInputToIso(v.permission_start, tz);
        zonedInputToIso(v.permission_end, tz);
      } catch {
        setServerError('Enter valid permission start and end date-times.');
        return;
      }
      if (v.permission_end <= v.permission_start) {
        setServerError('Permission end must be after permission start.');
        return;
      }
    }
    const { payload, validationError } = buildPayload();
    if (validationError) {
      setServerError(validationError);
      toast.error(validationError);
      return;
    }
    setSavingAction(action);
    try {
      let savedId = id;
      if (mode === 'edit' && id) {
        const saved = await updateRequest(id, payload);
        savedId = saved.id;
      } else {
        const saved = await saveDraft(payload);
        savedId = saved.id;
      }
      if (action === 'submit') {
        if (detail?.status === 'awaiting_coordinator') {
          toast.success('Changes saved');
        } else {
          await submitRequest(savedId!);
          toast.success('Request submitted for coordinator review');
        }
      } else {
        toast.success('Draft saved');
      }
      await queryClient.invalidateQueries({ queryKey: ['requests'] });
      await queryClient.invalidateQueries({ queryKey: ['request', savedId] });
      navigate(`/requests/${savedId}`);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not save the request.';
      setServerError(message);
      toast.error(message);
    } finally {
      setSavingAction(null);
    }
  };

  const chooseCategory = (categoryId: string) => {
    const previous = getValues('permission_type_id');
    setValue('permission_type_id', categoryId, { shouldValidate: true, shouldDirty: true });
    if (mode === 'new' && previous !== categoryId) {
      setValue('custom_fields', {}, { shouldDirty: true });
    }
  };

  const backLink = mode === 'edit' && id ? `/requests/${id}` : '/student/requests';
  const customValues = values.custom_fields ?? {};

  return (
    <div className="space-y-5">
      <PageHeader
        title={mode === 'new' ? 'New permission request' : `Edit request${detail?.title ? ` — ${detail.title}` : ''}`}
        description={
          mode === 'new'
            ? 'Choose a category, complete the details and attach supporting documents. You can save a draft and finish later.'
            : detail?.status === 'awaiting_coordinator'
              ? 'This request is still awaiting the coordinator and no reviewer has acted yet, so you may update it.'
              : 'Update your draft before submitting it for review.'
        }
        actions={
          <Button asChild variant="outline">
            <Link to={backLink}>
              <ArrowLeft /> Back
            </Link>
          </Button>
        }
      />

      {mode === 'edit' && detail && !editable ? (
        <div className="space-y-4">
          <Alert tone="warning" title="This request can no longer be edited">
            Requests can only be edited while in draft, or while awaiting the coordinator before any reviewer has acted. Current status:{' '}
            <RequestStatusBadge status={detail.status} />
          </Alert>
          <Button asChild>
            <Link to={`/requests/${detail.id}`}>View request</Link>
          </Button>
        </div>
      ) : null}

      {categoriesQuery.isError ? (
        <Alert tone="error">Could not load permission categories: {(categoriesQuery.error as Error).message}</Alert>
      ) : null}

      {editable ? (
        <form
          className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]"
          onSubmit={handleSubmit(
            () => void save('submit'),
            () => setServerError('Please fix the highlighted fields before submitting.'),
          )}
          noValidate
        >
          <div className="space-y-5">
            {serverError ? <Alert tone="error">{serverError}</Alert> : null}

            {/* Category */}
            <Card>
              <CardHeader>
                <CardTitle>1. Permission category</CardTitle>
                <CardDescription>Categories, their fields and approval rules are configured by your college.</CardDescription>
              </CardHeader>
              <CardContent>
                <input type="hidden" {...register('permission_type_id')} />
                {categoriesQuery.isLoading ? (
                  <PageLoader label="Loading categories…" />
                ) : (
                  <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Permission category">
                    {categories.map((c) => {
                      const active = values.permission_type_id === c.id;
                      return (
                        <button
                          key={c.id}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          disabled={mode === 'edit' && detail?.status !== 'draft'}
                          onClick={() => chooseCategory(c.id)}
                          className={`rounded-xl border p-3 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                            active ? 'border-brand-500 bg-brand-50 ring-1 ring-brand-500' : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-medium text-slate-900">{c.name}</span>
                            {!c.is_active ? <Badge tone="slate">Inactive</Badge> : null}
                          </div>
                          {c.description ? <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-slate-500">{c.description}</p> : null}
                          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                            {c.requires_evidence ? (
                              <span className="inline-flex items-center gap-1">
                                <Upload className="size-3" /> Evidence required (max {c.max_evidence_files})
                              </span>
                            ) : (
                              <span>Evidence optional (max {c.max_evidence_files})</span>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
                {errors.permission_type_id ? <p className="mt-2 text-xs font-medium text-rose-600">{errors.permission_type_id.message}</p> : null}
              </CardContent>
            </Card>

            {/* Details */}
            <Card>
              <CardHeader>
                <CardTitle>2. Request details</CardTitle>
                <CardDescription>The title and reason are shown to reviewers. Be specific and factual.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <Field label="Title" htmlFor="req-title" required error={errors.title?.message}>
                  <Input id="req-title" placeholder="e.g. National Hackathon 2027 — Bengaluru" maxLength={150} aria-invalid={Boolean(errors.title)} {...register('title')} />
                </Field>
                <Field
                  label="Reason"
                  htmlFor="req-reason"
                  required
                  error={errors.reason?.message}
                  hint="Explain why you need permission and how it relates to your studies or college activities."
                >
                  <Textarea
                    id="req-reason"
                    rows={5}
                    placeholder="Describe the activity, your participation and any travel involved…"
                    maxLength={3000}
                    aria-invalid={Boolean(errors.reason)}
                    {...register('reason')}
                  />
                </Field>

                <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4">
                  <p className="mb-3 text-sm font-medium text-slate-800">Permission period</p>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label="Start date & time" htmlFor="req-start" required error={errors.permission_start?.message} hint={`Time zone: ${tz}`}>
                      <Input id="req-start" type="datetime-local" aria-invalid={Boolean(errors.permission_start)} {...register('permission_start')} />
                    </Field>
                    <Field label="End date & time" htmlFor="req-end" required error={errors.permission_end?.message} hint={`Time zone: ${tz}`}>
                      <Input id="req-end" type="datetime-local" aria-invalid={Boolean(errors.permission_end)} {...register('permission_end')} />
                    </Field>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                    <Clock className="size-4 text-slate-400" />
                    {durationHours !== null ? (
                      <>
                        Duration: <strong className="font-semibold text-slate-900">{durationHours} hour{durationHours === 1 ? '' : 's'}</strong>
                      </>
                    ) : (
                      <span>Set a valid start and end to see the duration.</span>
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Event details */}
            <Card>
              <CardHeader>
                <CardTitle>3. Event or activity details</CardTitle>
                <CardDescription>Optional, but helps reviewers verify the request against your evidence.</CardDescription>
              </CardHeader>
              <CardContent className="grid gap-4 sm:grid-cols-2">
                <Field label="Event / activity name" htmlFor="req-event-name" error={errors.event_name?.message}>
                  <Input id="req-event-name" maxLength={200} placeholder="e.g. Smart India Hackathon" {...register('event_name')} />
                </Field>
                <Field label="Organizer" htmlFor="req-organizer" error={errors.organizer?.message}>
                  <Input id="req-organizer" maxLength={200} placeholder="Organisation or college club" {...register('organizer')} />
                </Field>
                <Field label="Venue / location" htmlFor="req-venue" error={errors.venue?.message}>
                  <Input id="req-venue" maxLength={200} placeholder="City or venue" {...register('venue')} />
                </Field>
                <Field label="Event website" htmlFor="req-event-url" error={errors.event_url?.message}>
                  <Input id="req-event-url" type="url" placeholder="https://" {...register('event_url')} />
                </Field>
                <Field label="Event start date" htmlFor="req-event-start" error={errors.event_start_date?.message}>
                  <Input id="req-event-start" type="date" {...register('event_start_date')} />
                </Field>
                <Field label="Event end date" htmlFor="req-event-end" error={errors.event_end_date?.message}>
                  <Input id="req-event-end" type="date" {...register('event_end_date')} />
                </Field>
              </CardContent>
            </Card>

            {/* Dynamic fields */}
            {selectedCategory && selectedCategory.fields.length > 0 ? (
              <Card>
                <CardHeader>
                  <CardTitle>4. {selectedCategory.name} details</CardTitle>
                  <CardDescription>Fields configured for this category by the college.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  {selectedCategory.fields.map((field) => {
                    const key = field.field_key;
                    const inputId = `cf-${key}`;
                    if (field.field_type === 'checkbox') {
                      return (
                        <label key={field.id} htmlFor={inputId} className="flex items-start gap-2.5 rounded-lg border border-slate-200 p-3 text-sm">
                          <Checkbox
                            id={inputId}
                            checked={customValues[key] === true}
                            onChange={(e) => setValue(`custom_fields.${key}` as any, e.target.checked, { shouldDirty: true })}
                          />
                          <span>
                            <span className="font-medium text-slate-800">{field.label}</span>
                            {field.help_text ? <span className="mt-0.5 block text-xs text-slate-500">{field.help_text}</span> : null}
                          </span>
                        </label>
                      );
                    }
                    const label = (
                      <span>
                        {field.label}
                        {field.is_required ? <span className="text-rose-500"> *</span> : null}
                      </span>
                    );
                    return (
                      <Field
                        key={field.id}
                        label={label}
                        htmlFor={inputId}
                        hint={field.help_text ?? (field.is_required ? 'Required for this category.' : undefined)}
                      >
                        {field.field_type === 'textarea' ? (
                          <Textarea id={inputId} rows={3} placeholder={field.placeholder ?? ''} {...register(`custom_fields.${key}` as any)} />
                        ) : field.field_type === 'select' ? (
                          <Select id={inputId} {...register(`custom_fields.${key}` as any)}>
                            <option value="">Select an option…</option>
                            {(Array.isArray(field.options) ? field.options : []).map((opt) => (
                              <option key={String(opt)} value={String(opt)}>
                                {titleCase(String(opt))}
                              </option>
                            ))}
                          </Select>
                        ) : (
                          <Input
                            id={inputId}
                            type={
                              field.field_type === 'number'
                                ? 'number'
                                : field.field_type === 'date'
                                  ? 'date'
                                  : field.field_type === 'url'
                                    ? 'url'
                                    : field.field_type === 'email'
                                      ? 'email'
                                      : 'text'
                            }
                            step={field.field_type === 'number' ? 'any' : undefined}
                            placeholder={field.placeholder ?? ''}
                            {...register(`custom_fields.${key}` as any)}
                          />
                        )}
                      </Field>
                    );
                  })}
                </CardContent>
              </Card>
            ) : null}

            {mode === 'new' ? (
              <Alert tone="info" title="Supporting documents next">
                After saving the draft you will be able to upload evidence on the request page. Documents are stored privately and are only visible to you,
                your reviewers and administrators.
              </Alert>
            ) : null}
          </div>

          {/* Sidebar: policy summary and actions */}
          <aside className="space-y-4 lg:sticky lg:top-20 lg:self-start">
            <Card>
              <CardHeader>
                <CardTitle>Approval policy</CardTitle>
                <CardDescription>{selectedCategory ? selectedCategory.name : 'Select a category to see its rules.'}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                {selectedCategory && summary ? (
                  <>
                    <div className="flex items-start gap-2">
                      <Info className="mt-0.5 size-4 shrink-0 text-slate-400" />
                      <p className="text-xs leading-relaxed text-slate-600">
                        {summary.policy?.escalation_enabled
                          ? `Requests longer than ${summary.threshold} hours are escalated to the Deputy HoD after coordinator approval.`
                          : 'This category is decided by the coordinator only.'}
                      </p>
                    </div>
                    {durationHours !== null ? (
                      <div
                        className={`rounded-lg border px-3 py-2 text-xs font-medium ${
                          summary.needsDyHod ? 'border-violet-200 bg-violet-50 text-violet-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                        }`}
                      >
                        {summary.needsDyHod ? 'Deputy HoD review will be required for this duration.' : 'Coordinator decision is final for this duration.'}
                      </div>
                    ) : null}
                    <div className="rounded-lg border border-slate-200 p-3">
                      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Attendance treatment</p>
                      <p className="mt-1 text-sm font-medium text-slate-800">
                        {selectedCategory.policy ? ATTENDANCE_TREATMENT_LABELS[selectedCategory.policy.attendance_treatment] : 'Notify only'}
                      </p>
                      <p className="mt-1 text-xs leading-relaxed text-slate-500">
                        {selectedCategory.policy
                          ? ATTENDANCE_TREATMENT_DESCRIPTIONS[selectedCategory.policy.attendance_treatment]
                          : ATTENDANCE_TREATMENT_DESCRIPTIONS.notify_only}
                      </p>
                      {selectedCategory.policy && ALLOWED_ATTENDANCE_OUTCOMES[selectedCategory.policy.attendance_treatment].length > 0 ? (
                        <p className="mt-1.5 text-[11px] text-slate-400">
                          Outcomes faculty can record: {ALLOWED_ATTENDANCE_OUTCOMES[selectedCategory.policy.attendance_treatment].map((o) => titleCase(o)).join(', ')}.
                        </p>
                      ) : null}
                    </div>
                    <div className="rounded-lg border border-slate-200 p-3 text-xs leading-relaxed text-slate-600">
                      <p className="font-medium text-slate-800">Evidence</p>
                      <p className="mt-1">
                        {selectedCategory.requires_evidence
                          ? 'At least one supporting document is required before submission.'
                          : 'Supporting documents are optional for this category.'}{' '}
                        Up to {selectedCategory.max_evidence_files} file{selectedCategory.max_evidence_files === 1 ? '' : 's'}.
                      </p>
                    </div>
                  </>
                ) : (
                  <p className="text-xs text-slate-500">Choose a category on the left to see the approval threshold, attendance treatment and evidence rules.</p>
                )}
              </CardContent>
              <CardFooter className="flex-col items-stretch gap-2">
                {mode === 'new' || detail?.status === 'draft' ? (
                  <Button type="button" onClick={() => void save('submit')} loading={savingAction === 'submit'} disabled={savingAction !== null}>
                    {savingAction !== 'submit' ? <Send /> : null}
                    Save & submit for review
                  </Button>
                ) : null}
                <Button type="button" variant="outline" onClick={() => void save('draft')} loading={savingAction === 'draft'} disabled={savingAction !== null}>
                  {savingAction !== 'draft' ? <Save /> : null}
                  {mode === 'edit' && detail?.status !== 'draft' ? 'Save changes' : 'Save as draft'}
                </Button>
                <Button asChild variant="ghost" type="button">
                  <Link to={backLink}>Cancel</Link>
                </Button>
                {isDirty ? <p className="text-center text-[11px] text-slate-400">You have unsaved changes.</p> : null}
              </CardFooter>
            </Card>
            {mode === 'edit' && detail ? (
              <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-500">
                <span>Current status</span>
                <RequestStatusBadge status={detail.status} />
              </div>
            ) : null}
          </aside>
          <span className="hidden">
            <ShieldAlert className="size-3" />
          </span>
        </form>
      ) : null}
    </div>
  );
}
