import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Check, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { SolutionWriter } from '@/components/admin/SolutionWriter';
import { useOnReturn } from '@/hooks/useOnReturn';
import { supabase } from '@/integrations/supabase/client';
import { clock, examEnd, examStart, shortDate } from '@/lib/dates';
import { registrationTimes } from '@/lib/newExam';
import { allRows } from '@/lib/rows';
import { cn } from '@/lib/utils';
import { checkFormat, formatQuestions, getFormat } from '../../../supabase/functions/_shared/examFormats';

interface Exam {
  id: string; exam_date: string; exam_time: string; duration_minutes: number; status: string; exam_format?: string | null; app_test_id?: string | null; public_registration?: boolean | null;
  registration_start: string; registration_end: string; results_published?: boolean | null;
}
interface Props { exam: Exam; approved: number; pending: number; reload: number; onChanged: (changes: Partial<Exam>) => void }
type Row = { question_type: string | null; correct_option: string | null; correct_answer: string | null; section_name: string | null; marks: number };
interface Step { title: string; text: string; done: boolean; action?: ReactNode }

/** From an empty exam to published results: what is done, and one button for what comes next. */
export function ExamSteps({ exam, approved, pending, reload, onChanged }: Props) {
  const [questions, setQuestions] = useState<Row[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [unsolved, setUnsolved] = useState(0);
  const [writing, setWriting] = useState(false);
  const [printed, setPrinted] = useState(false);
  const load = useCallback(async () => {
    const { data, error } = await allRows<Row>(() => supabase.from('questions').select('question_type, correct_option, correct_answer, section_name, marks').eq('exam_id', exam.id).order('question_number'));
    if (!error) setQuestions(data);
    const { count } = await supabase.from('questions').select('id', { count: 'exact', head: true }).eq('exam_id', exam.id).is('explanation' as never, null);
    setUnsolved(count ?? 0);
    const prints = await supabase.from('omr_prints' as never).select('id', { count: 'exact', head: true }).eq('exam_id', exam.id);
    setPrinted(!!prints.count);
  }, [exam.id]);
  useEffect(() => { void load(); }, [load, reload]);
  useOnReturn(load);
  if (!questions) return null;

  const openRegistration = async () => {
    setBusy(true);
    const now = new Date(), times = registrationTimes(exam.exam_date, now);
    const changes = {
      status: 'registration_open',
      ...(new Date(exam.registration_start) > now ? { registration_start: times.registration_start } : {}),
      ...(new Date(exam.registration_end) < now ? { registration_end: times.registration_end } : {}),
    };
    const { error } = await supabase.from('exams').update(changes as never).eq('id', exam.id);
    setBusy(false);
    if (error) { toast.error('The registration could not be opened'); console.error(error); return; }
    toast.success('Students can register now');
    onChanged(changes);
  };

  const now = new Date(), start = examStart(exam.exam_date, exam.exam_time), over = examEnd(exam) < now, running = start <= now && !over;
  const format = getFormat(exam.exam_format), need = format && formatQuestions(format), n = questions.length;
  const full = format ? checkFormat(format, questions).complete : n > 0;
  const unanswered = questions.filter((q) => !(q.question_type === 'NUMERICAL' || q.question_type === 'MULTI' ? q.correct_answer : q.correct_option || q.correct_answer)).length;
  const checked = localStorage.getItem(`rkb-checked-${exam.id}`);
  const appOnly = !!exam.app_test_id && !exam.public_registration;
  const go = (to: string, label: string) => <Button asChild size="sm"><Link to={to}>{label}</Link></Button>;

  const steps: Step[] = [
    { title: 'Questions', done: full, text: need ? (full ? `All ${n} are there` : n < need ? `${n} of ${need} are there` : `${n}, the paper has ${need}`) : n ? `${n} are there` : 'None yet',
      action: n && need && n >= need ? go(`/admin/questions?exam=${exam.id}`, 'Open question bank') : go(`/admin/questions/${format ? 'generate' : 'ai-assistant'}?exam=${exam.id}`, 'Add questions') },
    { title: 'Answers', done: n > 0 && !unanswered, text: !n ? 'After the questions' : unanswered ? `${unanswered} without an answer` : checked ? `Checked with AI on ${shortDate(checked)}` : 'All are filled in',
      action: go(`/admin/questions?exam=${exam.id}&check=1`, 'Check with AI') },
    { title: 'Registration', done: exam.status !== 'draft', text: exam.status === 'draft' ? 'Not open yet' : appOnly ? 'In the RKB app' : `Until ${shortDate(exam.registration_end)}`,
      action: appOnly ? undefined : <Button size="sm" disabled={busy} onClick={openRegistration}>{busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}Open registration</Button> },
    { title: 'Students', done: approved > 0 && !pending, text: `${approved} approved${pending ? `, ${pending} waiting` : ''}`,
      action: pending ? go(`/admin/registrations?exam=${exam.id}&status=pending`, 'Approve students') : undefined },
    { title: 'Exam', done: over, text: running ? 'Going on now' : `${shortDate(exam.exam_date)}, ${clock(exam.exam_time)}`, action: running ? go(`/admin/exams/${exam.id}/monitoring`, 'Watch the exam') : undefined },
    { title: 'Results', done: !!exam.results_published, text: exam.results_published ? 'Published' : 'Not published', action: over ? go(`/admin/results/${exam.id}`, 'Publish results') : undefined },
  ];
  // Once the exam has started, nobody adds questions any more
  const next = running || over ? (steps[4].done ? 5 : 4) : steps.findIndex((s) => !s.done);

  return (
    <section aria-labelledby="steps" className="rounded border bg-card p-4 sm:p-5">
      <h2 id="steps" className="mb-4 text-base font-semibold">{steps[5].done ? 'Everything is done' : 'Next steps'}</h2>
      <ol className="steps md:grid md:grid-cols-6">
        {steps.map((s, i) => (
          <li key={s.title} aria-current={i === next ? 'step' : undefined} data-done={s.done || undefined} style={{ '--i': i } as React.CSSProperties}
            className="relative flex gap-3 pb-5 last:pb-0 md:block md:pb-0 md:pr-3">
            <span className={cn('relative z-10 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 bg-card text-xs font-semibold tabular-nums',
              s.done ? 'border-gold bg-gold text-foreground' : i === next ? 'border-foreground' : 'border-border text-muted-foreground')}>
              {s.done ? <Check className="h-4 w-4" aria-label="Done" /> : i + 1}
            </span>
            <div className="min-w-0 flex-1 md:mt-2.5">
              <p className={cn('text-sm', i === next ? 'font-semibold' : 'font-medium')}>{s.title}</p>
              <p className="text-xs text-muted-foreground">{s.text}</p>
              {/* A shorter test is fine: the registration can be opened before every question is there */}
              {s.action && (i === next || (i === 2 && !s.done && n > 0 && next < 2)) && <div className="mt-2">{s.action}</div>}
            </div>
          </li>
        ))}
      </ol>
      {printed && start <= now && !exam.results_published && (
        <p className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 border-t pt-3 text-sm text-muted-foreground">
          <span>Was this exam written on paper? Scan the filled OMR sheets and the marks are counted for you.</span>
          <Button asChild size="sm" variant="outline"><Link to={`/admin/results/${exam.id}/scan`}>Scan OMR sheets</Link></Button>
        </p>
      )}
      {unsolved > 0 && !unanswered && (
        <p className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 border-t pt-3 text-sm text-muted-foreground">
          <span>{unsolved} question{unsolved === 1 ? ' has' : 's have'} no solution yet.</span>
          <Button size="sm" variant="outline" onClick={() => setWriting(true)}>Write the missing solutions</Button>
        </p>
      )}
      <SolutionWriter examId={exam.id} open={writing} onClose={() => setWriting(false)} onChanged={() => void load()} />
    </section>
  );
}
