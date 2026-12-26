import { useMemo, useState } from 'react';
import { CheckCircle2, XCircle, MinusCircle } from 'lucide-react';
import { MathRenderer } from '@/components/exam/MathRenderer';
import { Button } from '@/components/ui/button';

export interface ReviewItem {
  question_number: number;
  section_name: string;
  question_type: string;
  question_text: string;
  question_text_alt?: string | null;
  options: Record<'A' | 'B' | 'C' | 'D', string | null>;
  image_url: string | null;
  your_answer: string | null;
  correct_answer: string | null;
  status: 'correct' | 'partial' | 'wrong' | 'unanswered';
  marks: number;
  explanation: string | null;
}

const FILTERS = ['all', 'wrong', 'unanswered', 'partial', 'correct'] as const;

const statusStyle = {
  correct: { icon: CheckCircle2, cls: 'border-success/40 bg-success/10', text: 'text-success', label: 'Correct' },
  partial: { icon: CheckCircle2, cls: 'border-warning/40 bg-warning/10', text: 'text-warning', label: 'Partly correct' },
  wrong: { icon: XCircle, cls: 'border-destructive/40 bg-destructive/10', text: 'text-destructive', label: 'Wrong' },
  unanswered: { icon: MinusCircle, cls: 'border-border bg-muted', text: 'text-muted-foreground', label: 'Not answered' },
};

/** Question-by-question review shown on the scorecard (when the exam allows it). */
export function AnswerReview({ items }: { items: ReviewItem[] }) {
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>('all');
  const shown = useMemo(() => (filter === 'all' ? items : items.filter((i) => i.status === filter)), [items, filter]);
  const counts = useMemo(
    () => ({ all: items.length, ...Object.fromEntries(FILTERS.slice(1).map((f) => [f, items.filter((i) => i.status === f).length])) }),
    [items],
  ) as Record<(typeof FILTERS)[number], number>;

  return (
    <section className="max-w-4xl mx-auto mt-8 print:hidden" aria-labelledby="answer-review-title">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <h2 id="answer-review-title" className="text-xl font-bold">Answer Review</h2>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Filter questions">
          {FILTERS.filter((f) => f !== 'partial' || counts.partial > 0).map((f) => (
            <Button key={f} size="sm" variant={filter === f ? 'default' : 'outline'} onClick={() => setFilter(f)} aria-pressed={filter === f}>
              {f[0].toUpperCase() + f.slice(1)} ({counts[f]})
            </Button>
          ))}
        </div>
      </div>

      <ol className="space-y-4">
        {shown.map((q) => {
          const s = statusStyle[q.status];
          const Icon = s.icon;
          return (
            <li key={q.question_number} className={`rounded-lg border p-4 ${s.cls}`}>
              <div className="flex items-center justify-between gap-2 mb-2 text-sm">
                <span className="font-semibold">Q{q.question_number} · {q.section_name}</span>
                <span className={`flex items-center gap-1 font-medium ${s.text}`}>
                  <Icon className="w-4 h-4" aria-hidden /> {s.label} ({q.marks > 0 ? '+' : ''}{q.marks})
                </span>
              </div>
              <MathRenderer content={q.question_text} className="text-sm" />
              {q.question_text_alt && <MathRenderer content={q.question_text_alt} className="text-sm text-muted-foreground mt-1" />}
              {q.image_url && <img src={q.image_url} alt={`Diagram for question ${q.question_number}`} className="max-h-56 my-2 bg-white rounded" />}

              {q.question_type !== 'NUMERICAL' ? (
                <ul className="grid sm:grid-cols-2 gap-2 mt-3 text-sm">
                  {(['A', 'B', 'C', 'D'] as const).filter((k) => q.options[k]).map((k) => {
                    const isKey = !!q.correct_answer?.includes(k); // "B", or "A, C" when several are correct
                    const isYours = !!q.your_answer?.includes(k);
                    return (
                      <li
                        key={k}
                        className={`rounded border px-2 py-1 bg-white ${isKey ? 'border-success ring-1 ring-success' : isYours ? 'border-destructive/40' : ''}`}
                      >
                        <span className="font-semibold mr-1">{k}.</span>
                        <MathRenderer content={q.options[k] || ''} className="inline" />
                        {isKey && <span className="ml-1 text-xs text-success">(correct)</span>}
                        {isYours && (!isKey || q.question_type === 'MULTI') && (
                          <span className={`ml-1 text-xs ${isKey ? 'text-success' : 'text-destructive'}`}>(your answer)</span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="mt-3 text-sm">
                  Your answer: <strong>{q.your_answer ?? '—'}</strong> · Correct answer: <strong>{q.correct_answer ?? '—'}</strong>
                </p>
              )}

              {q.explanation && (
                <details className="mt-3 text-sm">
                  <summary className="cursor-pointer font-medium">Solution</summary>
                  <MathRenderer content={q.explanation} className="mt-2 whitespace-pre-wrap" />
                </details>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
