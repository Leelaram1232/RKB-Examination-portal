import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { DeskScene } from '@/components/motion/DeskScene';
import { HowToTakePart } from '@/components/HowToTakePart';
import { Loading } from '@/components/Loading';
import { PublicLayout } from '@/components/layout/PublicLayout';
import { supabase } from '@/integrations/supabase/client';
import { clock, dayAndMonth, duration, examEnd, examStart, shortDate } from '@/lib/dates';
import { CENTRE } from '@/lib/centre';

interface Exam {
  id: string;
  exam_name: string;
  exam_code: string;
  description: string | null;
  eligibility_class: string | null;
  eligibility_year: string | null;
  registration_start: string;
  registration_end: string;
  registration_type: string | null;
  registration_amount: number | null;
  exam_date: string;
  exam_time: string;
  duration_minutes: number;
  status: string;
  is_active: boolean;
  results_published: boolean | null;
  results_published_at: string | null;
  app_test_id: string | null;
  public_registration: boolean | null;
}

/** Exams only for the RKB app are opened from the app, so they are not listed here. */
const onWebsite = (e: Exam) => !e.app_test_id || !!e.public_registration;

const canRegister = (e: Exam, now: Date) =>
  e.is_active && e.status === 'registration_open' && new Date(e.registration_start) <= now && new Date(e.registration_end) >= now;

const isRunning = (e: Exam, now: Date) =>
  e.is_active && !['draft', 'results_published'].includes(e.status) && now >= examStart(e.exam_date, e.exam_time) && now <= examEnd(e);

const isComing = (e: Exam, now: Date) =>
  e.is_active && !['draft', 'results_published'].includes(e.status) && now < examStart(e.exam_date, e.exam_time);

const fee = (e: Exam) => (e.registration_type === 'paid' && Number(e.registration_amount) > 0 ? `₹${Number(e.registration_amount).toLocaleString('en-IN')}` : 'Free');

function ExamRow({ exam, now }: { exam: Exam; now: Date }) {
  const { day, month } = dayAndMonth(exam.exam_date);
  const running = isRunning(exam, now), open = canRegister(exam, now);
  const eligible = [exam.eligibility_class, exam.eligibility_year].filter(Boolean).join(', ');
  return (
    <li className="grid grid-cols-[3.5rem_1fr] gap-x-4 gap-y-4 border-b px-4 py-5 transition-colors last:border-b-0 hover:bg-muted/50 sm:grid-cols-[4rem_1fr_auto] sm:items-center sm:px-6">
      <div className="border-r pr-4 text-center leading-none">
        <span className="block text-2xl font-semibold tabular-nums">{day}</span>
        <span className="mt-1 block text-xs text-muted-foreground">{month}</span>
      </div>
      <div className="min-w-0">
        <h3 className="font-semibold">{exam.exam_name}</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          {clock(exam.exam_time)}, {duration(exam.duration_minutes)}{eligible && <> · {eligible}</>}
        </p>
        {exam.description && <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{exam.description}</p>}
      </div>
      <div className="col-span-2 flex items-center justify-between gap-6 sm:col-span-1 sm:justify-end">
        {running ? (
          <>
            <span className="text-sm font-medium text-success">Going on now</span>
            <Button asChild><Link to={`/exam/${exam.id}/login`}>Start exam</Link></Button>
          </>
        ) : (
          <>
            <div className="text-sm sm:text-right">
              <span className="block font-semibold">{fee(exam)}</span>
              <span className="block text-xs text-muted-foreground">{open ? `Register by ${shortDate(exam.registration_end)}` : new Date(exam.registration_start) > now ? `Opens on ${shortDate(exam.registration_start)}` : 'Registration closed'}</span>
            </div>
            {open
              ? <Button asChild><Link to={`/exam/${exam.id}/register`}>Register</Link></Button>
              : <Button asChild variant="outline"><Link to={`/exam/${exam.id}/hall-ticket`}>Hall ticket</Link></Button>}
          </>
        )}
      </div>
    </li>
  );
}

const Index = () => {
  const [exams, setExams] = useState<Exam[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const load = async () => {
      const { data, error } = await supabase.from('exams').select('*');
      if (error) console.error('Error fetching exams:', error);
      setFailed(!!error);
      if (data) setExams((data as unknown as Exam[]).filter(onWebsite));
      else setExams((old) => old ?? []);
      setNow(new Date());
    };
    load();
    const timer = setInterval(load, 60000); // an exam appears here by itself when it starts
    return () => clearInterval(timer);
  }, []);

  const byDate = (a: Exam, b: Exam) => examStart(a.exam_date, a.exam_time).getTime() - examStart(b.exam_date, b.exam_time).getTime();
  const listed = (exams ?? []).filter((e) => isRunning(e, now) || canRegister(e, now) || isComing(e, now))
    .sort((a, b) => Number(isRunning(b, now)) - Number(isRunning(a, now)) || byDate(a, b));
  const next = listed[0];
  const results = (exams ?? []).filter((e) => e.results_published)
    .sort((a, b) => String(b.results_published_at).localeCompare(String(a.results_published_at))).slice(0, 5);

  return (
    <PublicLayout>
      <div className="mx-auto max-w-6xl px-4 py-10 sm:py-14">
        <div className="grid items-center gap-x-10 gap-y-2 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <div>
            <h1 className="text-3xl font-semibold sm:text-4xl lg:text-5xl">Online exams</h1>
            <p className="mt-3 max-w-xl text-muted-foreground lg:text-lg">
              Mock tests and entrance practice exams by {CENTRE.name}, Guntur. Register here, write from home, and see your marks and rank.
            </p>
          </div>
          <DeskScene className="h-60 sm:h-72 md:-my-8 md:h-[25rem]" exam={next?.exam_name} starts={next && examStart(next.exam_date, next.exam_time).getTime()} running={!!next && isRunning(next, now)} />
        </div>

        <section aria-label="Exams" className="mt-4 md:mt-8 rounded border bg-card">
          {!exams ? <Loading label="Loading exams" className="min-h-[12rem]" /> : listed.length ? (
            <ul className="arrive-list">{listed.map((exam) => <ExamRow key={exam.id} exam={exam} now={now} />)}</ul>
          ) : (
            <div className="px-6 py-12">
              <p className="font-semibold">{failed ? 'The exams could not be loaded' : 'No exams are open right now'}</p>
              <p className="mt-1 text-sm text-muted-foreground">
                {failed ? 'Check your internet connection and open this page again.' : `New exams are listed here as soon as registration opens. For details call ${CENTRE.phone}.`}
              </p>
            </div>
          )}
        </section>

        <HowToTakePart />

        <section aria-labelledby="results" className="reveal mt-14 max-w-3xl md:mt-20">
          <h2 id="results" className="text-2xl font-semibold">Results</h2>
          {results.length ? (
            <>
              <ul className="arrive-list mt-4 divide-y border-y">
                {results.map((exam) => (
                  <li key={exam.id}>
                    <Link to={`/results/${exam.id}/login`} className="flex items-baseline justify-between gap-4 py-3 text-sm hover:underline">
                      <span className="font-medium">{exam.exam_name}</span>
                      <span className="shrink-0 text-muted-foreground">{shortDate(exam.exam_date)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
              <Link to="/results" className="mt-3 inline-block text-sm font-medium underline underline-offset-4">All results</Link>
            </>
          ) : (
            <p className="mt-4 text-sm text-muted-foreground">Results are listed here after each exam is published.</p>
          )}
        </section>
      </div>
    </PublicLayout>
  );
};

export default Index;
