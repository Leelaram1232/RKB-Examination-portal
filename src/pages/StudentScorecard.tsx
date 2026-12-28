import { printPage } from '@/lib/androidApp';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Details } from '@/components/Details';
import { Logo } from '@/components/Logo';
import { PublicLayout } from '@/components/layout/PublicLayout';
import { AnswerReview, type ReviewItem } from '@/components/results/AnswerReview';
import { CENTRE } from '@/lib/centre';
import { longDate, shortDate } from '@/lib/dates';
import { StorageImage } from '@/lib/storageUrl';
import { CountUp } from '@/components/motion/CountUp';
import { cn } from '@/lib/utils';

interface SectionScore {
  correct: number;
  wrong: number;
  unanswered: number;
  marks: number;
  total_marks: number;
}

interface StudentResult {
  student: { full_name: string; date_of_birth: string; registration_number: string; photo_url?: string | null };
  exam: { exam_name: string; exam_code: string; exam_date: string; total_marks: number; passing_marks: number };
  result: {
    obtained_marks: number;
    correct_count: number;
    wrong_count: number;
    unanswered_count: number;
    is_pass: boolean;
    rank?: number | null;
    percentile?: number | null;
    section_wise_scores: Record<string, SectionScore> | null;
    calculated_at: string;
  };
  review?: ReviewItem[] | null;
}

function savedResult(): StudentResult | null {
  try {
    return JSON.parse(sessionStorage.getItem('studentResult') || 'null');
  } catch {
    return null;
  }
}

/** 12.5 stays 12.5, 12 stays 12 */
const number = (value: number) => String(Math.round(Number(value) * 100) / 100);

export default function StudentScorecard() {
  const { examId } = useParams<{ examId: string }>();
  const navigate = useNavigate();
  const [data] = useState(savedResult);

  useEffect(() => {
    if (!data?.result) navigate(`/results/${examId}/login`, { replace: true });
  }, [data, examId, navigate]);
  if (!data?.result) return null;

  const { student, exam, result, review } = data;
  const sections = Object.entries(result.section_wise_scores || {});
  const figures: [string, string][] = [
    ['Marks', `${number(result.obtained_marks)} / ${number(exam.total_marks)}`],
    ...(result.rank ? [['Rank', String(result.rank)] as [string, string]] : []),
    ...(result.percentile != null ? [['Percentile', number(result.percentile)] as [string, string]] : []),
    ['Percentage', `${exam.total_marks ? number((result.obtained_marks / exam.total_marks) * 100) : 0}%`],
  ];

  return (
    <PublicLayout>
      <div className="mx-auto max-w-4xl px-4 py-8 print:max-w-none print:p-0">
        <div className="no-print mb-5 flex flex-wrap items-center justify-between gap-3">
          <Link to="/results" className="text-sm font-medium underline underline-offset-4">All results</Link>
          <Button onClick={() => printPage('Scorecard')}>Print or save as PDF</Button>
        </div>

        <article className="arrive-self rounded-md border bg-white p-5 sm:p-8 print:border-0 print:p-0">
          <header className="flex items-center gap-4 border-b-2 border-gold pb-5">
            <Logo className="h-14 w-14" />
            <div>
              <p className="font-semibold">{CENTRE.name}</p>
              <p className="text-sm text-muted-foreground">Scorecard</p>
            </div>
          </header>

          <div className="flex flex-wrap items-start justify-between gap-6 pt-6">
            <div>
              <h1 className="text-2xl font-semibold">{exam.exam_name}</h1>
              <p className="mt-1 text-muted-foreground">{longDate(exam.exam_date)}</p>
            </div>
            <p className={cn('rounded border px-3 py-1 font-semibold', result.is_pass ? 'border-success text-success' : 'border-destructive text-destructive')}>
              {result.is_pass ? 'Passed' : 'Not passed'}
            </p>
          </div>

          <dl className="mt-6 flex flex-wrap gap-x-12 gap-y-4">
            {figures.map(([label, value]) => (
              <div key={label}>
                <dt className="text-sm text-muted-foreground">{label}</dt>
                <dd className="mt-0.5 text-2xl font-semibold tabular-nums"><CountUp value={value} /></dd>
              </div>
            ))}
          </dl>

          <div className="mt-8 flex flex-col-reverse gap-6 sm:flex-row print:flex-row">
            <Details className="flex-1" rows={[
              ['Name', student.full_name],
              ['Registration number', student.registration_number],
              ['Date of birth', shortDate(student.date_of_birth)],
              ['Marks needed to pass', number(exam.passing_marks)],
              ['Answers', `${result.correct_count} correct, ${result.wrong_count} wrong, ${result.unanswered_count} not answered`],
            ]} />
            {student.photo_url && <StorageImage src={student.photo_url} alt={student.full_name} className="h-36 w-28 rounded border object-cover" />}
          </div>

          {sections.length > 0 && (
            <div className="mt-8 overflow-x-auto">
              <table className="w-full min-w-[30rem] text-sm">
                <thead>
                  <tr className="border-b text-muted-foreground">
                    <th className="py-2 text-left font-medium">Subject</th>
                    {['Correct', 'Wrong', 'Not answered', 'Marks'].map((name) => <th key={name} className="py-2 pl-4 text-right font-medium">{name}</th>)}
                  </tr>
                </thead>
                <tbody className="tabular-nums">
                  {sections.map(([name, s]) => (
                    <tr key={name} className="border-b">
                      <th scope="row" className="py-2.5 text-left font-medium">{name}</th>
                      <td className="py-2.5 pl-4 text-right">{s.correct}</td>
                      <td className="py-2.5 pl-4 text-right">{s.wrong}</td>
                      <td className="py-2.5 pl-4 text-right">{s.unanswered}</td>
                      <td className="py-2.5 pl-4 text-right font-semibold">{number(s.marks)}{s.total_marks > 0 && ` / ${number(s.total_marks)}`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <p className="mt-8 text-xs text-muted-foreground">
            Made by computer, so it has no signature. Something wrong in this scorecard? Call {CENTRE.phone} or write to {CENTRE.email}.
          </p>
        </article>

        {!!review?.length && <AnswerReview items={review} />}
      </div>
    </PublicLayout>
  );
}
