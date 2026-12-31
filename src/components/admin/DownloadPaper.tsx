import { lazy, Suspense, useEffect, useId, useState } from 'react';
import { Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import { FileDown, Loader2, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import { SheetNames } from '@/components/admin/SheetNames';
import { SolutionWriter } from '@/components/admin/SolutionWriter';
import { forTeachers, paperSections, printedAnswer, readOptions, SETS, tiedQuestion, type PaperOptions } from '@/lib/paper';
import { loadPaper, type Paper } from '@/lib/paperData';
import { cn } from '@/lib/utils';

const PaperPreview = lazy(() => import('./PaperPreview'));

function Toggle({ title, help, on, onChange }: { title: string; help: string; on: boolean; onChange: (on: boolean) => void }) {
  const id = useId();
  return (
    <label htmlFor={id} className="flex cursor-pointer items-center justify-between gap-4 py-3">
      <span>
        <span className="block text-sm font-medium">{title}</span>
        <span id={`${id}-help`} className="block text-sm text-muted-foreground">{help}</span>
      </span>
      <Switch id={id} aria-describedby={`${id}-help`} checked={on} onCheckedChange={onChange} />
    </label>
  );
}

function Choice<T extends string | number | boolean>({ title, value, items, onChange }: { title: string; value: T; items: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div role="group" aria-label={title} className="min-w-0">
      <p className="mb-1.5 text-sm font-medium">{title}</p>
      <div className="grid grid-cols-2 rounded-md border p-0.5">
        {items.map(([v, label]) => (
          <button
            key={String(v)} type="button" aria-pressed={v === value} onClick={() => onChange(v)}
            className={cn('min-h-10 rounded px-2 text-sm transition-colors', v === value ? 'bg-primary font-medium text-primary-foreground' : 'text-muted-foreground hover:text-foreground')}
          >{label}</button>
        ))}
      </div>
    </div>
  );
}

/** Asks what goes into the paper. For a new paper the answers are always off, so students never get them by mistake. */
export function PaperDialog({ examId, open, onClose, onMake, start, known, onChanged }: { examId: string; open: boolean; onClose: () => void; onMake: (o: PaperOptions) => void; start?: PaperOptions; known?: Paper; /** Solutions were written: the paper has to be loaded again. */ onChanged?: () => void }) {
  const [o, setO] = useState<PaperOptions>(() => readOptions(new URLSearchParams()));
  const [paper, setPaper] = useState<Paper | null>(null);
  const [failed, setFailed] = useState(false);
  const [writing, setWriting] = useState(false);
  const set = (change: Partial<PaperOptions>) => setO((was) => ({ ...was, ...change }));

  useEffect(() => {
    if (!open) return;
    setO(start ?? { ...readOptions(new URLSearchParams()), notes: true, who: 'all', spare: 5 });
    setFailed(false);
    if (known) return setPaper(known);
    setPaper(null);
    let here = true;
    loadPaper(examId).then((p) => here && setPaper(p), () => here && setFailed(true));
    return () => { here = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when it is opened
  }, [open, examId]);

  const questions = paper?.questions ?? [], missing = questions.filter((q) => !printedAnswer(q)).length, unsolved = questions.filter((q) => !q.explanation?.trim()).length;
  const marks = questions.reduce((sum, q) => sum + Number(q.marks || 0), 0);
  const tied = o.sets.some((s) => s !== 'A') ? paperSections(questions).flatMap((s) => s.questions).filter(tiedQuestion).map((q) => q.no) : [];
  const make = () => {
    onClose();
    onMake({ ...o, mix: o.mix && o.sets.some((s) => s !== 'A'), notes: o.notes && !!paper?.exam.instructions?.trim(), second: o.second && questions.some((q) => q.question_text_alt) });
  };

  return (
    <Dialog open={open} onOpenChange={(on) => !on && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Download question paper</DialogTitle>
          <DialogDescription>{paper ? `${paper.exam.exam_name}, ${questions.length} question${questions.length === 1 ? '' : 's'}` : failed ? 'The questions could not be loaded.' : 'Loading the questions'}</DialogDescription>
        </DialogHeader>
        <div className="divide-y border-y">
          <Toggle title="Key sheet" help="A last page with all the answers in the teacher copy." on={o.key} onChange={(key) => set({ key })} />
          <Toggle title="Answers with questions" help="The correct answer is marked in each question." on={o.answers} onChange={(answers) => set({ answers })} />
          <Toggle title="Solutions" help="The answer and the worked solution are written below each question." on={o.solutions} onChange={(solutions) => set({ solutions })} />
        </div>
        <p role="status" className={cn('rounded-md px-3 py-2 text-sm', forTeachers(o) ? 'bg-gold/15' : 'bg-muted')}>
          {o.key || o.answers ? 'Teacher copy. Every page says that it is not for students.' : o.solutions ? 'Solution paper. Give it to students only after the exam.' : 'Questions only. This paper has no answers in it.'}
          <span className="block">You can also save the question paper, the solution paper and the key sheet one by one.</span>
          {forTeachers(o) && missing > 0 && <strong className="block font-medium">{missing} question{missing === 1 ? ' has' : 's have'} no answer saved.</strong>}
          {unsolved > 0 && <strong className="block font-medium">{unsolved === questions.length ? 'No question of this exam has a solution saved.' : `${unsolved} question${unsolved === 1 ? ' has' : 's have'} no solution saved.`}</strong>}
        </p>
        {unsolved > 0 && <Button variant="outline" onClick={() => setWriting(true)}><Sparkles className="mr-2 h-4 w-4" />Write the missing solutions</Button>}
        <div className="grid grid-cols-1 gap-4 min-[420px]:grid-cols-2">
          <div className="min-[420px]:col-span-2"><Choice title="Page direction" value={o.wide} items={[[false, 'Vertical'], [true, 'Horizontal']]} onChange={(wide) => set({ wide })} /></div>
          <Choice title="Columns" value={o.columns} items={[[2, 'Two'], [1, 'One']]} onChange={(columns) => set({ columns })} />
          <Choice title="Text size" value={o.large} items={[[false, 'Normal'], [true, 'Large']]} onChange={(large) => set({ large })} />
        </div>
        <div className="min-w-0 divide-y border-t">
          <Toggle title="Paper sets" help="Two to four papers with the same questions in another order. Leave it off for one paper." on={o.sets.length > 0} onChange={(on) => set({ sets: on ? ['A', 'B'] : [], mix: on && o.mix })} />
          {o.sets.length > 0 && <div role="group" aria-label="Sets to make" className="py-3">
          <div className="grid grid-cols-4 gap-2">
            {SETS.map((s) => {
              const on = o.sets.includes(s);
              return <button key={s} type="button" aria-pressed={on} aria-label={`Set ${s}`} onClick={() => set({ sets: SETS.filter((x) => (x === s ? !on : o.sets.includes(x))) })} className={cn('min-h-11 rounded-md border text-base font-semibold transition-colors', on ? 'border-primary bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground')}>{s}</button>;
            })}
          </div>
          {tied.length > 0 && <p role="alert" className="mt-2 rounded-md bg-gold/15 px-3 py-2 text-sm">Question {tied.slice(0, 8).join(', ')}{tied.length > 8 ? ` and ${tied.length - 8} more` : ''} may belong to the question beside it. In sets B, C and D they can be apart. Check them.</p>}
          </div>}
          {o.sets.some((s) => s !== 'A') && <Toggle title="Mix the options too" help='A to D change places. Options like "None of these" stay.' on={o.mix} onChange={(mix) => set({ mix })} />}
          <Toggle title="OMR answer sheet" help="For an exam on paper. Keep it on when you print the question papers too: both get the same print number." on={o.omr} onChange={(omr) => set({ omr })} />
          {o.omr && <SheetNames examId={examId} o={o} set={set} />}
          <Toggle title="Page for rough work" help="One empty page after the questions." on={o.rough} onChange={(rough) => set({ rough })} />
          {!!paper?.exam.instructions?.trim() && <Toggle title="This exam's own instructions" help="Turn it off if they are only about writing on a computer." on={o.notes} onChange={(notes) => set({ notes })} />}
          {questions.some((q) => q.question_text_alt) && <Toggle title="Second language" help="Used for the questions that have it." on={o.second} onChange={(second) => set({ second })} />}
        </div>
        {!!paper && marks !== Number(paper.exam.total_marks) && <p className="text-sm text-muted-foreground">The questions add up to {marks} marks, but the exam says {paper.exam.total_marks}.</p>}
        <DialogFooter className="sticky -bottom-5 -mb-5 gap-2 border-t bg-background pb-5 pt-3 sm:-bottom-6 sm:-mb-6 sm:pb-6">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={make} disabled={!questions.length || (o.omr && ((o.who === 'pick' && !o.picked.length) || (o.who === 'names' && !o.names.trim())))}>
            {!paper && !failed ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FileDown className="mr-2 h-4 w-4" />}{paper && !questions.length ? 'No questions yet' : 'Make the paper'}
          </Button>
        </DialogFooter>
        <SolutionWriter examId={examId} open={writing} onClose={() => setWriting(false)} onChanged={() => { void loadPaper(examId).then(setPaper, () => undefined); onChanged?.(); }} />
      </DialogContent>
    </Dialog>
  );
}

export function DownloadPaper({ examId, size, className, disabled }: { examId: string; size?: 'sm'; className?: string; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const [made, setMade] = useState<PaperOptions | null>(null);
  // An old link to a paper opens it here once.
  const location = useLocation(), navigate = useNavigate(), linked = (location.state as { paper?: string } | null)?.paper;
  useEffect(() => {
    if (linked === undefined) return;
    setMade(readOptions(new URLSearchParams(linked)));
    navigate(location.pathname + location.search, { replace: true, state: null });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only for a new link
  }, [linked]);
  return (
    <>
      <Button variant="outline" size={size} className={className} disabled={disabled} title={disabled ? 'Save the new order first' : undefined} onClick={() => setOpen(true)}>
        <FileDown className={cn('h-4 w-4', size ? 'mr-1.5' : 'mr-2')} />Download paper
      </Button>
      <PaperDialog examId={examId} open={open} onClose={() => setOpen(false)} onMake={setMade} />
      {made && <Suspense fallback={null}><PaperPreview examId={examId} options={made} onClose={() => setMade(null)} /></Suspense>}
    </>
  );
}

/** The paper had its own page before. Links to it still work. */
export function PaperLink() {
  const { id } = useParams(), { search } = useLocation();
  return <Navigate to={`/admin/exams/${id}`} replace state={{ paper: search }} />;
}
