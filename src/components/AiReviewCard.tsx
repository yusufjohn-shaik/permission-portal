import { Bot, TriangleAlert } from 'lucide-react';
import type { Tables } from '@/lib/types';
import { titleCase } from '@/lib/utils';
import { AiStatusBadge } from '@/components/StatusBadges';

function KeyValues({ data }: { data: unknown }) {
  if (data === null || data === undefined) return null;
  if (Array.isArray(data)) {
    const items = data.filter((x) => x !== null && x !== undefined && x !== '');
    if (items.length === 0) return null;
    return (
      <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs text-slate-600">
        {items.map((item, i) => (
          <li key={i} className="break-words">
            {typeof item === 'object' ? JSON.stringify(item) : String(item)}
          </li>
        ))}
      </ul>
    );
  }
  if (typeof data === 'object') {
    const entries = Object.entries(data as Record<string, unknown>).filter(([, v]) => v !== null && v !== undefined && v !== '' && v !== false);
    if (entries.length === 0) return null;
    return (
      <dl className="mt-1 space-y-1 text-xs">
        {entries.map(([k, v]) => (
          <div key={k} className="grid grid-cols-[9rem_1fr] gap-2">
            <dt className="text-slate-500">{titleCase(k)}</dt>
            <dd className="break-words text-slate-700">
              {typeof v === 'object' ? JSON.stringify(v) : typeof v === 'boolean' ? (v ? 'Yes' : 'No') : String(v)}
            </dd>
          </div>
        ))}
      </dl>
    );
  }
  return <p className="mt-1 text-xs text-slate-600">{String(data)}</p>;
}

export function AiReviewCard({ review }: { review: Tables<'evidence_reviews'> }) {
  const suspicious = Array.isArray(review.suspicious_signals) ? (review.suspicious_signals as unknown[]) : [];
  const matches = review.field_matches;
  const mismatches = review.field_mismatches;
  const inconclusive = review.inconclusive_fields;
  const extracted = review.extracted_details;
  const hasStructured =
    (Array.isArray(extracted) ? extracted.length > 0 : extracted && typeof extracted === 'object' && Object.keys(extracted as object).length > 0) ||
    (Array.isArray(mismatches) ? mismatches.length > 0 : mismatches && Object.keys(mismatches as object).length > 0) ||
    (Array.isArray(matches) ? matches.length > 0 : matches && Object.keys(matches as object).length > 0) ||
    (Array.isArray(inconclusive) ? inconclusive.length > 0 : inconclusive && Object.keys(inconclusive as object).length > 0);

  return (
    <div className="mt-2 rounded-lg border border-slate-200 bg-slate-50/70 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-600">
          <Bot className="size-3.5" /> Automated evidence pre-check
        </p>
        <AiStatusBadge status={review.status} />
      </div>

      {review.summary ? <p className="mt-2 text-sm leading-relaxed text-slate-700">{review.summary}</p> : null}

      {review.status === 'failed' && review.error_message ? (
        <p className="mt-2 rounded border border-rose-200 bg-rose-50 px-2 py-1.5 text-xs text-rose-800">{review.error_message}</p>
      ) : null}

      {review.manual_review_recommended ? (
        <p className="mt-2 inline-flex items-start gap-1.5 rounded-md border border-amber-200 bg-amber-50 px-2 py-1.5 text-xs text-amber-900">
          <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
          Manual review recommended. The pre-check could not fully verify this document.
        </p>
      ) : null}

      {suspicious.length > 0 ? (
        <div className="mt-2">
          <p className="text-xs font-semibold text-rose-700">Signals worth checking</p>
          <KeyValues data={suspicious} />
        </div>
      ) : null}

      {hasStructured ? (
        <details className="mt-2 text-xs">
          <summary className="cursor-pointer select-none font-medium text-slate-600 hover:text-slate-900">Extracted details & field comparison</summary>
          <div className="mt-2 space-y-2">
            <div>
              <p className="font-semibold text-slate-600">Extracted details</p>
              <KeyValues data={extracted} />
            </div>
            <div>
              <p className="font-semibold text-emerald-700">Fields consistent with the request</p>
              <KeyValues data={matches} />
            </div>
            <div>
              <p className="font-semibold text-rose-700">Fields that differ from the request</p>
              <KeyValues data={mismatches} />
            </div>
            <div>
              <p className="font-semibold text-amber-700">Fields that could not be verified</p>
              <KeyValues data={inconclusive} />
            </div>
          </div>
        </details>
      ) : null}

      <p className="mt-2 border-t border-slate-200 pt-2 text-[11px] leading-relaxed text-slate-400">
        Automated pre-check by {review.provider}
        {review.model ? ` (${review.model})` : ''} is advisory only. It is not a determination of authenticity or forgery — reviewers make the decision.
      </p>
    </div>
  );
}
