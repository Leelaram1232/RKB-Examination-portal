import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Loading } from '@/components/Loading';
import { PublicLayout } from '@/components/layout/PublicLayout';
import { shortDate } from '@/lib/dates';
import { supabase } from '@/lib/supabase';

interface PublishedExam {
  id: string;
  exam_name: string;
  exam_date: string;
  results_published_at: string | null;
  app_test_id: string | null;
  public_registration: boolean | null;
}

export default function Results() {
  const [exams, setExams] = useState<PublishedExam[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    supabase.from('exams').select('*').eq('results_published', true).order('results_published_at', { ascending: false }).then(({ data, error }) => {
      setFailed(!!error);
      // Results of exams only for the RKB app are shown in the app.
      setExams(((data ?? []) as unknown as PublishedExam[]).filter((e) => !e.app_test_id || e.public_registration));
    });
  }, []);

  return (
    <PublicLayout>
      <div className="mx-auto max-w-4xl px-4 py-10 sm:py-14">
        <h1 className="text-3xl font-semibold">Results</h1>
        <p className="mt-3 max-w-xl text-muted-foreground">Open your exam and log in with your email and date of birth to see your marks, rank and answers.</p>

        <section aria-label="Published results" className="mt-8 rounded-md border bg-card">
          {!exams ? <Loading className="min-h-[12rem]" /> : exams.length ? (
            <ul className="arrive-list divide-y">
              {exams.map((exam) => (
                <li key={exam.id} className="flex flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6">
                  <div>
                    <h2 className="font-semibold">{exam.exam_name}</h2>
                    <p className="mt-0.5 text-sm text-muted-foreground">
                      Exam on {shortDate(exam.exam_date)}{exam.results_published_at && `, results on ${shortDate(exam.results_published_at)}`}
                    </p>
                  </div>
                  <Button asChild variant="outline"><Link to={`/results/${exam.id}/login`}>See my result</Link></Button>
                </li>
              ))}
            </ul>
          ) : (
            <div className="px-6 py-12">
              <p className="font-semibold">{failed ? 'The results could not be loaded' : 'No results yet'}</p>
              <p className="mt-1 text-sm text-muted-foreground">
                {failed ? 'Check your internet connection and open this page again.' : 'Each exam is listed here when its results are published.'}
              </p>
            </div>
          )}
        </section>
      </div>
    </PublicLayout>
  );
}
