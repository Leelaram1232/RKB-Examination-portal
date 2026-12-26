import { useCallback, useEffect, useState } from 'react';
import { Download, Loader2, RefreshCw } from 'lucide-react';
import { format } from 'date-fns';
import { supabase } from '@/integrations/supabase/client';
import { AdminLayout } from '@/components/admin/AdminLayout';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { downloadCsv } from '@/lib/csv';

interface AuditRow {
  id: number;
  created_at: string;
  actor_email: string | null;
  action: string;
  entity: string;
  entity_id: string | null;
  exam_id: string | null;
  details: Record<string, unknown> | null;
}

const PAGE_SIZE = 100;

const describe = (d: Record<string, unknown> | null) =>
  d ? Object.entries(d).map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`).join(' · ') : '';

/** Read-only log of sensitive admin actions (answer keys, approvals, unblocks, results). */
export default function AuditLog() {
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const [page, setPage] = useState(0);
  const [exams, setExams] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    // admin_audit_log is newer than the generated types
    const { data, error: err } = await (supabase as unknown as { from: (t: string) => ReturnType<typeof supabase.from> })
      .from('admin_audit_log')
      .select('*')
      .order('created_at', { ascending: false })
      .range(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE - 1);
    if (err) setError(err.message.includes('admin_audit_log') ? 'Audit log table not found — apply migration 20261118000003.' : err.message);
    setRows((data as unknown as AuditRow[]) || []);
    setLoading(false);
  }, [page]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    supabase.from('exams').select('id, exam_name').then(({ data }) => setExams(Object.fromEntries((data || []).map((e) => [e.id, e.exam_name]))));
  }, []);

  const q = filter.trim().toLowerCase();
  const shown = q
    ? rows.filter((r) => [r.action, r.actor_email, r.entity, exams[r.exam_id || ''], describe(r.details)].join(' ').toLowerCase().includes(q))
    : rows;

  return (
    <AdminLayout title="Audit Log">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <div>
          <h1 className="text-2xl font-bold">Audit Log</h1>
          <p className="text-muted-foreground">Who changed answer keys, approvals, sessions and results — entries cannot be edited.</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={load} disabled={loading}><RefreshCw className="w-4 h-4 mr-2" /> Refresh</Button>
          <Button
            variant="outline"
            disabled={!shown.length}
            onClick={() => downloadCsv('audit-log', shown, [
              { header: 'Time', value: (r) => r.created_at },
              { header: 'Admin', value: (r) => r.actor_email || 'system' },
              { header: 'Action', value: (r) => r.action },
              { header: 'Exam', value: (r) => exams[r.exam_id || ''] || r.exam_id },
              { header: 'Entity', value: (r) => `${r.entity}${r.entity_id ? ` ${r.entity_id}` : ''}` },
              { header: 'Details', value: (r) => describe(r.details) },
            ])}
          >
            <Download className="w-4 h-4 mr-2" /> Export CSV
          </Button>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Recent activity</CardTitle>
          <CardDescription>"system" = automatic action or an edge function without a signed-in admin.</CardDescription>
          <Input placeholder="Filter by action, admin, exam…" value={filter} onChange={(e) => setFilter(e.target.value)} className="max-w-sm mt-2" aria-label="Filter audit log" />
        </CardHeader>
        <CardContent className="overflow-x-auto">
          {loading ? (
            <div className="flex items-center gap-2 text-muted-foreground"><Loader2 className="w-4 h-4 animate-spin" /> Loading…</div>
          ) : error ? (
            <p className="text-destructive">{error}</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Time</TableHead>
                  <TableHead>Admin</TableHead>
                  <TableHead>Action</TableHead>
                  <TableHead>Exam</TableHead>
                  <TableHead>Details</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="whitespace-nowrap text-sm">{format(new Date(r.created_at), 'dd MMM yyyy, HH:mm:ss')}</TableCell>
                    <TableCell className="text-sm">{r.actor_email || 'system'}</TableCell>
                    <TableCell className="text-sm font-medium">{r.action.replace(/_/g, ' ')}</TableCell>
                    <TableCell className="text-sm">{exams[r.exam_id || ''] || '—'}</TableCell>
                    <TableCell className="text-xs text-muted-foreground max-w-md break-words">{describe(r.details)}</TableCell>
                  </TableRow>
                ))}
                {!shown.length && (
                  <TableRow><TableCell colSpan={5} className="text-center text-muted-foreground py-6">No entries</TableCell></TableRow>
                )}
              </TableBody>
            </Table>
          )}
          <div className="flex justify-end gap-2 mt-4">
            <Button size="sm" variant="outline" disabled={page === 0 || loading} onClick={() => setPage((p) => p - 1)}>Newer</Button>
            <Button size="sm" variant="outline" disabled={rows.length < PAGE_SIZE || loading} onClick={() => setPage((p) => p + 1)}>Older</Button>
          </div>
        </CardContent>
      </Card>
    </AdminLayout>
  );
}
