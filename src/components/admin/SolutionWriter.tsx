import { useEffect, useRef, useState } from 'react';
import { CheckCircle, Loader2, Pencil, Sparkles, Undo2, Wand2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Loading } from '@/components/Loading';
import { MathRenderer } from '@/components/exam/MathRenderer';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Progress } from '@/components/ui/progress';
import { supabase } from '@/integrations/supabase/client';
import { askAi } from '@/lib/aiQuestions';
import { answerPatch, canFix, type VerifyResult } from '@/lib/answerCheck';
import { allRows, chunks, examSessions, rowsFor } from '@/lib/rows';
import { whyNot, writeSolutions, type Look, type SolutionReply } from '@/lib/writeSolutions';

/* eslint-disable @typescript-eslint/no-explicit-any -- columns that are newer than the generated types */
const questions = () => (supabase as any).from('questions');
interface Row { id: string; question_number: number; question_text: string; image_url: string | null; question_type: string | null; correct_option: string | null; correct_answer: string | null }
interface Written { id: string; no: number; solution: string; /** The answer before the AI's was taken. */ before?: Pick<Row, 'correct_option' | 'correct_answer'> }
interface Info { rows: Row[]; pictures: Set<string>; wrote: boolean; seen: boolean }

async function loadInfo(examId: string): Promise<Info> {
  const [missing, exam, sessions] = await Promise.all([
    allRows<Row>(() => questions().select('id, question_number, question_text, image_url, question_type, correct_option, correct_answer').eq('exam_id', examId).is('explanation', null).order('question_number').order('id')),
    supabase.from('exams').select('*').eq('id', examId).single(),
    examSessions(examId, 'id, registration_id').catch(() => []),
  ]);
  if (missing.error) throw missing.error;
  const { data: images } = await rowsFor<{ question_id: string }>('question_images', 'question_id, option_key', 'question_id', missing.data.map((q) => q.id));
  const e = exam.data as any;
  return { rows: missing.data, pictures: new Set([...missing.data.filter((q) => q.image_url).map((q) => q.id), ...images.map((i) => i.question_id)]), wrote: sessions.length > 0, seen: !!e?.show_answers_after_results && !!e?.results_published };
}

interface Props { examId: string; open: boolean; onClose: () => void; onChanged: () => void; /** Without it, Edit opens the question bank in a new tab. */ onEdit?: (id: string) => void }

/** The AI writes the solutions that are missing, but only where it finds the teacher's answer by itself. */
export function SolutionWriter({ examId, open, onClose, onChanged, onEdit }: Props) {
  const [info, setInfo] = useState<Info | null>(null);
  const [written, setWritten] = useState<Written[]>([]);
  const [look, setLook] = useState<Look[]>([]);
  const [done, setDone] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [say, setSay] = useState('');
  const [ran, setRan] = useState(false);
  const seenIds = useRef(new Set<string>()); // written, to look at, or gone in the meantime
  const stop = useRef(false), changed = useRef(onChanged);
  changed.current = onChanged;

  const load = () => loadInfo(examId).then(setInfo, (e) => { toast.error(e?.message || 'The questions could not be loaded'); onClose(); });
  useEffect(() => {
    if (!open) return;
    setInfo(null); setWritten([]); setLook([]); setDone(0); setRan(false); setSay('');
    seenIds.current.clear();
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when it is opened
  }, [open, examId]);
  useEffect(() => () => { stop.current = true; }, []);

  const wait = (s: number) => setSay(`The free AI is busy. Trying again in ${s} s`);
  const ask = async <T,>(action: string, ids: string[]) => {
    const reply = await askAi<{ results: T[] }>('ai-answer-tools', { action, exam_id: examId, question_ids: ids }, () => stop.current, wait);
    setSay('');
    return reply.results;
  };
  const save = async (id: string, solution: string) => {
    const { data, error } = await questions().update({ explanation: solution, explanation_by: 'ai' }).eq('id', id).is('explanation', null).select('id');
    if (error) throw new Error(error.message);
    return data.length > 0;
  };

  const start = async () => {
    if (!info) return;
    const rest = info.rows.filter((q) => !seenIds.current.has(q.id)), before = info.rows.length - rest.length;
    setBusy('all'); setRan(true);
    stop.current = false;
    let n = 0;
    try {
      await writeSolutions(rest.map((q) => ({ id: q.id, question_number: q.question_number, picture: info.pictures.has(q.id) })), {
        check: (ids) => ask<VerifyResult>('verify', ids),
        write: (ids) => ask<SolutionReply>('solutions', ids),
        save: async (id, solution) => { const saved = await save(id, solution); seenIds.current.add(id); return saved; },
        stopped: () => stop.current,
        onWritten: (r, solution) => { n++; setWritten((w) => [...w, { id: r.id, no: r.question_number, solution }]); },
        onLook: (l) => { seenIds.current.add(l.result.id); setLook((x) => [...x, l]); },
        onDone: (d) => setDone(before + d),
      });
    } catch (e) {
      if (!stop.current) toast.error(`${(e as Error).message} ${n ? 'What is written is saved.' : ''} You can go on later with the rest.`);
    }
    setBusy(null); setSay('');
    changed.current();
  };

  /** For one question the teacher has looked at: with the AI's answer, or with the saved one. */
  const one = async ({ result: r }: Look, takeAi: boolean) => {
    const row = info?.rows.find((q) => q.id === r.id);
    if (!row) return;
    setBusy(r.id);
    stop.current = false;
    const before = { correct_option: row.correct_option, correct_answer: row.correct_answer };
    let fixed = false;
    const restore = () => questions().update(before).eq('id', r.id);
    try {
      if (takeAi) {
        const { error } = await questions().update(answerPatch(r)).eq('id', r.id);
        if (error) throw new Error(error.message);
        fixed = true;
      }
      const [reply] = await ask<SolutionReply>('solutions', [r.id]);
      if (!reply?.solution) {
        if (fixed) await restore();
        setLook((l) => l.map((x) => (x.result.id === r.id ? { ...x, why: `${whyNot(reply)}${fixed ? ' Your answer was not changed.' : ''}` } : x)));
        toast.error(`Question ${r.question_number}: no solution was written`);
      } else {
        if (await save(r.id, reply.solution)) setWritten((w) => [...w, { id: r.id, no: r.question_number, solution: reply.solution!, ...(fixed ? { before } : {}) }]);
        setLook((l) => l.filter((x) => x.result.id !== r.id));
        toast.success(`Question ${r.question_number}: solution saved${fixed ? `, answer is now ${r.ai_answer}` : ''}`);
        changed.current();
      }
    } catch (e) {
      if (fixed) await restore();
      toast.error((e as Error).message);
    }
    setBusy(null); setSay('');
  };

  const undo = async () => {
    setBusy('undo');
    try {
      for (const part of chunks(written.map((w) => w.id))) {
        const { error } = await questions().update({ explanation: null, explanation_by: null }).in('id', part).eq('explanation_by', 'ai');
        if (error) throw new Error(error.message);
      }
      for (const w of written.filter((x) => x.before)) {
        const { error } = await questions().update(w.before).eq('id', w.id);
        if (error) throw new Error(error.message);
      }
      setWritten([]); setLook([]); setRan(false); setDone(0);
      seenIds.current.clear();
      toast.success('The new solutions are removed');
      await load();
    } catch (e) { toast.error(`${(e as Error).message}. Try Undo again.`); }
    setBusy(null);
    changed.current();
  };

  const total = info?.rows.length ?? 0, running = busy === 'all', left = total - done;
  const textOf = (id: string) => info?.rows.find((q) => q.id === id)?.question_text ?? '';

  return (
    <Dialog open={open} onOpenChange={(on) => { if (!on && !busy) onClose(); }}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Write the missing solutions</DialogTitle>
          <DialogDescription>The AI solves each question without seeing your answer. Where it gets the same answer, it writes the steps and saves them.</DialogDescription>
        </DialogHeader>
        {!info ? <Loading className="min-h-[8rem]" /> : (
          <div className="min-w-0 space-y-4">
            {!ran && (total ? (
              <div className="space-y-2 text-sm">
                <p><strong>{total} question{total === 1 ? ' has' : 's have'} no solution.</strong> Solutions that are already there are not changed.</p>
                <p className="text-muted-foreground">You can stop at any time and go on later. AI can make mistakes, so read some of them before students get them.</p>
              </div>
            ) : <p className="flex items-center gap-2 text-sm"><CheckCircle className="h-4 w-4 text-success" />Every question has a solution.</p>)}
            {info.seen && total > 0 && <p className="rounded border border-warning bg-warning/10 p-3 text-sm">The results are published with answers and solutions, so students see each solution as soon as it is saved.</p>}
            {ran && (
              <div className="space-y-2">
                <Progress value={total ? (100 * done) / total : 0} aria-label="Questions done" className="h-2" />
                <p role="status" className="text-sm">{running && <Loader2 className="mr-2 inline h-4 w-4 animate-spin" />}{say || `${written.length} written, ${look.length} need${look.length === 1 ? 's' : ''} a look${left > 0 ? `, ${left} left` : ''}`}</p>
              </div>
            )}
            {look.length > 0 && (
              <section aria-label="Needs a look" className="space-y-2">
                <h3 className="text-sm font-semibold">Needs a look</h3>
                {info.wrote && look.some((l) => canFix(l.result)) && <p className="text-sm text-muted-foreground">Students have already written this exam. After changing an answer, recalculate their marks on the Results page.</p>}
                {look.map((l) => {
                  const r = l.result, row = info.rows.find((q) => q.id === r.id);
                  return (
                    <div key={r.id} className="space-y-2 rounded border border-warning/40 bg-warning/10 p-3 text-sm">
                      <p><strong>{r.question_number}.</strong> {l.why}</p>
                      <div className="scroll-math"><MathRenderer content={textOf(r.id)} /></div>
                      <p>Your answer: <strong>{r.key ?? 'none'}</strong>, AI: <strong>{r.ai_answer ?? 'none'}</strong></p>
                      {r.note && <div className="text-muted-foreground"><MathRenderer content={r.note} /></div>}
                      <div className="flex flex-wrap gap-2">
                        {canFix(r) && row && <Button size="sm" disabled={!!busy} onClick={() => void one(l, true)}>{busy === r.id ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Wand2 className="mr-1.5 h-4 w-4" />}Use {r.ai_answer} and write</Button>}
                        {r.key && <Button size="sm" variant="outline" disabled={!!busy} onClick={() => void one(l, false)}>Keep {r.key} and write</Button>}
                        {onEdit ? <Button size="sm" variant="outline" disabled={!!busy} onClick={() => { onClose(); onEdit(r.id); }}><Pencil className="mr-1.5 h-4 w-4" />Edit</Button>
                          : <Button asChild size="sm" variant="outline"><Link to={`/admin/questions?exam=${examId}&edit=${r.id}`} target="_blank"><Pencil className="mr-1.5 h-4 w-4" />Edit</Link></Button>}
                      </div>
                    </div>
                  );
                })}
              </section>
            )}
            {written.length > 0 && (
              <section aria-label="Written" className="space-y-2">
                <h3 className="text-sm font-semibold">Written and saved</h3>
                <div className="divide-y rounded border">
                  {[...written].sort((a, b) => a.no - b.no).map((w) => (
                    <details key={w.id} className="px-3 py-2 text-sm">
                      <summary className="cursor-pointer py-1">Question {w.no}{w.before && ', answer changed'}</summary>
                      <div className="scroll-math space-y-2 pb-2 pt-1"><MathRenderer content={textOf(w.id)} className="text-muted-foreground" /><MathRenderer content={w.solution} className="whitespace-pre-wrap" /></div>
                    </details>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}
        <DialogFooter className="sticky -bottom-5 -mb-5 gap-2 border-t bg-background pb-5 pt-3 sm:-bottom-6 sm:-mb-6 sm:pb-6">
          {written.length > 0 && !running && <Button variant="outline" disabled={!!busy} onClick={() => void undo()}><Undo2 className="mr-2 h-4 w-4" />Undo all {written.length}</Button>}
          {running ? <Button variant="outline" onClick={() => { stop.current = true; setSay('Stopping after this step'); }}>Stop</Button> : <Button variant="outline" disabled={!!busy} onClick={onClose}>Close</Button>}
          {!running && total > 0 && (!ran || left > 0) && (
            <Button disabled={!info || !!busy} onClick={() => void start()}>
              <Sparkles className="mr-2 h-4 w-4" />{ran ? 'Go on with the rest' : `Write ${total} solution${total === 1 ? '' : 's'}`}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
