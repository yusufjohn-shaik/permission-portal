import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Bell, Mail, RefreshCw, Search } from 'lucide-react';
import { toast } from 'sonner';
import { adminRetryNotification, listAdminNotifications } from '@/lib/api';
import { NOTIFICATION_STATUS_LABELS, NOTIFICATION_TEMPLATE_LABELS } from '@/lib/format';
import { errorMessage, formatDateTime, formatRelative, titleCase } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/form';
import { Alert, EmptyState, PageHeader, Skeleton, StatCard, TBody, TD, TH, THead, TR, Table } from '@/components/ui/misc';

const STATUS_TONES: Record<string, 'amber' | 'sky' | 'emerald' | 'rose' | 'slate'> = {
  pending: 'amber',
  sending: 'sky',
  sent: 'emerald',
  failed: 'rose',
  cancelled: 'slate',
};

export function AdminNotificationsPage() {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<'all' | 'pending' | 'sending' | 'sent' | 'failed' | 'cancelled'>('all');
  const [search, setSearch] = useState('');
  const [retrying, setRetrying] = useState<string | null>(null);

  const notificationsQuery = useQuery({ queryKey: ['admin-notifications'], queryFn: listAdminNotifications });
  const rows = useMemo(() => notificationsQuery.data ?? [], [notificationsQuery.data]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((n) => {
      if (status !== 'all' && n.status !== status) return false;
      if (q) {
        const hay = `${n.recipient_email} ${n.recipient?.full_name ?? ''} ${n.template} ${n.request_id ?? ''} ${n.last_error ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [rows, status, search]);

  const counts = useMemo(
    () => ({
      pending: rows.filter((n) => n.status === 'pending' || n.status === 'sending').length,
      sent: rows.filter((n) => n.status === 'sent').length,
      failed: rows.filter((n) => n.status === 'failed').length,
      cancelled: rows.filter((n) => n.status === 'cancelled').length,
    }),
    [rows],
  );

  const retry = async (id: string) => {
    setRetrying(id);
    try {
      await adminRetryNotification(id);
      toast.success('Notification re-queued for delivery');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin-notifications'] }),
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
        title="Notification outbox"
        description="Every workflow decision writes a notification to a transactional outbox in the same database transaction. A worker delivers pending emails with retries; delivery failures never roll back an approval or rejection."
        actions={
          <Button variant="outline" onClick={() => void notificationsQuery.refetch()} loading={notificationsQuery.isFetching}>
            {!notificationsQuery.isFetching ? <RefreshCw /> : null} Refresh
          </Button>
        }
      />

      {notificationsQuery.error ? <Alert tone="error">{(notificationsQuery.error as Error).message}</Alert> : null}

      {counts.failed > 0 ? (
        <Alert tone="error" title={`${counts.failed} email${counts.failed === 1 ? '' : 's'} failed to deliver`}>
          <span className="inline-flex items-start gap-1.5">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
            <span>
              Check the <code className="font-mono">RESEND_API_KEY</code> and sender configuration, then retry. Failed messages have already exhausted automatic
              exponential backoff (30s, 60s, 120s, 240s… capped at one hour).
            </span>
          </span>
        </Alert>
      ) : null}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Queued" value={counts.pending} hint="Pending or currently sending" icon={<Mail className="size-4" />} tone="amber" />
        <StatCard label="Delivered" value={counts.sent} hint="Accepted by the email provider" icon={<Bell className="size-4" />} tone="emerald" />
        <StatCard label="Failed" value={counts.failed} hint="Exhausted automatic retries" icon={<AlertTriangle className="size-4" />} tone={counts.failed > 0 ? 'rose' : 'slate'} />
        <StatCard label="Cancelled" value={counts.cancelled} hint="Not delivered" tone="slate" />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Outbox entries</CardTitle>
          <CardDescription>
            In-app notifications are readable immediately by recipients even while the email is still queued. {rows.length} most recent entries are loaded.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-col gap-2 sm:flex-row">
            <div className="relative min-w-0 flex-1 sm:max-w-sm">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search recipient, template, error…" className="pl-8" aria-label="Search notifications" />
            </div>
            <Select value={status} onChange={(e) => setStatus(e.target.value as typeof status)} className="sm:w-48" aria-label="Filter by delivery status">
              <option value="all">All statuses</option>
              {Object.keys(NOTIFICATION_STATUS_LABELS).map((s) => (
                <option key={s} value={s}>
                  {NOTIFICATION_STATUS_LABELS[s]}
                </option>
              ))}
            </Select>
          </div>

          {notificationsQuery.isLoading ? (
            <div className="space-y-3">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="h-12 w-full" />
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <EmptyState
              icon={<Mail className="size-5" />}
              title={rows.length === 0 ? 'No notifications yet' : 'No notifications match these filters'}
              description={rows.length === 0 ? 'Notifications are created automatically when requests are submitted, decided, withdrawn or when evidence deletion fails.' : 'Try another status or clear the search.'}
            />
          ) : (
            <div className="-mx-5 border-t border-slate-100">
              <Table>
                <THead>
                  <TR className="hover:bg-transparent">
                    <TH>Recipient</TH>
                    <TH>Notification</TH>
                    <TH>Status</TH>
                    <TH>Attempts</TH>
                    <TH>Next attempt / sent</TH>
                    <TH>Error</TH>
                    <TH className="text-right">Action</TH>
                  </TR>
                </THead>
                <TBody>
                  {filtered.map((n) => (
                    <TR key={n.id}>
                      <TD>
                        <p className="text-sm font-medium text-slate-900">{n.recipient?.full_name ?? '—'}</p>
                        <p className="text-xs text-slate-500">{n.recipient_email}</p>
                      </TD>
                      <TD className="max-w-xs">
                        <p className="text-sm text-slate-800">{NOTIFICATION_TEMPLATE_LABELS[n.template] ?? titleCase(n.template)}</p>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                          {n.request_id ? (
                            <Link to={`/requests/${n.request_id}`} className="text-brand-700 hover:underline">
                              Open request
                            </Link>
                          ) : (
                            <span>No linked request</span>
                          )}
                          {n.is_read ? <Badge tone="slate">Read in app</Badge> : <Badge tone="sky">Unread in app</Badge>}
                        </div>
                      </TD>
                      <TD>
                        <Badge tone={STATUS_TONES[n.status] ?? 'slate'}>{NOTIFICATION_STATUS_LABELS[n.status] ?? n.status}</Badge>
                      </TD>
                      <TD className="whitespace-nowrap text-xs tabular-nums">
                        {n.attempts} / {n.max_attempts}
                      </TD>
                      <TD className="whitespace-nowrap text-xs text-slate-500">
                        {n.status === 'sent' && n.sent_at ? (
                          <span title={formatDateTime(n.sent_at)}>Sent {formatRelative(n.sent_at)}</span>
                        ) : n.status === 'pending' ? (
                          <span title={formatDateTime(n.next_attempt_at)}>Due {formatRelative(n.next_attempt_at)}</span>
                        ) : n.status === 'sending' ? (
                          <span title={formatDateTime(n.next_attempt_at)}>Lease until {formatRelative(n.next_attempt_at)}</span>
                        ) : (
                          '—'
                        )}
                        {n.provider_message_id ? <span className="block max-w-[10rem] truncate font-mono text-[10px] text-slate-400">{n.provider_message_id}</span> : null}
                      </TD>
                      <TD className="max-w-[14rem] text-xs text-rose-700">
                        {n.last_error ? (
                          <span title={n.last_error} className="line-clamp-2">
                            {n.last_error}
                          </span>
                        ) : (
                          <span className="text-slate-300">—</span>
                        )}
                      </TD>
                      <TD className="text-right">
                        {n.status !== 'sent' ? (
                          <Button size="sm" variant={n.status === 'failed' ? 'default' : 'outline'} onClick={() => void retry(n.id)} loading={retrying === n.id}>
                            {retrying !== n.id ? <RefreshCw /> : null} Retry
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
    </div>
  );
}
