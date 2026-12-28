import { Link } from 'react-router-dom';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import type { BankSection } from '@/lib/questionBank';
import { EXAM_FORMATS, TYPE_NAMES, type FormatRow } from '../../../supabase/functions/_shared/examFormats';

interface Props {
  examId: string;
  sections: BankSection[];
  total: number;
  /** null = all sections */
  value: string | null;
  onChange: (section: string | null) => void;
  rows?: FormatRow[];
  /** Only for an exam without a pattern: which one to compare with. Nothing is saved. */
  compare?: { value: string; onChange: (id: string) => void };
}

/** One button for each section, with how full it is. */
export function SectionTabs({ examId, sections, total, value, onChange, rows, compare }: Props) {
  const lines = rows?.filter((r) => value === null || r.subject === value) ?? [];
  const missing = lines.reduce((n, r) => n + Math.max(0, r.need - r.have), 0);
  const tab = (name: string | null, count: string, over = false) => (
    <button key={name ?? ''} type="button" aria-pressed={value === name} onClick={() => onChange(name)}
      className={cn('min-h-11 rounded border px-3.5 py-1.5 text-left text-sm transition-colors', value === name ? 'border-primary bg-primary text-primary-foreground' : 'bg-card hover:bg-muted', over && value !== name && 'border-warning')}>
      <span className="font-medium">{name ?? 'All'}</span> <span className="tabular-nums opacity-80">{count}</span>
    </button>
  );
  return (
    <div className="space-y-3">
      {sections.length > 1 && (
        <div role="group" aria-label="Section" className="flex flex-wrap gap-2">
          {sections.map((s) => tab(s.name, s.need ? `${s.count} of ${s.need}` : `${s.count}`, !!s.need && s.count > s.need))}
          {tab(null, String(total))}
        </div>
      )}
      {value !== null && lines.length > 0 && (
        <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
          {lines.map((r, i) => (
            <span key={i}>{TYPE_NAMES[r.type]}, {r.marks} mark{r.marks === 1 ? '' : 's'}: <span className={cn('tabular-nums', r.have === r.need ? 'text-success' : 'text-foreground')}>{r.have} of {r.need}</span></span>
          ))}
          {missing > 0 && <Link className="font-medium text-foreground underline underline-offset-4" to={`/admin/questions/generate?exam=${examId}`}>Write {missing} missing</Link>}
        </p>
      )}
      {compare && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
          <label htmlFor="compare" className="text-muted-foreground">See what is extra or missing for</label>
          <Select value={compare.value} onValueChange={compare.onChange}>
            <SelectTrigger id="compare" className="h-10 w-full sm:w-72"><SelectValue placeholder="Choose the exam pattern" /></SelectTrigger>
            <SelectContent>{EXAM_FORMATS.map((f) => <SelectItem key={f.id} value={f.id}>{f.name}</SelectItem>)}</SelectContent>
          </Select>
        </div>
      )}
    </div>
  );
}
