import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, FolderLock, RefreshCw, Search } from 'lucide-react';
import { toast } from 'sonner';
import { adminRetryEvidenceDeletion, listEvidenceJobs } from '@/lib/api';
import { DELETION_JOB_STATUS_LABELS, DELETION_REASON_LABELS } from '@/lib/format';
import type { DeletionJobStatus } from '@/lib/types';
import { errorMessage, formatDateTime, formatRelative, truncate } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/form';
import { Alert, EmptyState, PageHeader, Skeleton, StatCard, TBody, TD, TH, THead, TR, Table } from '@/components/ui/misc';
import { DeletionJobStatusBadge } from '@/components/StatusBadges';

export function AdminEvidencePage() {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<'all' | DeletionJobStatus>('all');
  const [search, setSearch] = useState('');
  const [retrying, setRetrying] = useState<string | null>(null);

  const jobsQuery = useQuery({ queryKey: ['admin-evidence-jobs'], queryFn: listEvidenceJobs });
  const jobs = useMemo(() => jobsQuery.data ?? [], [jobsQuery.data]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return jobs.filter((j) => {
      if (status !== 'all' && j.status !== status) return false;
      if (q) {
        const hay = `${j.id} ${j.evidence_id} ${j.request_id} ${j.storage_path} ${j.last_error ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [jobs, status, search]);

  const counts = useMemo(
    () => ({
      pending: jobs.filter((j) => j.status === 'pending' || j.status === 'processing').length,
      completed: jobs.filter((j) => j.status === 'completed').length,
      failed: jobs.filter((j) => j.status === 'failed').length,
      abandoned: jobs.filter((j) => j.status === 'abandoned').length,
    }),
    [jobs],
  );

  const retry = async (jobId: string) => {
    setRetrying(jobId);
    try {
      const result = await adminRetryEvidenceDeletion(jobId);
      toast.success(`Deletion job queued for retry (${String((result as any)?.status ?? 'pending')})`);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin-evidence-jobs'] }),
        queryClient.invalidateQueries({ queryKey: ['admin-stats'] }),
      ]);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setRetrying(null);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Evidence deletion"
        description="Private evidence objects are removed by a background worker: immediately after final approval, and after the retention period for rejected or withdrawn requests. Metadata and audit history are kept."
        actions={
          <Button variant="outline" onClick={() => void jobsQuery.refetch()} loading={jobsQuery.isFetching}>
            {!jobsQuery.isFetching ? <RefreshCw /> : null} Refresh
          </Button>
        }
      />

      {jobsQuery.error ? <Alert tone="error">{(jobsQuery.error as Error).message}</Alert> : null}

      {counts.failed > 0 ? (
        <Alert tone="error" title={`${counts.failed} deletion job${counts.failed === 1 ? '' : 's'} failed after maximum attempts`}>
          <span className="inline-flex items-start gap-1.5">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
            <span>
              Retry after checking the Edge Function and storage configuration. Each retry resets the attempt counter to zero; a failure notification email is
              queued to Super Admins when a job exhausts its attempts.
            </span>
          </span>
        </Alert>
      ) : null}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Queued / processing" value={counts.pending} hint="Waiting for the next worker run" icon={<FolderLock className="size-4" />} tone="amber" />
        <StatCard label="Completed" value={counts.completed} hint="Storage object removed" tone="emerald" />
        <StatCard label="Failed" value={counts.failed} hint="Needs administrator attention" icon={<AlertTriangle className="size-4" />} tone={counts.failed > 0 ? 'rose' : 'slate'} />
        <StatCard label="Abandoned uploads" value={counts.abandoned} hint="Never completed; nothing sensitive stored" tone="slate" />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Deletion jobs</CardTitle>
          <CardDescription>
            The worker runs every five minutes (when pg_cron and pg_net are available) or can be invoked manually. Missing storage objects are treated as already
            deleted.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-col gap-2 sm:flex-row">
            <div className="relative min-w-0 flex-1 sm:max-w-sm">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search job, evidence, request, path…" className="pl-8" aria-label="Search deletion jobs" />
            </div>
            <Select value={status} onChange={(e) => setStatus(e.target.value as typeof status)} className="sm:w-48" aria-label="Filter by job status">
              <option value="all">All statuses</option>
              {(Object.keys(DELETION_JOB_STATUS_LABELS) as DeletionJobStatus[]).map((s) => (
                <option key={s} value={s}>
                  {DELETION_JOB_STATUS_LABELS[s]}
                </option>
              ))}
            </Select>
          </div>

          {jobsQuery.isLoading ? (
            <div className="space-y-3">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="h-12 w-full" />
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <EmptyState
              icon={<FolderLock className="size-5" />}
              title={jobs.length === 0 ? 'No deletion jobs yet' : 'No jobs match these filters'}
              description={
                jobs.length === 0
                  ? 'Jobs appear when a request is finally approved, when a student removes a document, or when rejected/withdrawn evidence passes its retention period.'
                  : 'Try another status or clear the search.'
              }
            />
          ) : (
            <div className="-mx-5 border-t border-slate-100">
              <Table>
                <THead>
                  <TR className="hover:bg-transparent">
                    <TH>Evidence / request</TH>
                    <TH>Reason</TH>
                    <TH>Status</TH>
                    <TH>Attempts</TH>
                    <TH>Scheduled</TH>
                    <TH>Last error</TH>
                    <TH className="text-right">Action</TH>
                  </TR>
                </THead>
                <TBody>
                  {filtered.map((job) => (
                    <TR key={job.id}>
                      <TD className="max-w-[16rem]">
                        <Link to={`/requests/${job.request_id}`} className="font-mono text-[11px] font-medium text-brand-700 hover:underline">
                          Request {job.request_id.slice(0, 8)}…
                        </Link>
                        <p className="mt-0.5 break-all font-mono text-[10px] text-slate-400" title={job.storage_path}>
                          {truncate(job.storage_path, 48)}
                        </p>
                        <p className="text-[10px] text-slate-400">Evidence {job.evidence_id.slice(0, 8)}…</p>
                      </TD>
                      <TD>
                        <Badge tone="slate">{DELETION_REASON_LABELS[job.reason] ?? job.reason}</Badge>
                      </TD>
                      <TD>
                        <DeletionJobStatusBadge status={job.status} />
                      </TD>
                      <TD className="whitespace-nowrap text-xs tabular-nums">
                        {job.attempts} / {job.max_attempts}
                      </TD>
                      <TD className="whitespace-nowrap text-xs text-slate-500">
                        <span title={formatDateTime(job.run_after)}>{formatRelative(job.run_after)}</span>
                        {job.completed_at ? <span className="block text-emerald-700">Done {formatRelative(job.completed_at)}</span> : null}
                      </TD>
                      <TD className="max-w-[15rem] text-xs text-rose-700">{job.last_error ? <span title={job.last_error}>{truncate(job.last_error, 80)}</span> : <span className="text-slate-300">—</span>}</TD>
                      <TD className="text-right">
                        {job.status !== 'completed' ? (
                          <Button size="sm" variant={job.status === 'failed' ? 'default' : 'outline'} onClick={() => void retry(job.id)} loading={retrying === job.id}>
                            {retrying !== job.id ? <RefreshCw /> : null} Retry
                          </Button>
                        ) : (
                          <span className="text-xs text-slate-400">—</span>
                        )}
                      </TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      <Alert tone="info" title="What is retained">
        When a file is deleted, the stored filename is scrubbed and the evidence row records only its type, size, status and deletion time. The append-only request
        event log keeps when deletion was queued, completed or failed. Files are never publicly accessible; viewing uses short-lived signed links issued by the{' '}
        <code className="font-mono text-xs">get-evidence-url</code> function after the database approves access.
      </Alert>
    </div>
  );
}
