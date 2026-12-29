import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { MathRenderer } from '@/components/exam/MathRenderer';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { supabase } from '@/integrations/supabase/client';
import { cn } from '@/lib/utils';
import { answerKey, optionLetters, parseNumber } from '../../../supabase/functions/_shared/scoring';

interface Question { id: string; question_number: number; question_type?: string | null; correct_option?: string | null; correct_answer?: string | null; marks: number; section_name: string }
interface Props { question: Question; sections: string[]; subjectId: (section: string) => string | undefined; onSaved: (changes: Partial<Question>) => void }

/** Answer, marks and section, right in the list. */
export function QuickEdit({ question: q, sections, subjectId, onSaved }: Props) {
  const [open, setOpen] = useState(false);
  const numerical = q.question_type === 'NUMERICAL', multi = q.question_type === 'MULTI';
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" title="Change answer, marks or section" aria-label={`Change the answer of question ${q.question_number}`} className="min-h-8 rounded bg-primary/10 px-2 py-1 font-mono text-primary transition-shadow hover:shadow-[0_0_0_2px_hsl(var(--gold))]">
          {numerical ? <MathRenderer content={q.correct_answer ?? '-'} /> : answerKey(q as never) || '-'}
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-72" align="end">{open && <Fields {...{ q, sections, subjectId, numerical, multi }} onSaved={(c) => { onSaved(c); setOpen(false); }} />}</PopoverContent>
    </Popover>
  );
}

function Fields({ q, sections, subjectId, numerical, multi, onSaved }: { q: Question; sections: string[]; numerical: boolean; multi: boolean } & Pick<Props, 'subjectId' | 'onSaved'>) {
  const [answer, setAnswer] = useState(numerical ? q.correct_answer ?? '' : optionLetters(multi ? q.correct_answer : q.correct_option ?? q.correct_answer));
  const [marks, setMarks] = useState(String(q.marks));
  const [section, setSection] = useState(q.section_name);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    if (numerical && !/\||\bto\b/i.test(answer) && parseNumber(answer) === null) { toast.error('The answer must be a number'); return; }
    if (!answer) { toast.error('Choose the answer'); return; }
    if (!(Number(marks) > 0)) { toast.error('The marks must be more than 0'); return; }
    const subject = section !== q.section_name && subjectId(section);
    const changes = {
      ...(numerical ? { correct_answer: answer.trim() } : multi ? { correct_answer: answer.split('').join(',') } : { correct_option: answer }),
      marks: Number(marks), section_name: section, ...(subject ? { subject_id: subject } : {}),
    };
    setBusy(true);
    const { error } = await supabase.from('questions').update(changes as never).eq('id', q.id);
    setBusy(false);
    if (error) { toast.error('The change was not saved'); console.error(error); return; }
    toast.success(`Question ${q.question_number} saved`);
    onSaved(changes);
  };
  const tap = (l: string) => setAnswer((a) => (!multi ? l : [...new Set(a.includes(l) ? a.replace(l, '') : a + l)].sort().join('')));

  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <div className="space-y-1.5">
        <Label htmlFor="qe-answer">{multi ? 'Correct options' : 'Correct answer'}</Label>
        {numerical ? <Input id="qe-answer" autoFocus value={answer} onChange={(e) => setAnswer(e.target.value)} />
          : <div className="grid grid-cols-4 gap-2">{'ABCD'.split('').map((l) => (
            <button key={l} type="button" aria-pressed={answer.includes(l)} onClick={() => tap(l)} className={cn('h-10 rounded border text-sm font-semibold transition-transform active:scale-95', answer.includes(l) ? 'border-foreground bg-foreground text-background' : 'hover:bg-muted')}>{l}</button>
          ))}</div>}
      </div>
      <div className="grid grid-cols-[5rem_1fr] gap-3">
        <div className="space-y-1.5"><Label htmlFor="qe-marks">Marks</Label><Input id="qe-marks" type="number" min={0} step="any" value={marks} onChange={(e) => setMarks(e.target.value)} /></div>
        <div className="space-y-1.5"><Label htmlFor="qe-section">Section</Label>
          <select id="qe-section" value={section} onChange={(e) => setSection(e.target.value)} className="h-10 w-full rounded-md border bg-background px-2 text-sm">
            {[...new Set([q.section_name, ...sections])].map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
      </div>
      <Button type="submit" size="sm" className="w-full" disabled={busy}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Save</Button>
    </form>
  );
}
