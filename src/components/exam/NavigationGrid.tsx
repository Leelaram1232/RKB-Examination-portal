import { memo, useCallback, useLayoutEffect, useRef } from 'react';
import { calm } from '@/lib/motion';
import { cn } from '@/lib/utils';

export type QuestionStatus =
  | 'not_visited'
  | 'not_answered'
  | 'answered'
  | 'marked_for_review'
  | 'answered_marked';

interface NavigationGridProps {
  totalQuestions: number;
  currentQuestion: number;
  questionStatuses: Map<number, QuestionStatus>;
  onNavigate: (questionNumber: number) => void;
}

// The colours students know from the real entrance exams.
const STATUS: Record<QuestionStatus, { label: string; style: string }> = {
  answered: { label: 'Answered', style: 'bg-green-700 text-white border-green-700' },
  not_answered: { label: 'Not answered', style: 'bg-red-600 text-white border-red-600' },
  not_visited: { label: 'Not visited', style: 'bg-white text-foreground border-input' },
  marked_for_review: { label: 'Marked for review', style: 'bg-purple-700 text-white border-purple-700' },
  answered_marked: { label: 'Answered and marked', style: 'bg-purple-700 text-white border-purple-700' },
};

const Dot = () => <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border border-white bg-green-500" />;

/** One number. It turns over when its answer changes, and only this one is drawn again. */
const Tile = memo(function Tile({ n, status, current, open }: { n: number; status: QuestionStatus; current: boolean; open: (n: number) => void }) {
  const el = useRef<HTMLButtonElement>(null), was = useRef(status);
  useLayoutEffect(() => {
    // Only looking at a question is not worth a movement.
    const turns = was.current !== status && !(was.current === 'not_visited' && status === 'not_answered');
    was.current = status;
    if (turns && !calm()) el.current?.animate([{ transform: 'perspective(260px) rotateX(-95deg)' }, { transform: 'perspective(260px) rotateX(14deg)', offset: 0.7 }, { transform: 'none' }], { duration: 380, easing: 'ease-out' });
  }, [status]);
  return (
    <button
      ref={el}
      type="button"
      onClick={() => open(n)}
      aria-label={`Question ${n}, ${STATUS[status].label.toLowerCase()}`}
      aria-current={current || undefined}
      className={cn(
        'relative h-9 w-10 rounded-sm border text-sm font-medium tabular-nums hover:opacity-85',
        STATUS[status].style,
        current && 'outline outline-2 outline-offset-2 outline-foreground'
      )}
    >
      {n}
      {status === 'answered_marked' && <Dot />}
    </button>
  );
});

export function NavigationGrid({ totalQuestions, currentQuestion, questionStatuses, onNavigate }: NavigationGridProps) {
  const latest = useRef(onNavigate);
  latest.current = onNavigate;
  const open = useCallback((n: number) => latest.current(n), []);
  const statuses = Array.from({ length: totalQuestions }, (_, i) => questionStatuses.get(i + 1) || 'not_visited');

  return (
    <>
      <ul className="space-y-1.5 border-b p-4 text-sm">
        {(Object.keys(STATUS) as QuestionStatus[]).map((key) => (
          <li key={key} className="flex items-center gap-2.5">
            <span className={cn('relative flex h-6 w-7 items-center justify-center rounded-sm border text-xs font-medium tabular-nums', STATUS[key].style)}>
              {statuses.filter((s) => s === key).length}
              {key === 'answered_marked' && <Dot />}
            </span>
            {STATUS[key].label}
          </li>
        ))}
      </ul>
      <div className="grid min-h-0 flex-1 auto-rows-min grid-cols-[repeat(auto-fill,2.5rem)] gap-2 overflow-y-auto p-4">
        {statuses.map((status, i) => (
          <Tile key={i} n={i + 1} status={status} current={i + 1 === currentQuestion} open={open} />
        ))}
      </div>
    </>
  );
}
