import { useCallback, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, CheckCheck, Inbox } from 'lucide-react';
import { listMyNotifications, markNotificationRead } from '@/lib/api';
import { NOTIFICATION_TEMPLATE_LABELS } from '@/lib/format';
import type { Tables } from '@/lib/types';
import { cn, formatRelative } from '@/lib/utils';
import { useClickOutside } from '@/hooks/useRealtime';
import { Button } from '@/components/ui/button';

export function notificationSummary(n: Tables<'notification_outbox'>) {
  const payload = (n.payload ?? {}) as Record<string, any>;
  const parts: string[] = [];
  if (payload.title) parts.push(`“${payload.title}”`);
  if (payload.student_name) parts.push(`by ${payload.student_name}`);
  if (payload.category) parts.push(`(${payload.category})`);
  return parts.join(' ');
}

export function NotificationBell() {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const ref = useClickOutside<HTMLDivElement>(close);
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const { data: notifications = [] } = useQuery({
    queryKey: ['notifications', 'mine'],
    queryFn: listMyNotifications,
    refetchInterval: 60_000,
  });

  const markRead = useMutation({
    mutationFn: markNotificationRead,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
  });

  const unread = notifications.filter((n) => !n.is_read && n.status !== 'cancelled');
  const recent = notifications.slice(0, 8);

  const openNotification = (n: Tables<'notification_outbox'>) => {
    if (!n.is_read) markRead.mutate(n.id);
    setOpen(false);
    if (n.request_id) navigate(`/requests/${n.request_id}`);
    else navigate('/notifications');
  };

  const markAllRead = () => {
    unread.forEach((n) => markRead.mutate(n.id));
  };

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="relative flex size-9 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800"
        aria-label={`Notifications${unread.length ? ` (${unread.length} unread)` : ''}`}
        aria-expanded={open}
      >
        <Bell className="size-5" />
        {unread.length > 0 ? (
          <span className="absolute right-1 top-1 flex min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-semibold leading-4 text-white">
            {unread.length > 9 ? '9+' : unread.length}
          </span>
        ) : null}
      </button>

      {open ? (
        <div className="absolute right-0 z-50 mt-2 w-[22rem] max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-[var(--shadow-pop)]">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <p className="text-sm font-semibold text-slate-900">Notifications</p>
            {unread.length > 0 ? (
              <button type="button" onClick={markAllRead} className="inline-flex items-center gap-1 text-xs font-medium text-brand-600 hover:text-brand-700">
                <CheckCheck className="size-3.5" /> Mark all read
              </button>
            ) : null}
          </div>
          <div className="scrollbar-thin max-h-96 overflow-y-auto">
            {recent.length === 0 ? (
              <div className="flex flex-col items-center gap-2 px-4 py-10 text-center text-sm text-slate-500">
                <Inbox className="size-6 text-slate-300" />
                You have no notifications yet.
              </div>
            ) : (
              <ul className="divide-y divide-slate-100">
                {recent.map((n) => (
                  <li key={n.id}>
                    <button
                      type="button"
                      onClick={() => openNotification(n)}
                      className={cn(
                        'flex w-full flex-col gap-0.5 px-4 py-3 text-left transition-colors hover:bg-slate-50',
                        !n.is_read && 'bg-brand-50/50',
                      )}
                    >
                      <span className="flex items-start justify-between gap-2">
                        <span className={cn('text-sm leading-snug', n.is_read ? 'text-slate-700' : 'font-medium text-slate-900')}>
                          {NOTIFICATION_TEMPLATE_LABELS[n.template] ?? n.template}
                        </span>
                        {!n.is_read ? <span className="mt-1.5 size-2 shrink-0 rounded-full bg-brand-500" aria-label="Unread" /> : null}
                      </span>
                      <span className="text-xs text-slate-500">{notificationSummary(n) || 'Open to view details'}</span>
                      <span className="text-[11px] text-slate-400">{formatRelative(n.created_at)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="border-t border-slate-100 p-2">
            <Button asChild variant="ghost" size="sm" className="w-full">
              <Link to="/notifications" onClick={() => setOpen(false)}>
                View all notifications
              </Link>
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
