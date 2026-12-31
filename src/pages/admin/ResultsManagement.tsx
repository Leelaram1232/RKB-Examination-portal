import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { AdminLayout } from '@/components/admin/AdminLayout';
import { Loading } from '@/components/Loading';
import { useOnReturn } from '@/hooks/useOnReturn';
import { supabase } from '@/integrations/supabase/client';
import { allRows } from '@/lib/rows';
import { paperNote } from '@/lib/omrScan';
import { publishResults, unpublishResults } from '@/lib/publishResults';
import { shortDate } from '@/lib/dates';
import { toast } from 'sonner';

interface Row {
  id: string;
  exam_name: string;
  exam_code: string;
  exam_date: string;
  results_published: boolean | null;
  total_marks: number;
  app_test_id: string | null;
  public_registration: boolean | null;
  registered: number;
  wrote: number;
  passed: number;
  average: number | null;
}

export default function ResultsManagement() {
  const [exams, setExams] = useState<Row[] | null>(null);
  const [round, setRound] = useState(0);
  const [asked, setAsked] = useState<Row | null>(null);
  const [busy, setBusy] = useState(false);
  const [paper, setPaper] = useState('');
  const navigate = useNavigate();
  useEffect(() => { setPaper(''); if (asked && !asked.results_published) void paperNote(asked.id).then(setPaper, () => {}); }, [asked]);

  const change = async () => {
    if (!asked) return;
    setBusy(true);
    const done = asked.results_published ? await unpublishResults(asked) : !!(await publishResults(asked));
    setBusy(false);
    setAsked(null);
    if (done) {
      setExams((all) => all && all.map((e) => (e.id === asked.id ? { ...e, results_published: !asked.results_published } : e)));
      setRound((n) => n + 1);
    }
  };
  useOnReturn(() => setRound((n) => n + 1));

  useEffect(() => {
    const load = async () => {
      const [exams, regs, results] = await Promise.all([
        supabase.from('exams').select('id, exam_name, exam_code, exam_date, results_published, total_marks, app_test_id, public_registration').order('exam_date', { ascending: false }),
        allRows<{ exam_id: string }>(() => supabase.from('registrations').select('exam_id').eq('approval_status', 'approved').order('id')),
        allRows<{ exam_id: string; obtained_marks: number | null; is_pass: boolean | null }>(() => supabase.from('results').select('exam_id, obtained_marks, is_pass').order('id')),
      ]);
      if (exams.error || regs.error || results.error) {
        toast.error('Some results could not be loaded');
        if (round) return; // the ones from before stay
      }
      const registered = new Map<string, number>();
      for (const r of regs.data) registered.set(r.exam_id, (registered.get(r.exam_id) ?? 0) + 1);
      const sums = new Map<string, { n: number; passed: number; marks: number }>();
      for (const r of results.data) {
        const s = sums.get(r.exam_id) ?? { n: 0, passed: 0, marks: 0 };
        s.n++;
        s.passed += r.is_pass ? 1 : 0;
        s.marks += Number(r.obtained_marks) || 0;
        sums.set(r.exam_id, s);
      }
      setExams((exams.data ?? []).map((e) => {
        const s = sums.get(e.id);
        return { ...e, registered: registered.get(e.id) ?? 0, wrote: s?.n ?? 0, passed: s?.passed ?? 0, average: s ? s.marks / s.n : null };
      }));
    };
    load();
  }, [round]);

  return (
    <AdminLayout title="Results">
      <div className="mx-auto max-w-6xl rounded border bg-card">
        {!exams ? <Loading /> : !exams.length ? <p className="px-4 py-10 text-center text-sm text-muted-foreground">Results appear here after you create an exam and students write it.</p> : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Exam</TableHead>
                <TableHead>Date</TableHead>
                <TableHead className="text-right">Registered</TableHead>
                <TableHead className="text-right">Wrote</TableHead>
                <TableHead className="text-right">Passed</TableHead>
                <TableHead className="text-right">Average</TableHead>
                <TableHead>Results</TableHead>
                <TableHead><span className="sr-only">Actions</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {exams.map((e) => (
                // The whole row opens the exam, not only its name.
                <TableRow key={e.id} className="cursor-pointer" onClick={(ev) => { if (!(ev.target as HTMLElement).closest('a,button')) navigate(`/admin/results/${e.id}`); }}>
                  <TableCell>
                    <Link to={`/admin/results/${e.id}`} className="font-medium underline-offset-4 hover:underline">{e.exam_name}</Link>
                    <p className="text-xs text-muted-foreground">{e.exam_code}</p>
                  </TableCell>
                  <TableCell className="whitespace-nowrap">{shortDate(e.exam_date)}</TableCell>
                  <TableCell className="text-right tabular-nums">{e.registered}</TableCell>
                  <TableCell className="text-right tabular-nums">{e.wrote}</TableCell>
                  <TableCell className="whitespace-nowrap text-right tabular-nums">{e.wrote ? `${e.passed} (${Math.round((e.passed / e.wrote) * 100)}%)` : '-'}</TableCell>
                  <TableCell className="whitespace-nowrap text-right tabular-nums">{e.average === null ? '-' : `${e.average.toFixed(1)} / ${e.total_marks}`}</TableCell>
                  <TableCell>
                    <span className={`status-badge whitespace-nowrap ${e.results_published ? 'status-approved' : e.wrote ? 'status-pending' : 'status-draft'}`}>
                      {e.results_published ? 'Published' : e.wrote ? 'Not published' : 'No results'}
                    </span>
                  </TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-2">
                      <Button size="sm" variant="outline" asChild><Link to={`/admin/results/${e.id}`}>Open</Link></Button>
                      {(e.results_published || e.wrote > 0) && (
                        <Button size="sm" variant={e.results_published ? 'outline' : 'default'} disabled={busy} onClick={() => setAsked(e)}>{e.results_published ? 'Unpublish' : 'Publish'}</Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>
      <AlertDialog open={!!asked} onOpenChange={(open) => { if (!open && !busy) setAsked(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{asked?.results_published ? 'Unpublish the results?' : 'Publish the results?'}</AlertDialogTitle>
            <AlertDialogDescription>
              {asked?.results_published
                ? `Students can no longer see their results of ${asked.exam_name}. Nothing is deleted.`
                : `Ranks are calculated, then the ${asked?.wrote} students of ${asked?.exam_name} can see their marks and get a message.`}
            </AlertDialogDescription>
            {paper && <p role="alert" className="rounded border border-warning/40 bg-warning/10 p-2.5 text-sm">{paper}</p>}
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
            <AlertDialogAction disabled={busy} onClick={(ev) => { ev.preventDefault(); void change(); }}>{busy ? 'Please wait...' : asked?.results_published ? 'Unpublish' : 'Publish'}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AdminLayout>
  );
}
