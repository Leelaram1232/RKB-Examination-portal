import { shareLink } from '@/lib/androidApp';
import { ReactNode, useEffect, useState } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { AlertCircle, Copy, Edit, Share2, Smartphone } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { AdminLayout } from '@/components/admin/AdminLayout';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { AppConnectionCard } from '@/components/admin/AppConnectionCard';
import { FormatCheckCard } from '@/components/admin/FormatCheckCard';
import { DownloadPaper } from '@/components/admin/DownloadPaper';
import { ExamSteps } from '@/components/admin/ExamSteps';
import { QuickExam } from '@/components/admin/QuickExam';
import { ExamStatus } from '@/components/admin/ExamStatus';
import { SendToApp } from '@/components/admin/SendToApp';
import { Figures } from '@/components/admin/Figures';
import { Loading } from '@/components/Loading';
import { canSendToApp } from '@/lib/appSync';
import { PORTAL_SITE } from '@/lib/desktopApp';
import { clock, dateTime, duration, longDate } from '@/lib/dates';

interface Exam {
  id: string;
  exam_name: string;
  exam_code: string;
  description: string | null;
  exam_date: string;
  exam_time: string;
  duration_minutes: number;
  total_marks: number;
  passing_marks: number | null;
  negative_marking: boolean | null;
  negative_mark_value: number | null;
  status: string;
  is_active: boolean;
  registration_start: string;
  registration_end: string;
  eligibility_class: string | null;
  eligibility_year: string | null;
  eligibility_category: string | null;
  instructions: string | null;
  created_at: string | null;
  proctoring_enabled: boolean | null;
  max_violations: number | null;
  auto_submit_on_violations: boolean | null;
  app_test_id?: string | null;
  public_registration?: boolean | null;
  exam_format?: string | null;
  results_published?: boolean | null;
  registration_amount?: number | null;
}

interface Stats {
  totalQuestions: number;
  totalRegistrations: number;
  approvedRegistrations: number;
  pendingRegistrations: number;
}

const ExamDetail = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [exam, setExam] = useState<Exam | null>(null);
  const [stats, setStats] = useState<Stats>({
    totalQuestions: 0,
    totalRegistrations: 0,
    approvedRegistrations: 0,
    pendingRegistrations: 0,
  });
  const [isLoading, setIsLoading] = useState(true);

  const [reload, setReload] = useState(0);
  const [copying, setCopying] = useState(false);
  const [sending, setSending] = useState(false);
  useEffect(() => {
    const fetchExamDetails = async () => {
      if (!id) return;

      // Fetch exam details
      const { data: examData, error: examError } = await supabase
        .from('exams')
        .select('*')
        .eq('id', id)
        .maybeSingle();

      if (examError || !examData) {
        toast.error('Exam not found');
        navigate('/admin/exams');
        return;
      }

      setExam(examData);

      // Fetch questions count
      const { count: questionsCount } = await supabase
        .from('questions')
        .select('*', { count: 'exact', head: true })
        .eq('exam_id', id);

      const count = async (status?: 'approved' | 'pending') => {
        let q = supabase.from('registrations').select('id', { count: 'exact', head: true }).eq('exam_id', id);
        if (status) q = q.eq('approval_status', status);
        return (await q).count ?? 0;
      };
      const [total, approved, pending] = await Promise.all([count(), count('approved'), count('pending')]);
      setStats({ totalQuestions: questionsCount || 0, totalRegistrations: total, approvedRegistrations: approved, pendingRegistrations: pending });

      setIsLoading(false);
    };

    fetchExamDetails();
  }, [id, navigate, reload]);

  if (isLoading) {
    return (
      <AdminLayout title="Exam"><Loading /></AdminLayout>
    );
  }

  if (!exam) {
    return (
      <AdminLayout title="Exam Not Found" description="">
        <Card>
          <CardContent className="py-12 text-center">
            <AlertCircle className="w-12 h-12 text-muted-foreground mx-auto mb-4" />
            <p className="text-lg font-medium">Exam not found</p>
            <Button asChild className="mt-4">
              <Link to="/admin/exams">Back to Exams</Link>
            </Button>
          </CardContent>
        </Card>
      </AdminLayout>
    );
  }

  const eligible = [exam.eligibility_class, exam.eligibility_year, exam.eligibility_category].filter(Boolean).join(', ');
  const details: [string, ReactNode][] = [
    ['Date', longDate(exam.exam_date)],
    ['Time', `${clock(exam.exam_time)}, ${duration(exam.duration_minutes)}`],
    ['Registration', `${dateTime(exam.registration_start)} to ${dateTime(exam.registration_end)}`],
    ['Marks', `${exam.total_marks} total${exam.passing_marks ? `, ${exam.passing_marks} to pass` : ''}`],
    ['Negative marking', exam.negative_marking ? (exam.negative_mark_value ? `${exam.negative_mark_value} for each wrong answer` : 'Yes') : 'No'],
    ['Eligible', eligible || 'Everyone'],
    ['Camera check', exam.proctoring_enabled ? `On. After ${exam.max_violations || 3} violations the exam is ${exam.auto_submit_on_violations !== false ? 'submitted automatically' : 'paused until you allow it'}` : 'Off'],
    ...(exam.description ? [['Description', exam.description] as [string, ReactNode]] : []),
    ...(exam.instructions ? [['Instructions', exam.instructions] as [string, ReactNode]] : []),
  ];
  const links: [string, string][] = [
    ['Questions', `/admin/questions?exam=${id}`],
    ['Registrations', `/admin/registrations?exam=${id}`],
    ['Students writing', `/admin/exams/${id}/sessions`],
    ['Live exam', `/admin/exams/${id}/monitoring`],
    ['Results', `/admin/results/${id}`],
  ];

  return (
    <AdminLayout title={exam.exam_name} description={`Code: ${exam.exam_code}`}>
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <nav className="flex flex-wrap gap-2" aria-label="This exam">
            {links.map(([label, to]) => <Button key={label} asChild variant="outline" size="sm"><Link to={to}>{label}</Link></Button>)}
          </nav>
          <div className="flex flex-wrap gap-2">
            {exam.status === 'published' && (!exam.app_test_id || exam.public_registration) && (
              <Button variant="outline" size="sm" onClick={() => shareLink(exam.exam_name, `Register for ${exam.exam_name} on ${longDate(exam.exam_date)}`, `${PORTAL_SITE}/exam/${exam.id}/register`)}><Share2 className="mr-1.5 h-4 w-4" />Share registration link</Button>
            )}
            {canSendToApp(exam) && <Button variant="outline" size="sm" onClick={() => setSending(true)}><Smartphone className="mr-1.5 h-4 w-4" />Send to RKB app</Button>}
            <DownloadPaper examId={exam.id} size="sm" />
            <Button variant="outline" size="sm" onClick={() => setCopying(true)}><Copy className="mr-1.5 h-4 w-4" />Copy exam</Button>
            <Button asChild size="sm"><Link to={`/admin/exams/${id}/edit`}><Edit className="mr-1.5 h-4 w-4" />Edit Exam</Link></Button>
          </div>
        </div>

        <AppConnectionCard exam={exam} onOpened={(changes) => setExam((prev) => (prev ? { ...prev, ...changes } : prev))} />

        <ExamSteps exam={exam} approved={stats.approvedRegistrations} pending={stats.pendingRegistrations} reload={reload} onChanged={(c) => setExam((prev) => (prev ? { ...prev, ...c } : prev))} />

        <Figures items={[
          ['Status', <ExamStatus key="s" status={exam.status} />],
          ['Questions', stats.totalQuestions],
          ['Registrations', stats.totalRegistrations],
          ['Approved', stats.approvedRegistrations],
          ['Waiting', stats.pendingRegistrations],
        ]} />

        <FormatCheckCard examId={exam.id} formatId={exam.exam_format} total={exam.total_marks} passing={exam.passing_marks} fromApp={!!exam.app_test_id} onChanged={() => setReload((n) => n + 1)} />

        <Card>
          <CardHeader><CardTitle>Details</CardTitle></CardHeader>
          <CardContent>
            <dl className="divide-y border-t text-sm">
              {details.map(([label, value]) => (
                <div key={label} className="grid gap-1 py-3 sm:grid-cols-[11rem_1fr]">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="whitespace-pre-wrap">{value}</dd>
                </div>
              ))}
            </dl>
          </CardContent>
        </Card>
      </div>
      {sending && <SendToApp exam={exam} onClose={() => setSending(false)} onSent={() => { setSending(false); setReload((n) => n + 1); }} />}
      <QuickExam open={copying} onClose={() => setCopying(false)} copy={exam} />
    </AdminLayout>
  );
};

export default ExamDetail;
