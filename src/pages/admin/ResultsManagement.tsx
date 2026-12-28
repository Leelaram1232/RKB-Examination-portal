import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { AdminLayout } from '@/components/admin/AdminLayout';
import { Loading } from '@/components/Loading';
import { useOnReturn } from '@/hooks/useOnReturn';
import { supabase } from '@/integrations/supabase/client';
import { allRows } from '@/lib/rows';
import { shortDate } from '@/lib/dates';
import { toast } from 'sonner';

interface Row {
  id: string;
  exam_name: string;
  exam_code: string;
  exam_date: string;
  results_published: boolean | null;
  total_marks: number;
  registered: number;
  wrote: number;
  passed: number;
  average: number | null;
}

export default function ResultsManagement() {
  const [exams, setExams] = useState<Row[] | null>(null);
  const [round, setRound] = useState(0);
  useOnReturn(() => setRound((n) => n + 1));

  useEffect(() => {
    const load = async () => {
      const [exams, regs, results] = await Promise.all([
        supabase.from('exams').select('id, exam_name, exam_code, exam_date, results_published, total_marks').order('exam_date', { ascending: false }),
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
              </TableRow>
            </TableHeader>
            <TableBody>
              {exams.map((e) => (
                <TableRow key={e.id}>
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
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>
    </AdminLayout>
  );
}
