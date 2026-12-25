import { describe, expect, it, vi } from 'vitest';
import {
  processDeletionBatch,
  type ClaimedDeletionJob,
  type DeletionProcessorDeps,
} from '../../supabase/functions/_shared/deletion-processor.ts';

function job(id: string, path = `stu/req/${id}.png`): ClaimedDeletionJob {
  return {
    id,
    evidence_id: `ev-${id}`,
    request_id: 'req-1',
    storage_path: path,
    reason: 'student_removed',
    attempts: 0,
  };
}

function makeDeps(jobs: ClaimedDeletionJob[]) {
  const calls = {
    claim: vi.fn(async (_limit: number) => jobs),
    removeObject: vi.fn(async (_path: string) => undefined),
    complete: vi.fn(async (_jobId: string) => undefined),
    fail: vi.fn(async (_jobId: string, _error: string) => undefined),
  };
  const deps: DeletionProcessorDeps = { limit: 10, ...calls };
  return { deps, calls };
}

describe('processDeletionBatch', () => {
  it('removes objects and completes every job', async () => {
    const { deps, calls } = makeDeps([job('a'), job('b')]);
    const result = await processDeletionBatch(deps);
    expect(result).toEqual({
      processed: 2,
      completed: 2,
      failed: 0,
      results: [
        { job_id: 'a', outcome: 'completed' },
        { job_id: 'b', outcome: 'completed' },
      ],
    });
    expect(calls.claim).toHaveBeenCalledWith(10);
    expect(calls.removeObject).toHaveBeenCalledWith('stu/req/a.png');
    expect(calls.complete).toHaveBeenCalledWith('a');
    expect(calls.complete).toHaveBeenCalledWith('b');
    expect(calls.fail).not.toHaveBeenCalled();
  });

  it('records a failure and continues with the remaining jobs when storage removal fails', async () => {
    const { deps, calls } = makeDeps([job('a'), job('b')]);
    calls.removeObject.mockImplementation(async (path: string) => {
      if (path.endsWith('a.png')) throw new Error('storage unavailable');
    });
    const result = await processDeletionBatch(deps);
    expect(result.processed).toBe(2);
    expect(result.completed).toBe(1);
    expect(result.failed).toBe(1);
    expect(result.results[0]).toEqual({ job_id: 'a', outcome: 'failed', error: 'storage unavailable' });
    expect(result.results[1]).toEqual({ job_id: 'b', outcome: 'completed' });
    expect(calls.fail).toHaveBeenCalledWith('a', 'storage unavailable');
    expect(calls.complete).toHaveBeenCalledWith('b');
    expect(calls.complete).not.toHaveBeenCalledWith('a');
  });

  it('treats a missing object as success when removeObject resolves', async () => {
    const { deps, calls } = makeDeps([job('missing')]);
    calls.removeObject.mockResolvedValue(undefined);
    const result = await processDeletionBatch(deps);
    expect(result.completed).toBe(1);
    expect(calls.complete).toHaveBeenCalledWith('missing');
  });

  it('counts a completion RPC failure as failed without calling fail', async () => {
    const { deps, calls } = makeDeps([job('a')]);
    calls.complete.mockRejectedValue(new Error('rpc timeout'));
    const result = await processDeletionBatch(deps);
    expect(result.completed).toBe(0);
    expect(result.failed).toBe(1);
    expect(result.results[0].error).toBe('rpc timeout');
    expect(calls.fail).not.toHaveBeenCalled();
  });

  it('does not crash the batch if the fail RPC itself throws', async () => {
    const { deps, calls } = makeDeps([job('a'), job('b')]);
    calls.removeObject.mockImplementation(async (path: string) => {
      if (path.endsWith('a.png')) throw new Error('boom');
    });
    calls.fail.mockRejectedValue(new Error('fail rpc down'));
    const result = await processDeletionBatch(deps);
    expect(result.processed).toBe(2);
    expect(result.completed).toBe(1);
    expect(result.failed).toBe(1);
  });

  it('returns an empty summary when no jobs are due', async () => {
    const { deps, calls } = makeDeps([]);
    const result = await processDeletionBatch(deps);
    expect(result).toEqual({ processed: 0, completed: 0, failed: 0, results: [] });
    expect(calls.removeObject).not.toHaveBeenCalled();
  });
});
