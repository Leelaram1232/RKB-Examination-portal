import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { AdminLayout } from '@/components/admin/AdminLayout';
import { tilt } from '@/components/motion/Tilt';
import { CountUp } from '@/components/motion/CountUp';
import { Loading } from '@/components/Loading';
import { QuickExam } from '@/components/admin/QuickExam';
import { approveNow } from '@/lib/approve';
import { rowsFor } from '@/lib/rows';
import { useOnReturn } from '@/hooks/useOnReturn';
import { supabase } from '@/integrations/supabase/client';
import { clock, examEnd, examStart, shortDate } from '@/lib/dates';
import { formatQuestions, getFormat } from '../../supabase/functions/_shared/examFormats';

interface Exam {
  id: string;
  exam_name: string;
  exam_date: string;
  exam_time: string;
  duration_minutes: number;
  status: string;
  is_active: boolean | null;
  results_published: boolean | null;
  exam_format?: string | null;
}
interface Waiting { id: string; exam_id: string; full_name: string; exam: string; notify: boolean; paid: string; done?: boolean }
interface Data { exams: Exam[]; toApprove: number; unpaid: number; approved: number; students: number; perExam: Record<string, number>; waiting: Waiting[]; missing: Record<string, number> }

const count = async (build: (q: any) => any) => (await build(supabase.from('registrations').select('id', { count: 'exact', head: true }))).count ?? 0;

const AdminDashboard = () => {
  const [data, setData] = useState<Data | null>(null);
  const [newExam, setNewExam] = useState(false);
  const [now, setNow] = useState(() => new Date());
  useOnReturn(() => setNow(new Date()));

  useEffect(() => {
    const load = async () => {
      const [{ data: exams }, toApprove, unpaid, approved, { count: students }] = await Promise.all([
        supabase.from('exams').select('id, exam_name, exam_date, exam_time, duration_minutes, status, is_active, results_published, exam_format, notify_on_approval').order('exam_date', { ascending: false }),
        count((q) => q.eq('approval_status', 'pending').not('payment_status', 'in', '("pending","failed")')),
        count((q) => q.eq('approval_status', 'pending').in('payment_status', ['pending', 'failed'])),
        count((q) => q.eq('approval_status', 'approved')),
        supabase.from('user_roles').select('id', { count: 'exact', head: true }).eq('role', 'student'),
      ]);
      const list = (exams ?? []) as unknown as Exam[];
      const next = list.filter((e) => examEnd(e) >= now).slice(-8);
      const counts = await Promise.all(next.map((e) => count((q) => q.eq('exam_id', e.id))));
      const soon = list.filter((e) => e.id in Object.fromEntries(next.map((x) => [x.id, 1])) && examStart(e.exam_date, e.exam_time).getTime() - now.getTime() < 7 * 86400000 && examStart(e.exam_date, e.exam_time) > now);
      const have = await Promise.all(soon.map(async (e) => (await supabase.from('questions').select('id', { count: 'exact', head: true }).eq('exam_id', e.id)).count));
      const missing = Object.fromEntries(soon.map((e, i) => {
        const format = getFormat(e.exam_format), need = format ? formatQuestions(format) : 1;
        return [e.id, have[i] === null ? 0 : Math.max(0, need - (have[i] ?? 0))];
      }));
      const { data: regs } = await supabase.from('registrations').select('id, exam_id, student_id, payment_status, payment_amount').eq('approval_status', 'pending').not('payment_status', 'in', '("pending","failed")').order('created_at').limit(5);
      const { data: people } = await rowsFor('profiles', 'id, full_name', 'id', (regs ?? []).map((r) => r.student_id));
      const waiting = (regs ?? []).map((r): Waiting => {
        const exam = list.find((e) => e.id === r.exam_id) as (Exam & { notify_on_approval?: boolean | null }) | undefined;
        return { id: r.id, exam_id: r.exam_id, full_name: people.find((p) => p.id === r.student_id)?.full_name || 'Student', exam: exam?.exam_name ?? '', notify: exam?.notify_on_approval ?? true, paid: Number(r.payment_amount) > 0 ? `₹${r.payment_amount} paid` : 'Free' };
      });
      setData({ waiting, missing, exams: list, toApprove, unpaid, approved, students: students ?? 0, perExam: Object.fromEntries(next.map((e, i) => [e.id, counts[i]])) });
    };
    load();
  }, [now]);

  // Once a day, when no exam is running: old camera pictures and old rows are deleted. See the exam-cleanup function.
  const examRunning = data?.exams.some((e) => examStart(e.exam_date, e.exam_time) <= now && examEnd(e) >= now);
  useEffect(() => {
    const today = now.toDateString();
    if (examRunning !== false || localStorage.getItem('rkb-cleanup') === today) return;
    supabase.functions.invoke('exam-cleanup', { body: {} }).then(({ data: done }) => {
      if (done?.success && !done.more) localStorage.setItem('rkb-cleanup', today);
    });
  }, [examRunning, now]);

  if (!data) return <AdminLayout title="Dashboard"><Loading /></AdminLayout>;

  const coming = data.exams.filter((e) => e.id in data.perExam).reverse();
  const running = coming.filter((e) => examStart(e.exam_date, e.exam_time) <= now && e.status !== 'draft');
  const monthAgo = now.getTime() - 30 * 86400000;
  const unpublished = data.exams.filter((e) => !e.results_published && e.status !== 'draft' && examEnd(e) < now && examEnd(e).getTime() > monthAgo);

  const inDays = (e: Exam) => { const d = Math.round((new Date(`${e.exam_date.slice(0, 10)}T00:00`).getTime() - new Date(now.toDateString()).getTime()) / 86400000); return d <= 0 ? 'is today' : d === 1 ? 'is tomorrow' : `is in ${d} days`; };
  const unready = coming.filter((e) => data.missing[e.id]);
  const change = (id: string, done: boolean) => setData((d) => d && { ...d, toApprove: Math.max(0, d.toApprove + (done ? -1 : 1)), approved: Math.max(0, d.approved + (done ? 1 : -1)), waiting: d.waiting.map((w) => (w.id === id ? { ...w, done } : w)) });
  const todo = [
    ...running.map((e) => ({ key: `run-${e.id}`, text: `${e.exam_name} is going on now`, action: 'Watch the exam', to: `/admin/exams/${e.id}/monitoring` })),
    ...unready.map((e) => ({ key: `need-${e.id}`, text: `${e.exam_name} ${inDays(e)}, ${getFormat(e.exam_format) ? `${data.missing[e.id]} question${data.missing[e.id] === 1 ? ' is' : 's are'} missing` : 'it has no questions'}`, action: 'Add questions', to: `/admin/questions/${getFormat(e.exam_format) ? 'generate' : 'ai-assistant'}?exam=${e.id}` })),
    ...(data.toApprove ? [{ key: 'approve', text: `${data.toApprove} registration${data.toApprove > 1 ? 's' : ''} waiting for your approval`, action: 'Review', to: '/admin/registrations' }] : []),
    ...unpublished.slice(0, 5).map((e) => ({ key: `res-${e.id}`, text: `Results of ${e.exam_name} are not published`, action: 'Open results', to: `/admin/results/${e.id}` })),
  ];

  const totals: [string, number, string][] = [
    ['Exams', data.exams.length, '/admin/exams'],
    ['Approved registrations', data.approved, '/admin/registrations'],
    ['Waiting for payment', data.unpaid, '/admin/registrations'],
    ['Student accounts', data.students, '/admin/registrations'],
  ];

  return (
    <AdminLayout title="Dashboard">
      <div className="mx-auto max-w-6xl space-y-10">
        <section aria-labelledby="todo">
          <div className="mb-3 flex items-center justify-between gap-4">
            <h2 id="todo" className="text-base font-semibold">To do</h2>
            <Button size="sm" onClick={() => setNewExam(true)}><Plus className="mr-1.5 h-4 w-4" />New exam</Button>
          </div>
          <ul className="divide-y rounded border bg-card">
            {todo.length ? todo.map((t) => (
              <li key={t.key}>
                <Link to={t.to} className="flex items-center justify-between gap-4 px-4 py-3.5 text-sm hover:bg-muted">
                  <span className="font-medium">{t.text}</span>
                  <span className="flex shrink-0 items-center gap-1 text-muted-foreground">{t.action}<ChevronRight className="h-4 w-4" /></span>
                </Link>
              </li>
            )) : <li className="px-4 py-4 text-sm text-muted-foreground">Nothing is waiting for you.</li>}
          </ul>
        </section>

        {data.waiting.length > 0 && (
          <section aria-labelledby="waiting">
            <h2 id="waiting" className="mb-3 text-base font-semibold">Waiting for approval</h2>
            <ul className="divide-y rounded border bg-card">
              {data.waiting.map((w) => (
                <li key={w.id} className="flex items-center justify-between gap-4 px-4 py-3 text-sm">
                  <span className="min-w-0"><span className="block truncate font-medium">{w.full_name}</span><span className="block truncate text-xs text-muted-foreground">{w.exam}, {w.paid}</span></span>
                  {w.done ? <span className="status-badge status-approved shrink-0">Approved</span>
                    : <Button size="sm" className="shrink-0" onClick={() => approveNow(w, (s) => change(w.id, s === 'approved'))}>Approve</Button>}
                </li>
              ))}
            </ul>
          </section>
        )}

        <section aria-labelledby="coming">
          <h2 id="coming" className="mb-3 text-base font-semibold">Upcoming exams</h2>
          <div className="rounded border bg-card">
            {coming.length ? (
              <Table>
                <TableHeader><TableRow><TableHead>Exam</TableHead><TableHead>Date</TableHead><TableHead className="text-right">Registered</TableHead></TableRow></TableHeader>
                <TableBody>
                  {coming.map((e) => (
                    <TableRow key={e.id}>
                      <TableCell><Link to={`/admin/exams/${e.id}`} className="font-medium underline-offset-4 hover:underline">{e.exam_name}</Link>{e.status === 'draft' && <span className="ml-2 text-xs text-muted-foreground">Draft</span>}</TableCell>
                      <TableCell className="whitespace-nowrap">{shortDate(e.exam_date)}, {clock(e.exam_time)}</TableCell>
                      <TableCell className="text-right tabular-nums">{data.perExam[e.id]}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : <p className="px-4 py-4 text-sm text-muted-foreground">No exams are planned. Create one with New exam.</p>}
          </div>
        </section>

        <section aria-label="Totals">
          <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {totals.map(([label, value, to]) => (
              <Link key={label} to={to} className="tilt rounded border bg-card px-4 py-4" {...tilt}>
                <dt className="text-sm text-muted-foreground">{label}</dt>
                <dd className="mt-1 text-2xl font-semibold tabular-nums"><CountUp value={value} /></dd>
              </Link>
            ))}
          </dl>
        </section>
      </div>
      <QuickExam open={newExam} onClose={() => setNewExam(false)} />
    </AdminLayout>
  );
};

export default AdminDashboard;
