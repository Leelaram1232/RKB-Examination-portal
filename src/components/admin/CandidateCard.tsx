import { useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2, PencilRuler, RefreshCw, Trash2, Wand2 } from 'lucide-react';
import { QuestionPreviewCard } from '@/components/admin/QuestionPreviewCard';
import { PictureNeeded } from '@/components/admin/PictureNeeded';
import { MathRenderer } from '@/components/exam/MathRenderer';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { dbType, mentionsFigure, needsPicture, type Candidate, type Check } from '@/lib/aiQuestions';
import { drawFigure } from '@/lib/figures';
import { cn } from '@/lib/utils';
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
  /** The AI draws its diagram again. */
  onDraw: (wish: string) => Promise<void>;
}

/** One question waiting to be saved: tick it, check its answer, edit or remove it. */
export function CandidateCard({ question: c, number, busy, onChange, onCheck, onRemove, onDraw }: Props) {
  const [drawing, setDrawing] = useState(false);
  const [wish, setWish] = useState<string | null>(null);
  const draw = async (text = '') => { setWish(null); setDrawing(true); try { await onDraw(text); } finally { setDrawing(false); } };
  const wanted = needsPicture(c);
  const answer = (c.check.status === 'differs' || c.check.status === 'unsure') && c.check.answer;
  const type = dbType(c), letters = type === 'NUMERICAL' ? '' : optionLetters(answer || '');
  const usable = answer && (type === 'NUMERICAL' || (type === 'MULTI' ? letters : letters.length === 1));
  const fix = () => onChange({ ...(type === 'NUMERICAL' ? { correctAnswer: answer as string } : type === 'MULTI' ? { correctAnswer: letters } : { correctOption: letters }), solution: '', check: { status: 'fixed' }, selected: c.isValid });
  return (
    <div className="space-y-2 rounded border p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Checkbox checked={c.selected} disabled={wanted} title={wanted ? 'Add its picture first' : undefined} aria-label="Use this question" onCheckedChange={(on) => onChange({ selected: on === true })} />
        {number && <span className="font-semibold">{number}.</span>}
        {c.from && <Badge variant="secondary">From {c.from}</Badge>}
        {(!c.from || c.writer || c.check.status !== 'unchecked') && <CheckBadge check={c.check} writer={c.writer} />}
        {c.unclear && <Badge variant="outline" className="border-warning"><AlertTriangle className="mr-1 h-3 w-3" />{c.optionsByAi ? `Option ${c.optionsByAi} written by AI: compare with the PDF` : 'Hard to read: compare with the PDF'}</Badge>}
        {wanted && <Badge variant="destructive">Needs a picture</Badge>}
        <div className="ml-auto flex flex-wrap gap-1">
          {usable && <Button size="sm" variant="outline" disabled={busy} onClick={fix}><Wand2 className="mr-1 h-4 w-4" />Fix: use {type === 'NUMERICAL' ? answer : letters.split('').join(', ')}</Button>}
          <Button size="sm" variant="ghost" disabled={busy || c.check.status === 'checking' || !(c.correctOption || c.correctAnswer)} onClick={onCheck}><RefreshCw className="mr-1 h-4 w-4" />{c.writer ? 'Check again' : 'Check the answer'}</Button>
          <Button size="sm" variant="ghost" aria-label="Remove this question" onClick={onRemove}><Trash2 className="h-4 w-4" /></Button>
        </div>
      </div>
      {'note' in c.check && c.check.status !== 'agrees' && c.check.note && <p className="text-sm text-warning">AI: {c.check.note}</p>}
      {c.figure && !c.imageUrl && (
        <div className="space-y-2 rounded border bg-muted/30 p-3">
          <img className={cn('mx-auto max-h-72 max-w-full rounded border bg-white transition-opacity', drawing && 'opacity-40')} alt="Diagram for this question" src={`data:image/svg+xml;utf8,${encodeURIComponent(drawFigure(c.figure))}`} />
          {wish === null ? (
            <div className="flex flex-wrap justify-center gap-2">
              <Button size="sm" variant="outline" disabled={busy || drawing} onClick={() => setWish('')}>{drawing ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <PencilRuler className="mr-1.5 h-4 w-4" />}{drawing ? 'Drawing' : 'Draw again'}</Button>
              <Button size="sm" variant="outline" disabled={drawing} onClick={() => onChange({ figure: null, figureFailed: true, selected: false })}>Use my own picture</Button>
              <Button size="sm" variant="ghost" disabled={drawing} onClick={() => onChange({ figure: null, figureFailed: mentionsFigure(c.questionText), ...(mentionsFigure(c.questionText) ? { selected: false } : {}) })}><Trash2 className="mr-1.5 h-4 w-4" />Remove</Button>
            </div>
          ) : (
            <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); void draw(wish); }}>
              <Input autoFocus className="min-w-0 flex-1 basis-52" maxLength={300} value={wish} onChange={(e) => setWish(e.target.value)} aria-label="What is wrong with the diagram" placeholder="What is wrong? For example: the angle must be 60° (optional)" />
              <Button type="submit" size="sm" className="h-10">Draw again</Button>
              <Button type="button" size="sm" variant="ghost" className="h-10" onClick={() => setWish(null)}>Cancel</Button>
            </form>
          )}
        </div>
      )}
      {wanted && (
        <PictureNeeded
          questionText={c.questionText} options={c.questionType === 'FILL_BLANK' ? [] : [c.optionA, c.optionB, c.optionC, c.optionD]} note={c.pictureNote} busy={busy} drawing={drawing}
          onDraw={() => void draw()} onNotNeeded={() => onChange({ figureFailed: false, selected: c.isValid })}
          onPicture={(imageUrl) => onChange({ imageUrl, figure: null, figureFailed: false, selected: c.isValid && ['agrees', 'edited', 'fixed'].includes(c.check.status) })}
        />
      )}
      <QuestionPreviewCard question={number ? { ...c, questionNumber: number } : c} sectionName={c.sectionName || ''} onUpdate={(u) => onChange({ ...u, figure: u.imageUrl ? null : c.figure, figureFailed: c.figureFailed && !u.imageUrl, unclear: false, check: { status: 'edited' }, selected: u.isValid && (!c.figureFailed || !!u.imageUrl) })} />
      {c.solution && (
        <details className="text-sm">
          <summary className="cursor-pointer font-medium">Solution</summary>
          <div className="mt-2 whitespace-pre-wrap"><MathRenderer content={c.solution} /></div>
        </details>
      )}
    </div>
  );
}
