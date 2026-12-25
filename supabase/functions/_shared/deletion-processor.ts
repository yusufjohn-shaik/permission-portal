// Evidence deletion worker core (pure orchestration; storage/DB injected).

import { errorText } from './http.ts';

export interface ClaimedDeletionJob {
  id: string;
  evidence_id: string;
  request_id: string;
  storage_path: string;
  reason: string;
  attempts: number;
}

export interface DeletionJobResult {
  job_id: string;
  outcome: 'completed' | 'failed';
  error?: string;
}

export interface DeletionBatchResult {
  processed: number;
  completed: number;
  failed: number;
  results: DeletionJobResult[];
}

export interface DeletionProcessorDeps {
  limit: number;
  claim(limit: number): Promise<ClaimedDeletionJob[]>;
  /** Resolves when the object is gone (including when it never existed); throws on failure. */
  removeObject(storagePath: string): Promise<void>;
  complete(jobId: string): Promise<unknown>;
  fail(jobId: string, error: string): Promise<unknown>;
  text?: (error: unknown) => string;
}

export async function processDeletionBatch(deps: DeletionProcessorDeps): Promise<DeletionBatchResult> {
  const toText = deps.text ?? errorText;
  const jobs = await deps.claim(deps.limit);
  const result: DeletionBatchResult = { processed: jobs.length, completed: 0, failed: 0, results: [] };

  for (const job of jobs) {
    try {
      await deps.removeObject(job.storage_path);
    } catch (error) {
      const message = toText(error).slice(0, 500);
      result.failed += 1;
      result.results.push({ job_id: job.id, outcome: 'failed', error: message });
      try {
        await deps.fail(job.id, message);
      } catch {
        // The job lock expires after 15 minutes and it will be reclaimed for retry.
      }
      continue;
    }

    try {
      await deps.complete(job.id);
      result.completed += 1;
      result.results.push({ job_id: job.id, outcome: 'completed' });
    } catch (error) {
      const message = toText(error).slice(0, 500);
      result.failed += 1;
      result.results.push({ job_id: job.id, outcome: 'failed', error: message });
    }
  }

  return result;
}
