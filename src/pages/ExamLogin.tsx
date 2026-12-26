import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Details } from '@/components/Details';
import { Loading } from '@/components/Loading';
import { StudentLogin } from '@/components/StudentLogin';
import { DesktopAppGate } from '@/components/exam/DesktopAppGate';
import { Panel } from '@/components/layout/Panel';
import { PublicLayout } from '@/components/layout/PublicLayout';
import { clock, duration, examEnd, examStart, longDate } from '@/lib/dates';
import { markFromApp, storeExamSession } from '@/lib/examSession';
import { callServer, supabase } from '@/lib/supabase';

interface Exam {
  id: string;
  exam_name: string;
  exam_date: string;
  exam_time: string;
  duration_minutes: number;
  status: string;
}

export default function ExamLogin() {
  const { examId } = useParams<{ examId: string }>();
  return <DesktopAppGate exam={examId ? { id: examId } : undefined}><Login /></DesktopAppGate>;
}

/** 2 days 3 hours, 1 hour 5 minutes, 04:59 */
function until(ms: number) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const days = Math.floor(s / 86400), hours = Math.floor((s % 86400) / 3600), minutes = Math.floor((s % 3600) / 60);
  const count = (n: number, word: string) => (n ? `${n} ${word}${n > 1 ? 's' : ''}` : '');
  if (days) return [count(days, 'day'), count(hours, 'hour')].filter(Boolean).join(' ');
  if (hours) return [count(hours, 'hour'), count(minutes, 'minute')].filter(Boolean).join(' ');
  return `${String(minutes).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

function Login() {
  const { examId } = useParams<{ examId: string }>();
  const navigate = useNavigate();
  const [exam, setExam] = useState<Exam | null | undefined>();
  const [now, setNow] = useState(() => new Date());
  // A computer with a wrong clock must not keep a student out: the server decides.
  const [anyway, setAnyway] = useState(false);

  useEffect(() => {
    supabase.from('exams').select('id, exam_name, exam_date, exam_time, duration_minutes, status').eq('id', examId ?? '').maybeSingle()
      .then(({ data }) => setExam((data as Exam) ?? null));
  }, [examId]);

  // The login opens by itself at the exam time.
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  if (exam === undefined) return <PublicLayout><Loading /></PublicLayout>;

  const home = <Button asChild variant="outline"><Link to="/">All exams</Link></Button>;
  if (!exam || exam.status === 'draft') return <Panel title="Exam not found" intro="This link is wrong, or the exam was removed.">{home}</Panel>;

  const start = examStart(exam.exam_date, exam.exam_time);
  const details = (
    <Details className="mb-6" rows={[['Date', longDate(exam.exam_date)], ['Time', clock(exam.exam_time)], ['Duration', duration(exam.duration_minutes)]]} />
  );

  const wrongClock = <button type="button" className="text-sm underline underline-offset-4" onClick={() => setAnyway(true)}>Is the exam going on now? Log in</button>;

  if (exam.status === 'results_published' || (!anyway && now > examEnd(exam))) {
    return (
      <Panel title={exam.exam_name} intro="This exam is over.">
        {details}
        <div className="flex flex-wrap items-center gap-4">
          <Button asChild><Link to="/results">See results</Link></Button>
          {exam.status !== 'results_published' && wrongClock}
        </div>
      </Panel>
    );
  }
  if (!anyway && now < start) {
    return (
      <Panel title={exam.exam_name} intro="The login opens on this page at the exam time.">
        <p className="mb-6 text-sm text-muted-foreground" role="timer">
          Starts in <span className="block text-3xl font-semibold tabular-nums text-foreground">{until(start.getTime() - now.getTime())}</span>
        </p>
        {details}
        <div className="flex flex-wrap items-center gap-4">
          <Button asChild variant="outline"><Link to={`/exam/${exam.id}/hall-ticket`}>Hall ticket</Link></Button>
          {wrongClock}
        </div>
      </Panel>
    );
  }

  const login = async (email: string, password: string) => {
    storeExamSession(await callServer('exam-login', { exam_id: exam.id, email, password }, 'Login failed. Check your email and password.'));
    markFromApp(null);
    navigate(`/exam/${exam.id}/instructions`);
  };

  return (
    <Panel title={exam.exam_name} intro={`Exam login. The exam ends at ${examEnd(exam).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' })}.`}>
      <StudentLogin button="Log in" onLogin={login} />
    </Panel>
  );
}
