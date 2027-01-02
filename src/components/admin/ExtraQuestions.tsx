import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle, Loader2, Pencil, Send, Undo2 } from 'lucide-react';
import { toast } from 'sonner';
import { MathRenderer } from '@/components/exam/MathRenderer';
import { SendQuestions } from '@/components/admin/SendQuestions';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { tellAppExamChanged } from '@/lib/appSync';
import { Refused } from '@/lib/arrangeQuestions';
import { beforeChange, moveQuestion, removeQuestions, takeBack, type Change } from '@/lib/changeQuestions';
import { orderAfterMove, type BankQuestion, type Extra } from '@/lib/questionBank';
import { examSessions } from '@/lib/rows';
import { takeBackSent, type Sent } from '@/lib/sendQuestions';
import { subjectIn } from '@/lib/sectionPlan';
import { TYPE_NAMES, type ExamFormat, type FormatRow, type QuestionType } from '../../../supabase/functions/_shared/examFormats';

interface Props {
  examId: string;
  /** The exam came from the RKB app, which must hear of changes. */
  fromApp: boolean;
  format: ExamFormat;
  /** Only comparing: the exam itself does not have this pattern, so its marks stay as they are. */
  comparing: boolean;
  /** Questions without a subject. */
  unplaced: number;
  questions: BankQuestion[];
  extras: Extra[];
  subjects: { id: string; name: string }[];
  onEdit: (id: string) => void;
  onChanged: () => Promise<unknown>;
}

const many = (n: number) => `${n} question${n === 1 ? '' : 's'}`;

/** Questions the real paper has no place for: move them to where some are missing, correct them, or take them out. */
export function ExtraQuestions({ examId, fromApp, format, comparing, unplaced, questions, extras, subjects, onEdit, onChanged }: Props) {
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [started, setStarted] = useState(false);
  const [done, setDone] = useState<{ change: Change; sent?: Sent; toApp?: boolean }[]>([]);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!open) return;
    let here = true;
    examSessions(examId, 'id, registration_id').then((s) => { if (here) setStarted(s.length > 0); }).catch(() => { /* it is checked again before every change */ });
    return () => { here = false; };
  }, [open, examId]);

  const run = async (job: () => Promise<void>) => {
    setBusy(true);
    try { await job(); if (fromApp) void tellAppExamChanged(examId); } catch (e) {
      if (e instanceof Refused) toast.error(e.message); else toast.error(`${(e as Error).message}. Check the list and try again.`);
      if (e instanceof Refused) setDone([]);
    }
    await onChanged();
    setBusy(false);
  };
  const remember = (change: Change) => setDone((d) => [...d, { change }]);

  const chosen = extras.filter((e) => picked.has(e.id)).map((e) => e.id);
  const remove = () => run(async () => {
    const text = `${many(chosen.length)} removed`;
    remember(await beforeChange(examId, text, chosen));
    await removeQuestions(examId, chosen);
    setPicked(new Set());
    toast.success(text);
  });
  const move = (q: BankQuestion, to: FormatRow) => run(async () => {
    const text = `Question moved to ${to.subject}`;
    remember(await beforeChange(examId, text, [], [q.id]));
    const subject = subjects.find((s) => subjectIn(s.name) === to.subject);
    await moveQuestion(examId, q.id, { section_name: subject?.name ?? to.subject, subject_id: subject?.id ?? null, marks: comparing ? q.marks : to.marks }, orderAfterMove(format, questions, q.id, to));
    toast.success(text);
  });
  const undo = () => run(async () => {
    const { change, sent, toApp } = done[done.length - 1];
    if (sent) { await takeBackSent(examId, sent); if (toApp && sent.added.length) void tellAppExamChanged(sent.to); } else await takeBack(examId, change);
    setDone((d) => d.slice(0, -1));
    toast.success('It is back as it was');
  });

  const reason = (e: Extra, q: BankQuestion) => {
    const type = TYPE_NAMES[(q.question_type || 'MCQ') as QuestionType] ?? q.question_type;
    const why = e.why === 'many' ? `${e.line!.subject}, ${type}: ${e.line!.have} questions, the paper has ${e.line!.need}.`
      : e.why === 'type' ? `This section has no "${type}" questions in ${format.name}. Edit it to change the type.`
        : `${format.name} has no ${subjectIn(q.section_name) ?? subjectIn(q.subject)}.`;
    return [why, e.repeats && `The same as question ${e.repeats}.`, e.looks && `Looks like ${e.looks}.`, e.noAnswer && 'It has no answer.'].filter(Boolean).join(' ');
  };
  const last = done[done.length - 1];
  const undoLine = last && (
    <div role="status" className="arrive-self flex flex-wrap items-center gap-3 rounded border border-success bg-success/10 p-3 text-sm">
      <CheckCircle className="h-4 w-4 shrink-0 text-success" /><span className="min-w-0 flex-1">{last.change.text}</span>
      <Button size="sm" variant="outline" disabled={busy} onClick={undo}><Undo2 className="mr-1.5 h-4 w-4" />Undo</Button>
    </div>
  );

  return (
    <>
      {!open && undoLine}
      {unplaced > 0 && <p className="text-sm text-muted-foreground">{many(unplaced)} without a subject {unplaced === 1 ? 'is' : 'are'} not counted yet. Fill sections finds {unplaced === 1 ? 'it' : 'them'} a place.</p>}
      {extras.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded border border-warning bg-warning/10 p-3 text-sm">
          <AlertTriangle className="h-4 w-4 shrink-0 text-warning" />
          <span className="min-w-0 flex-1 basis-48">{many(extras.length)} more than {format.name} has a place for</span>
          <Button size="sm" variant="outline" onClick={() => { setPicked(new Set(extras.filter((e) => e.repeats).map((e) => e.id))); setOpen(true); }}>Show extra questions</Button>
        </div>
      )}
      <Dialog open={open} onOpenChange={(o) => { if (!busy) setOpen(o); }}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Extra questions{extras.length > 0 && ` (${extras.length})`}</DialogTitle>
            <DialogDescription>Move a question to where one is missing, edit it, or tick it to send it to another exam or remove it. To keep a longer exam, leave them as they are. Undo works until you leave this page.</DialogDescription>
          </DialogHeader>
          {undoLine}
          {started && <p role="alert" className="rounded border border-warning bg-warning/10 p-3 text-sm">Students have already started this exam, so questions cannot be moved or removed here any more.</p>}
          {extras.length === 0 ? <p className="py-6 text-center text-muted-foreground">No extra questions left.</p> : (
            <ul className="divide-y rounded border">
              {extras.map((e) => { const q = questions.find((x) => x.id === e.id); return q && (
                <li key={e.id} className="flex items-start gap-3 px-3 py-3 sm:px-4">
                  <Checkbox className="mt-0.5" checked={picked.has(e.id)} disabled={busy || started} aria-label={`Tick question ${q.question_number}`}
                    onCheckedChange={(on) => setPicked((s) => { const n = new Set(s); if (on) n.add(e.id); else n.delete(e.id); return n; })} />
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="scroll-math text-sm"><span className="mr-1.5 font-medium">{q.question_number}.</span><MathRenderer content={q.question_text || 'Only a picture'} /></div>
                    <p className="text-sm text-muted-foreground">{reason(e, q)}</p>
                    <div className="flex flex-wrap gap-2">
                      {e.moves.length > 0 && (
                        <Select value="" disabled={busy || started} onValueChange={(v) => move(q, e.moves[Number(v)])}>
                          <SelectTrigger className="h-9 w-auto min-w-[9rem]" aria-label={`Move question ${q.question_number}`}><SelectValue placeholder="Move to" /></SelectTrigger>
                          <SelectContent>
                            {e.moves.map((r, i) => <SelectItem key={i} value={String(i)}>{r.subject}, {r.marks} mark{r.marks === 1 ? '' : 's'} ({r.have < r.need ? `${r.need - r.have} missing` : 'full'})</SelectItem>)}
                          </SelectContent>
                        </Select>
                      )}
                      <Button size="sm" variant="outline" className="h-9" disabled={busy} onClick={() => { setOpen(false); onEdit(q.id); }}><Pencil className="mr-1.5 h-4 w-4" />Edit</Button>
                    </div>
                  </div>
                </li>
              ); })}
            </ul>
          )}
          <DialogFooter className="gap-2 sm:space-x-0">
            <Button variant="outline" disabled={busy} onClick={() => setOpen(false)}>Close</Button>
            {extras.length > 0 && <Button variant="outline" disabled={busy || started} onClick={() => setPicked(chosen.length === extras.length ? new Set() : new Set(extras.map((e) => e.id)))}>{chosen.length === extras.length ? 'Tick none' : 'Tick all'}</Button>}
            {extras.length > 0 && <Button variant="outline" disabled={busy || started || !chosen.length} onClick={() => setSending(true)}><Send className="mr-2 h-4 w-4" />Send to another exam</Button>}
            {extras.length > 0 && <Button variant="destructive" disabled={busy || started || !chosen.length} onClick={remove}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Remove {chosen.length}</Button>}
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <SendQuestions open={sending} onOpenChange={setSending} examId={examId} ids={chosen} onChanged={onChanged}
        onSent={(sent, toApp) => { setDone((d) => [...d, { change: sent.change, sent, toApp }]); setPicked(new Set()); if (fromApp) void tellAppExamChanged(examId); }} />
    </>
  );
}
