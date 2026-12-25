import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';

/**
 * Subscribe to the workflow tables so that lists refresh when a reviewer,
 * student or worker changes something. RLS still applies to realtime events;
 * if realtime is not enabled on the project this is a harmless no-op.
 */
export function useRealtimeInvalidation() {
  const queryClient = useQueryClient();

  useEffect(() => {
    const invalidate = (keys: string[]) => {
      for (const key of keys) void queryClient.invalidateQueries({ queryKey: [key] });
    };
    const channel = supabase
      .channel('permission-portal-workflow')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'permission_requests' }, () =>
        invalidate(['requests', 'request', 'review-queue', 'faculty-visibility', 'admin-stats']),
      )
      .on('postgres_changes', { event: '*', schema: 'public', table: 'approval_steps' }, () =>
        invalidate(['requests', 'request', 'review-queue']),
      )
      .on('postgres_changes', { event: '*', schema: 'public', table: 'request_evidence' }, () =>
        invalidate(['requests', 'request', 'faculty-visibility']),
      )
      .on('postgres_changes', { event: '*', schema: 'public', table: 'evidence_reviews' }, () =>
        invalidate(['request', 'requests']),
      )
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notification_outbox' }, () =>
        invalidate(['notifications', 'admin-notifications', 'admin-stats']),
      )
      .on('postgres_changes', { event: '*', schema: 'public', table: 'permission_attendance_records' }, () =>
        invalidate(['faculty-visibility', 'request', 'admin-attendance']),
      )
      .on('postgres_changes', { event: '*', schema: 'public', table: 'evidence_deletion_jobs' }, () =>
        invalidate(['admin-evidence-jobs', 'request', 'admin-stats']),
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [queryClient]);
}

export function useClickOutside<T extends HTMLElement>(onOutside: () => void) {
  const ref = useRef<T | null>(null);
  useEffect(() => {
    const handler = (event: MouseEvent | TouchEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) onOutside();
    };
    const keyHandler = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onOutside();
    };
    document.addEventListener('mousedown', handler);
    document.addEventListener('touchstart', handler);
    document.addEventListener('keydown', keyHandler);
    return () => {
      document.removeEventListener('mousedown', handler);
      document.removeEventListener('touchstart', handler);
      document.removeEventListener('keydown', keyHandler);
    };
  }, [onOutside]);
  return ref;
}
