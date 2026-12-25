import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, CheckCheck, Inbox } from 'lucide-react';
import { listMyNotifications, markNotificationRead } from '@/lib/api';
import { NOTIFICATION_STATUS_LABELS, NOTIFICATION_TEMPLATE_LABELS } from '@/lib/format';
import { cn, formatDateTime, formatRelative } from '@/lib/utils';
import { usePublicSettingsQuery } from '@/hooks/useSettings';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Alert, EmptyState, PageHeader, Skeleton } from '@/components/ui/misc';
import { Badge } from '@/components/ui/badge';
import { notificationSummary } from '@/components/layout/NotificationBell';

export function NotificationsPage() {
  const queryClient = useQueryClient();
  const settingsQuery = usePublicSettingsQuery();
  const tz = settingsQuery.data?.collegeTimezone ?? 'Asia/Kolkata';
  const { data: notifications = [], isLoading, error } = useQuery({ queryKey: ['notifications', 'mine'], queryFn: listMyNotifications });

  const markRead = useMutation({
    mutationFn: markNotificationRead,
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['notifications'] }),
  });

  const unread = notifications.filter((n) => !n.is_read && n.status !== 'cancelled');

  return (
    <div className="space-y-5">
      <PageHeader
        title="Notifications"
        description="In-app copies of every email the portal sends you about requests, decisions and approvals. Emails are delivered from the outbox; delivery problems never undo a decision."
        actions={
          unread.length > 0 ? (
            <Button variant="outline" onClick={() => unread.forEach((n) => markRead.mutate(n.id))}>
              <CheckCheck /> Mark all read
            </Button>
          ) : undefined
        }
      />
      {error ? <Alert tone="error">{(error as Error).message}</Alert> : null}
      <Card>
        <CardContent className="p-0">
          {isLoading ? (
            <div className="space-y-3 p-5">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="h-16 w-full" />
              ))}
            </div>
          ) : notifications.length === 0 ? (
            <div className="p-5">
              <EmptyState icon={<Inbox className="size-5" />} title="No notifications yet" description="Updates about your requests and approvals will appear here." />
            </div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {notifications.map((n) => {
                const payload = (n.payload ?? {}) as Record<string, unknown>;
                const body = typeof payload.message === 'string' ? payload.message : typeof payload.summary === 'string' ? payload.summary : '';
                return (
                  <li key={n.id} className={cn('flex flex-col gap-2 p-4 sm:flex-row sm:items-start sm:justify-between', !n.is_read && 'bg-brand-50/40')}>
                    <div className="flex min-w-0 items-start gap-3">
                      <span className={cn('mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full', n.is_read ? 'bg-slate-100 text-slate-400' : 'bg-brand-100 text-brand-700')}>
                        <Bell className="size-4" />
                      </span>
                      <div className="min-w-0">
                        <p className={cn('text-sm', n.is_read ? 'text-slate-700' : 'font-medium text-slate-900')}>
                          {NOTIFICATION_TEMPLATE_LABELS[n.template] ?? n.template}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-500">{notificationSummary(n) || body || 'Open the request for details.'}</p>
                        <p className="mt-1 text-[11px] text-slate-400">
                          {formatDateTime(n.created_at, tz)} · {formatRelative(n.created_at)} · Email: {NOTIFICATION_STATUS_LABELS[n.status] ?? n.status}
                        </p>
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-2 sm:justify-end">
                      {!n.is_read ? <Badge tone="sky">Unread</Badge> : null}
                      {n.request_id ? (
                        <Button asChild size="sm" variant="outline">
                          <Link to={`/requests/${n.request_id}`}>Open request</Link>
                        </Button>
                      ) : null}
                      {!n.is_read ? (
                        <Button size="sm" variant="ghost" onClick={() => markRead.mutate(n.id)} loading={markRead.isPending && markRead.variables === n.id}>
                          Mark read
                        </Button>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
