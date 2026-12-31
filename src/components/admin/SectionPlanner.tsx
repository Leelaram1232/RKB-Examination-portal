import { useEffect, useMemo, useState, useRef } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle, LayoutList, Loader2, Undo2 } from 'lucide-react';
import { toast } from 'sonner';
import { PatternRows } from '@/components/admin/PatternRows';
import { MathRenderer } from '@/components/exam/MathRenderer';
import { Loading } from '@/components/Loading';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { supabase } from '@/integrations/supabase/client';
import { tellAppExamChanged } from '@/lib/appSync';
import { Interrupted, Refused, arrange, putBack, type Before } from '@/lib/arrangeQuestions';
import { examSessions } from '@/lib/rows';
import { planSections, subjectIn, type How, type PlanQuestion } from '@/lib/sectionPlan';
import { EXAM_FORMATS, getFormat, TYPE_NAMES, type QuestionType } from '../../../supabase/functions/_shared/examFormats';
import { withoutTables } from '../../../supabase/functions/_shared/tables';

interface Subject { id: string; name: string }
interface Props { examId: string; questions: (Omit<PlanQuestion, 'subject'> & { subject_id: string | null })[]; subjects: Subject[]; onChanged: () => Promise<unknown> | void }

const HOW: Partial<Record<How, string>> = { words: 'from its words', near: 'from the questions around it', you: 'chosen by you' };
const list = (n: number[]) => (n.length > 12 ? `${n.slice(0, 12).join(', ')} and ${n.length - 12} more` : n.join(', '));

/** Puts the questions into the sections of the real exam: shows the plan first, then does it. */
export function SectionPlanner({ examId, questions, subjects, onChanged }: Props) {
  const [open, setOpen] = useState(false);
  const [exam, setExam] = useState<{ exam_format: string | null; app_test_id: string | null } | null>(null);
  const [started, setStarted] = useState(0);
  const [formatId, setFormatId] = useState('');
  const [order, setOrder] = useState(true);
  const [again, setAgain] = useState(false);
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [asked, setAsked] = useState<string[]>([]); // stays in the list after the teacher chose
  const [busy, setBusy] = useState(false);
  const [before, setBefore] = useState<Before | null>(null);
  const half = useRef<Before | null>(null); // how it was before a try that was interrupted

  useEffect(() => { setBefore(null); half.current = null; setChosen({}); setAsked([]); setFormatId(''); setExam(null); }, [examId]);
  useEffect(() => {
    if (!open) return;
    let here = true;
    Promise.all([supabase.from('exams').select('*').eq('id', examId).maybeSingle(), examSessions(examId, 'id, registration_id')])
      .then(([{ data }, sessions]) => {
        if (!here) return;
        const row = data as unknown as { exam_format: string | null; app_test_id: string | null } | null;
        setExam(row);
        setStarted(sessions.length);
        setFormatId((f) => f || getFormat(row?.exam_format)?.id || '');
      }).catch((e) => toast.error(e.message));
    return () => { here = false; };
  }, [open, examId]);

  const all = useMemo(() => questions.map((q) => ({ ...q, subject: subjects.find((s) => s.id === q.subject_id)?.name ?? null })), [questions, subjects]);
  const without = useMemo(() => all.filter((q) => !subjectIn(q.subject) && !subjectIn(q.section_name)).length, [all]);
  const format = getFormat(formatId);
  const plan = useMemo(() => (open && format ? planSections(format, all, { order, again, chosen }) : null), [open, format, all, order, again, chosen]);
  useEffect(() => { if (plan) setAsked((a) => { const more = plan.unsure.map((i) => i.id).filter((id) => !a.includes(id)); return more.length ? [...a, ...more] : a; }); }, [plan]);

  const run = async (job: () => Promise<void>) => {
    setBusy(true);
    try { await job(); } catch (e) {
      if (e instanceof Interrupted) half.current = e.before;
      if (e instanceof Refused) { toast.error(e.message); setBefore(null); }
      else toast.error(`${(e as Error).message} Nothing is lost: try again.`);
    }
    await onChanged();
    setBusy(false);
  };
  const apply = () => run(async () => {
    setBefore(await arrange(examId, format!, plan!.items, subjects, (name) => subjectIn(name), half.current));
    half.current = null;
    setExam((e) => e && { ...e, exam_format: format!.id });
    setChosen({});
    setAsked([]);
    toast.success(`Questions are arranged as in ${format!.name}`);
    if (exam?.app_test_id) void tellAppExamChanged(examId);
  });
  const undo = () => run(async () => {
    await putBack(examId, before!);
    setExam((e) => e && { ...e, exam_format: before!.exam.exam_format as string | null });
    setBefore(null);
    toast.success('Everything is as it was');
    if (exam?.app_test_id) void tellAppExamChanged(examId);
  });

  const guessed = plan?.items.filter((i) => i.how === 'words' || i.how === 'near') ?? [];
  const moved = plan?.items.filter((i) => i.number !== i.from).length ?? 0;
  const changes = plan?.items.some((i) => i.changed) || (!!format && exam?.exam_format !== format.id);
  const missing = plan?.rows.reduce((n, r) => n + Math.max(0, r.need - r.have), 0) ?? 0;
  const unclear = asked.map((id) => ({ item: plan?.items.find((i) => i.id === id), q: all.find((q) => q.id === id) })).filter((x) => x.item && x.q);
  const left = plan?.unsure.length ?? 0;

  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)} className="flex-1 xl:flex-none">
        <LayoutList className="mr-2 h-4 w-4" />Fill sections{without > 0 && ` (${without})`}
      </Button>
      <Dialog open={open} onOpenChange={(o) => { if (!busy) setOpen(o); }}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Fill the sections by the exam pattern</DialogTitle>
            <DialogDescription>Each question gets its subject, marks and place as in the real paper. Nothing changes until you press Apply.</DialogDescription>
          </DialogHeader>

          {!exam ? <Loading className="min-h-[10rem]" /> : (
            <div className="space-y-5">
              {before && (
                <div role="status" className="arrive-self flex flex-wrap items-center gap-3 rounded border border-success bg-success/10 p-3 text-sm">
                  <CheckCircle className="h-4 w-4 shrink-0 text-success" /><span className="flex-1">Done. The questions are in their sections.</span>
                  <Button size="sm" variant="outline" disabled={busy} onClick={undo}><Undo2 className="mr-1.5 h-4 w-4" />Undo</Button>
                </div>
              )}
              {started > 0 && !before && (
                <p role="alert" className="rounded border border-warning bg-warning/10 p-3 text-sm">{started} student{started === 1 ? ' has' : 's have'} already started this exam, so marks and order cannot be changed here any more. You can look at the plan. To use these questions again, copy them into a new exam.</p>
              )}

              <div>
                <Label htmlFor="pattern">Exam pattern</Label>
                <Select value={formatId} onValueChange={(v) => { setFormatId(v); setChosen({}); setAsked([]); }} disabled={busy}>
                  <SelectTrigger id="pattern" className="mt-1"><SelectValue placeholder="Choose JEE Main, JEE Advanced or EAPCET" /></SelectTrigger>
                  <SelectContent>{EXAM_FORMATS.map((f) => <SelectItem key={f.id} value={f.id}>{f.name}</SelectItem>)}</SelectContent>
                </Select>
                {format && exam.exam_format !== format.id && <p className="mt-1.5 text-sm text-muted-foreground">The exam gets this pattern too, so the marks and negative marks of its questions change to it.</p>}
              </div>

              {plan && format && (
                <>
                  <section aria-label="The plan">
                    <PatternRows format={format} rows={plan.rows} total={(s) => plan.items.filter((i) => i.subject === s).length} />
                    {plan.misfits.map((m) => (
                      <p key={m.type} className="mt-2 text-sm text-warning">{format.name} has no "{TYPE_NAMES[m.type as QuestionType] ?? m.type}" questions: {list(m.numbers)}. Change their type with Edit, or take them out.</p>
                    ))}
                    {missing > 0 && <p className="mt-2 text-sm text-muted-foreground">A shorter test is fine. For a full paper, <Link className="font-medium text-foreground underline underline-offset-4" to={`/admin/questions/generate?exam=${examId}`}>write the {missing} missing questions</Link>.</p>}
                  </section>

                  {unclear.length > 0 && (
                    <section aria-labelledby="unclear">
                      <h3 id="unclear" className="font-medium">{left ? `Choose the subject of ${left === 1 ? 'one question' : `${left} questions`}` : 'All subjects are chosen'}</h3>
                      <ul className="mt-2 max-h-72 divide-y overflow-y-auto rounded border">
                        {unclear.map(({ item, q }) => (
                          <li key={q!.id} className="flex flex-col gap-2 px-3 py-2.5 sm:flex-row sm:items-center">
                            <div className="line-clamp-2 min-w-0 flex-1 text-sm"><span className="mr-1.5 font-medium">{q!.question_number}.</span><MathRenderer content={withoutTables(q!.question_text || 'Only a picture')} /></div>
                            <Select value={item!.how === 'unsure' ? '' : item!.subject} onValueChange={(v) => setChosen((c) => ({ ...c, [q!.id]: v }))} disabled={busy}>
                              <SelectTrigger className="w-full sm:w-44" aria-label={`Subject of question ${q!.question_number}`}><SelectValue placeholder={`${item!.subject}?`} /></SelectTrigger>
                              <SelectContent>{format.subjects.map((s) => <SelectItem key={s.name} value={s.name}>{s.name}</SelectItem>)}</SelectContent>
                            </Select>
                          </li>
                        ))}
                      </ul>
                      {left > 0 && <p className="mt-1.5 text-sm text-muted-foreground">Those you leave open get the subject shown with a question mark.</p>}
                    </section>
                  )}

                  {guessed.length > 0 && (
                    <details className="rounded border px-4 py-3 text-sm">
                      <summary className="cursor-pointer font-medium">{guessed.length} subject{guessed.length === 1 ? '' : 's'} found by the computer. Look through them</summary>
                      <ul className="mt-2 max-h-72 divide-y overflow-y-auto">
                        {guessed.map((i) => { const q = all.find((x) => x.id === i.id)!; return (
                          <li key={i.id} className="flex items-start gap-3 py-2">
                            <div className="line-clamp-2 min-w-0 flex-1"><span className="mr-1.5 font-medium">{q.question_number}.</span><MathRenderer content={withoutTables(q.question_text)} /></div>
                            <button type="button" className="shrink-0 text-right underline underline-offset-4" title="Not right? Choose it yourself" onClick={() => setAsked((a) => (a.includes(i.id) ? a : [...a, i.id]))}>{i.subject}<span className="block text-xs text-muted-foreground no-underline">{HOW[i.how]}</span></button>
                          </li>
                        ); })}
                      </ul>
                    </details>
                  )}

                  <div className="space-y-3 text-sm">
                    <label className="flex items-start gap-3"><Checkbox className="mt-0.5" checked={order} onCheckedChange={(c) => setOrder(!!c)} disabled={busy} /><span>Put them in the order of the real paper{order && moved > 0 && ` (${moved} get a new number)`}</span></label>
                    <label className="flex items-start gap-3"><Checkbox className="mt-0.5" checked={again} onCheckedChange={(c) => { setAgain(!!c); setAsked([]); }} disabled={busy} /><span>Also check questions that already have a subject</span></label>
                  </div>
                </>
              )}
            </div>
          )}

          <DialogFooter className="gap-2 sm:space-x-0">
            <Button variant="outline" disabled={busy} onClick={() => setOpen(false)}>Close</Button>
            <Button disabled={!plan || !changes || busy || started > 0} onClick={apply}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{plan && !changes ? 'Already arranged' : 'Apply'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
