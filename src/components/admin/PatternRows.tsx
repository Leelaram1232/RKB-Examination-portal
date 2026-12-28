import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { TYPE_NAMES, type ExamFormat, type FormatRow } from '../../../supabase/functions/_shared/examFormats';

interface Props {
  format: ExamFormat;
  rows: FormatRow[];
  /** Questions of a subject, also those that fit no line. */
  total?: (subject: string) => number;
  /** A button on every line where questions are missing. */
  onWrite?: (rows: FormatRow[]) => void;
  busy?: boolean;
}

/** The sections of the real exam, and how full they are. */
export const PatternRows = ({ format, rows, total, onWrite, busy }: Props) => (
  <ul className="arrive-list divide-y rounded border">
    {format.subjects.map((s) => {
      const mine = rows.filter((r) => r.subject === s.name);
      return (
        <li key={s.name} className="px-4 py-3">
          <p className="flex justify-between gap-3 font-medium"><span>{s.name}</span><span className="tabular-nums">{total ? total(s.name) : mine.reduce((n, r) => n + r.have, 0)} of {mine.reduce((n, r) => n + r.need, 0)}</span></p>
          {mine.map((r, i) => {
            const less = r.need - r.have;
            return (
              <div key={i} className="mt-2 grid grid-cols-[1fr_auto] items-center gap-x-3 text-sm">
                <span className="text-muted-foreground">{mine.length > 1 && `Section ${'ABCD'[i]}: `}{TYPE_NAMES[r.type]}, {r.marks} mark{r.marks === 1 ? '' : 's'}</span>
                <span className="flex items-center gap-3">
                  <span className={cn('tabular-nums', less === 0 ? 'text-success' : less < 0 && 'text-warning')}>{less < 0 ? `${-less} too many` : less ? `${less} missing` : 'complete'}</span>
                  {onWrite && less > 0 && <Button size="sm" variant="outline" className="h-8" disabled={busy} onClick={() => onWrite([r])} aria-label={`Write ${less} for ${s.name}, ${TYPE_NAMES[r.type]}, ${r.marks} marks`}>Write {less}</Button>}
                </span>
                <span className="col-span-2 mt-1.5 h-1 overflow-hidden rounded bg-secondary" aria-hidden="true"><span className={cn('block h-full origin-left transition-transform duration-500 ease-out', less < 0 ? 'bg-warning' : 'bg-gold')} style={{ transform: `scaleX(${Math.min(1, r.have / r.need)})` }} /></span>
              </div>
            );
          })}
        </li>
      );
    })}
  </ul>
);
