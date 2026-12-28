import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { AdminLayout } from '@/components/admin/AdminLayout';
import { CountUp } from '@/components/motion/CountUp';
import { Loading } from '@/components/Loading';
import { useOnReturn } from '@/hooks/useOnReturn';
import { supabase } from '@/integrations/supabase/client';
import { clock, examEnd, examStart, shortDate } from '@/lib/dates';

interface Exam {
  id: string;
  exam_name: string;
  exam_date: string;
  exam_time: string;
  duration_minutes: number;
  status: string;
  is_active: boolean | null;
  results_published: boolean | null;
}
interface Data { exams: Exam[]; toApprove: number; unpaid: number; approved: number; students: number; perExam: Record<string, number> }

const count = async (build: (q: any) => any) => (await build(supabase.from('registrations').select('id', { count: 'exact', head: true }))).count ?? 0;

const AdminDashboard = () => {
  const [data, setData] = useState<Data | null>(null);
  const [now, setNow] = useState(() => new Date());
  useOnReturn(() => setNow(new Date()));

  useEffect(() => {
    const load = async () => {
      const [{ data: exams }, toApprove, unpaid, approved, { count: students }] = await Promise.all([
        supabase.from('exams').select('id, exam_name, exam_date, exam_time, duration_minutes, status, is_active, results_published').order('exam_date', { ascending: false }),
        count((q) => q.eq('approval_status', 'pending').not('payment_status', 'in', '("pending","failed")')),
        count((q) => q.eq('approval_status', 'pending').in('payment_status', ['pending', 'failed'])),
        count((q) => q.eq('approval_status', 'approved')),
        supabase.from('user_roles').select('id', { count: 'exact', head: true }).eq('role', 'student'),
      ]);
      const list = (exams ?? []) as unknown as Exam[];
      const next = list.filter((e) => examEnd(e) >= now).slice(-8);
      const counts = await Promise.all(next.map((e) => count((q) => q.eq('exam_id', e.id))));
      setData({ exams: list, toApprove, unpaid, approved, students: students ?? 0, perExam: Object.fromEntries(next.map((e, i) => [e.id, counts[i]])) });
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

  const todo = [
    ...running.map((e) => ({ key: `run-${e.id}`, text: `${e.exam_name} is going on now`, action: 'Watch the exam', to: `/admin/exams/${e.id}/monitoring` })),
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
            <Button asChild size="sm"><Link to="/admin/exams/new"><Plus className="mr-1.5 h-4 w-4" />New exam</Link></Button>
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
          <dl className="grid grid-cols-2 gap-px overflow-hidden rounded border bg-border lg:grid-cols-4">
            {totals.map(([label, value, to]) => (
              <Link key={label} to={to} className="bg-card px-4 py-4 transition-colors hover:bg-muted">
                <dt className="text-sm text-muted-foreground">{label}</dt>
                <dd className="mt-1 text-2xl font-semibold tabular-nums"><CountUp value={value} /></dd>
              </Link>
            ))}
          </dl>
        </section>
      </div>
    </AdminLayout>
  );
};

export default AdminDashboard;
