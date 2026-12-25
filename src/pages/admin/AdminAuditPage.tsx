import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ScrollText, Search } from 'lucide-react';
import { listAuditLogs } from '@/lib/api';
import { formatDateTime, formatRelative, titleCase, truncate } from '@/lib/utils';
import { usePublicSettingsQuery } from '@/hooks/useSettings';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/form';
import { Alert, EmptyState, PageHeader, Skeleton, TBody, TD, TH, THead, TR, Table } from '@/components/ui/misc';

export function AdminAuditPage() {
  const settingsQuery = usePublicSettingsQuery();
  const tz = settingsQuery.data?.collegeTimezone ?? 'Asia/Kolkata';
  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState('all');
  const [expanded, setExpanded] = useState<number | null>(null);

  const { data: logs = [], isLoading, error } = useQuery({ queryKey: ['admin-audit'], queryFn: () => listAuditLogs(500) });

  const actions = useMemo(() => [...new Set(logs.map((l) => l.action))].sort(), [logs]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((l) => {
      if (actionFilter !== 'all' && l.action !== actionFilter) return false;
      if (q) {
        const hay = `${l.action} ${l.entity_type} ${l.entity_id ?? ''} ${l.actor_email ?? ''} ${l.reason ?? ''} ${JSON.stringify(l.metadata ?? {})}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [logs, actionFilter, search]);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Audit log"
        description="Append-only administrative trail: role grants and revocations, account changes, roster imports, category and policy edits, timetable/session generation, overrides, deletion and delivery retries. Rows cannot be edited or deleted."
      />

      {error ? <Alert tone="error">{(error as Error).message}</Alert> : null}

      <Card>
        <CardHeader>
          <CardTitle>Administrative events</CardTitle>
          <CardDescription>
            {filtered.length} shown of the {logs.length} most recent events. Request-level workflow events (submissions, step decisions, evidence lifecycle, attendance
            outcomes) are recorded separately on each request's history timeline.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-col gap-2 sm:flex-row">
            <div className="relative min-w-0 flex-1 sm:max-w-sm">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search action, actor, entity, reason…" className="pl-8" aria-label="Search audit log" />
            </div>
            <Select value={actionFilter} onChange={(e) => setActionFilter(e.target.value)} className="sm:w-64" aria-label="Filter by action">
              <option value="all">All actions</option>
              {actions.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </Select>
          </div>

          {isLoading ? (
            <div className="space-y-3">
              {[0, 1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-12 w-full" />
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <EmptyState
              icon={<ScrollText className="size-5" />}
              title={logs.length === 0 ? 'No administrative events yet' : 'No events match these filters'}
              description={logs.length === 0 ? 'Changes made by Super Admins through RPCs and configuration tables will appear here automatically.' : 'Try another action or clear the search.'}
            />
          ) : (
            <div className="-mx-5 border-t border-slate-100">
              <Table>
                <THead>
                  <TR className="hover:bg-transparent">
                    <TH>When</TH>
                    <TH>Actor</TH>
                    <TH>Action</TH>
                    <TH>Entity</TH>
                    <TH>Reason</TH>
                    <TH className="text-right">Details</TH>
                  </TR>
                </THead>
                <TBody>
                  {filtered.map((log) => {
                    const hasMeta = log.metadata && Object.keys(log.metadata as object).length > 0;
                    const open = expanded === Number(log.id);
                    return (
                      <>
                        <TR key={log.id}>
                          <TD className="whitespace-nowrap text-xs">
                            <p className="text-slate-700">{formatDateTime(log.created_at, tz)}</p>
                            <p className="text-slate-400">{formatRelative(log.created_at)}</p>
                          </TD>
                          <TD className="text-xs">
                            <p className="text-slate-700">{log.actor_email ?? 'System'}</p>
                          </TD>
                          <TD>
                            <Badge tone={/override|revoke|retry|failed|deactivat/i.test(log.action) ? 'amber' : 'slate'}>{log.action}</Badge>
                          </TD>
                          <TD className="text-xs">
                            <p className="font-medium text-slate-700">{titleCase(log.entity_type)}</p>
                            {log.entity_id ? <p className="max-w-[12rem] truncate font-mono text-[10px] text-slate-400">{log.entity_id}</p> : null}
                          </TD>
                          <TD className="max-w-[16rem] text-xs text-slate-600">{log.reason ? truncate(log.reason, 100) : <span className="text-slate-300">—</span>}</TD>
                          <TD className="text-right">
                            {hasMeta ? (
                              <Button size="sm" variant="ghost" onClick={() => setExpanded(open ? null : Number(log.id))}>
                                {open ? 'Hide' : 'View'}
                              </Button>
                            ) : (
                              <span className="text-xs text-slate-300">—</span>
                            )}
                          </TD>
                        </TR>
                        {open && hasMeta ? (
                          <TR key={`${log.id}-meta`} className="bg-slate-50/70 hover:bg-slate-50/70">
                            <TD colSpan={6}>
                              <pre className="max-h-56 overflow-auto rounded-lg border border-slate-200 bg-white p-3 font-mono text-[11px] leading-relaxed text-slate-700">
                                {JSON.stringify(log.metadata, null, 2)}
                              </pre>
                            </TD>
                          </TR>
                        ) : null}
                      </>
                    );
                  })}
                </TBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
