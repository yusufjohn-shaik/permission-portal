import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, ShieldAlert, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { adminOverrideRequest, decideRequest, type RequestDetail } from '@/lib/api';
import { errorMessage } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Checkbox, Field, Textarea } from '@/components/ui/form';
import { Alert } from '@/components/ui/misc';

export function ReviewActionDialog({
  request,
  open,
  onOpenChange,
  mode = 'decide',
}: {
  request: RequestDetail;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode?: 'decide' | 'override';
}) {
  const queryClient = useQueryClient();
  const [decision, setDecision] = useState<'approved' | 'rejected'>('approved');
  const [remarks, setRemarks] = useState('');
  const [overrideReason, setOverrideReason] = useState('');
  const [confirmOverride, setConfirmOverride] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isOverride = mode === 'override';
  const remarksRequired = decision === 'rejected';
  const stage =
    request.status === 'awaiting_dy_hod' ? 'Deputy HoD' : request.status === 'awaiting_coordinator' ? 'Coordinator' : '';

  const reset = () => {
    setDecision('approved');
    setRemarks('');
    setOverrideReason('');
    setConfirmOverride(false);
    setError(null);
  };

  const closes = (next: boolean) => {
    if (!next) reset();
    onOpenChange(next);
  };

  const submit = async () => {
    setError(null);
    if (remarksRequired && remarks.trim().length < 3) {
      setError('Rejection remarks are mandatory. Explain the reason in at least 3 characters.');
      return;
    }
    if (isOverride) {
      if (overrideReason.trim().length < 5) {
        setError('Enter an override reason of at least 5 characters.');
        return;
      }
      if (!confirmOverride) {
        setError('Tick the confirmation box to proceed with the administrative override.');
        return;
      }
    }
    setSubmitting(true);
    try {
      if (isOverride) {
        await adminOverrideRequest(request.id, decision, overrideReason.trim(), remarks.trim() || null);
      } else {
        await decideRequest(request.id, decision, remarks.trim() || null);
      }
      toast.success(isOverride ? `Request ${decision} by administrative override` : `Request ${decision}`);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['request', request.id] }),
        queryClient.invalidateQueries({ queryKey: ['requests'] }),
        queryClient.invalidateQueries({ queryKey: ['review-queue'] }),
        queryClient.invalidateQueries({ queryKey: ['admin-stats'] }),
      ]);
      reset();
      onOpenChange(false);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={closes}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {isOverride ? <ShieldAlert className="size-4 text-amber-600" /> : null}
            {isOverride ? 'Administrative override' : `${stage} decision`}
          </DialogTitle>
          <DialogDescription>
            {isOverride
              ? 'Use this only when the normal workflow cannot proceed, for example a reviewer is unavailable. The override, its reason and your identity are recorded in the audit trail.'
              : `Record your decision for “${request.title}”. The student is notified and the next stage starts automatically when required.`}
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-4">
          {error ? <Alert tone="error">{error}</Alert> : null}

          <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Decision">
            <button
              type="button"
              role="radio"
              aria-checked={decision === 'approved'}
              onClick={() => setDecision('approved')}
              className={`flex items-center gap-2 rounded-lg border p-3 text-left text-sm font-medium transition-colors ${
                decision === 'approved' ? 'border-emerald-500 bg-emerald-50 text-emerald-800 ring-1 ring-emerald-500' : 'border-slate-200 hover:bg-slate-50'
              }`}
            >
              <CheckCircle2 className="size-4 shrink-0" /> Approve
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={decision === 'rejected'}
              onClick={() => setDecision('rejected')}
              className={`flex items-center gap-2 rounded-lg border p-3 text-left text-sm font-medium transition-colors ${
                decision === 'rejected' ? 'border-rose-500 bg-rose-50 text-rose-800 ring-1 ring-rose-500' : 'border-slate-200 hover:bg-slate-50'
              }`}
            >
              <XCircle className="size-4 shrink-0" /> Reject
            </button>
          </div>

          {decision === 'rejected' && !isOverride ? (
            <Alert tone="warning">Rejecting ends the workflow at this stage. Evidence follows the retention policy before deletion.</Alert>
          ) : null}

          {isOverride ? (
            <>
              <Field label="Override reason" htmlFor="override-reason" required hint="Why is the normal workflow being overridden?">
                <Textarea
                  id="override-reason"
                  rows={3}
                  value={overrideReason}
                  onChange={(e) => setOverrideReason(e.target.value)}
                  placeholder="e.g. Coordinator on leave; verified documents manually with the department office."
                />
              </Field>
              <label className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-relaxed text-amber-900">
                <Checkbox checked={confirmOverride} onChange={(e) => setConfirmOverride(e.target.checked)} className="mt-0.5" />
                <span>
                  I confirm this decision bypasses the remaining approval stages and will be recorded as an override by a Super Admin.
                </span>
              </label>
            </>
          ) : null}

          <Field
            label={remarksRequired ? 'Rejection remarks' : 'Remarks'}
            htmlFor="decision-remarks"
            required={remarksRequired}
            hint={remarksRequired ? 'Mandatory — shown to the student.' : 'Optional note for the student and audit trail.'}
          >
            <Textarea
              id="decision-remarks"
              rows={4}
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder={remarksRequired ? 'Explain what is missing or why the request cannot be approved…' : 'Optional remarks…'}
              maxLength={2000}
            />
          </Field>
        </DialogBody>
        <DialogFooter>
          <Button variant="outline" onClick={() => closes(false)} disabled={submitting}>
            Cancel
          </Button>
          <Button
            variant={decision === 'rejected' ? 'destructive' : 'success'}
            onClick={() => void submit()}
            loading={submitting}
          >
            {decision === 'approved' ? <CheckCircle2 /> : <XCircle />}
            {isOverride ? `Override: ${decision === 'approved' ? 'approve' : 'reject'}` : decision === 'approved' ? 'Approve request' : 'Reject request'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
