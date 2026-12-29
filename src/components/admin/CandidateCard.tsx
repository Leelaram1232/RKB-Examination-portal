import { AlertTriangle, CheckCircle2, Loader2, RefreshCw, Trash2, Wand2 } from 'lucide-react';
import { QuestionPreviewCard } from '@/components/admin/QuestionPreviewCard';
import { MathRenderer } from '@/components/exam/MathRenderer';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { dbType, mentionsFigure, type Candidate, type Check } from '@/lib/aiQuestions';
import { drawFigure } from '@/lib/figures';
import { optionLetters } from '../../../supabase/functions/_shared/scoring';

function CheckBadge({ check, writer }: { check: Check; writer: string }) {
  switch (check.status) {
    case 'checking': return <Badge variant="outline"><Loader2 className="mr-1 h-3 w-3 animate-spin" />Second AI is solving it</Badge>;
    case 'agrees': return <Badge className="bg-success"><CheckCircle2 className="mr-1 h-3 w-3" />{check.independent ? 'Second AI got the same answer' : 'Same AI solved it again: same answer'}</Badge>;
    case 'differs': return <Badge variant="destructive"><AlertTriangle className="mr-1 h-3 w-3" />Second AI got {check.answer}</Badge>;
    case 'unsure': return <Badge variant="outline" className="border-warning"><AlertTriangle className="mr-1 h-3 w-3" />The AI is not sure</Badge>;
    case 'fixed': return <Badge className="bg-success"><CheckCircle2 className="mr-1 h-3 w-3" />Changed to the AI's answer</Badge>;
    case 'edited': return <Badge variant="secondary">Edited by you</Badge>;
    default: return writer ? <Badge variant="outline" className="border-warning">Answer by AI, not checked</Badge> : null;
  }
}

interface Props {
  question: Candidate;
  /** Its number in the list, when the teacher can refer to it. */
  number?: number;
  busy: boolean;
  onChange: (change: Partial<Candidate>) => void;
  onCheck: () => void;
  onRemove: () => void;
}

/** One question waiting to be saved: tick it, check its answer, edit or remove it. */
export function CandidateCard({ question: c, number, busy, onChange, onCheck, onRemove }: Props) {
  const answer = (c.check.status === 'differs' || c.check.status === 'unsure') && c.check.answer;
  const type = dbType(c), letters = type === 'NUMERICAL' ? '' : optionLetters(answer || '');
  const usable = answer && (type === 'NUMERICAL' || (type === 'MULTI' ? letters : letters.length === 1));
  const fix = () => onChange({ ...(type === 'NUMERICAL' ? { correctAnswer: answer as string } : type === 'MULTI' ? { correctAnswer: letters } : { correctOption: letters }), solution: '', check: { status: 'fixed' }, selected: c.isValid });
  return (
    <div className="space-y-2 rounded border p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Checkbox checked={c.selected} aria-label="Use this question" onCheckedChange={(on) => onChange({ selected: on === true })} />
        {number && <span className="font-semibold">{number}.</span>}
        {c.from && <Badge variant="secondary">From {c.from}</Badge>}
        {(!c.from || c.writer || c.check.status !== 'unchecked') && <CheckBadge check={c.check} writer={c.writer} />}
        {c.unclear && <Badge variant="outline" className="border-warning"><AlertTriangle className="mr-1 h-3 w-3" />Hard to read: compare with the PDF</Badge>}
        {c.figureFailed && !c.imageUrl && <Badge variant="destructive">Needs a picture: edit and upload one</Badge>}
        <div className="ml-auto flex flex-wrap gap-1">
          {usable && <Button size="sm" variant="outline" disabled={busy} onClick={fix}><Wand2 className="mr-1 h-4 w-4" />Fix: use {type === 'NUMERICAL' ? answer : letters.split('').join(', ')}</Button>}
          <Button size="sm" variant="ghost" disabled={busy || c.check.status === 'checking' || !(c.correctOption || c.correctAnswer)} onClick={onCheck}><RefreshCw className="mr-1 h-4 w-4" />{c.writer ? 'Check again' : 'Check the answer'}</Button>
          <Button size="sm" variant="ghost" aria-label="Remove this question" onClick={onRemove}><Trash2 className="h-4 w-4" /></Button>
        </div>
      </div>
      {'note' in c.check && c.check.status !== 'agrees' && c.check.note && <p className="text-sm text-warning">AI: {c.check.note}</p>}
      {c.figure && !c.imageUrl && (
        <div className="relative mx-auto w-fit">
          <img className="max-h-64 rounded border bg-white" alt="Diagram for this question" src={`data:image/svg+xml;utf8,${encodeURIComponent(drawFigure(c.figure))}`} />
          <Button size="sm" variant="ghost" className="absolute right-1 top-1" aria-label="Remove the diagram" onClick={() => onChange({ figure: null, figureFailed: mentionsFigure(c.questionText) })}><Trash2 className="h-4 w-4" /></Button>
        </div>
      )}
      <QuestionPreviewCard question={number ? { ...c, questionNumber: number } : c} sectionName={c.sectionName || ''} onUpdate={(u) => onChange({ ...u, figure: c.figure, figureFailed: c.figureFailed, unclear: false, check: { status: 'edited' }, selected: u.isValid })} />
      {c.solution && (
        <details className="text-sm">
          <summary className="cursor-pointer font-medium">Solution</summary>
          <div className="mt-2 whitespace-pre-wrap"><MathRenderer content={c.solution} /></div>
        </details>
      )}
    </div>
  );
}
