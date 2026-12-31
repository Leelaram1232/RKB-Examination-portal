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
import { callServer } from '@/lib/supabase';
import { allRows, chunks, examSessions, rowsFor } from '@/lib/rows';
import { whyNot, writeSolutions, type Look, type SolutionReply } from '@/lib/writeSolutions';

/* eslint-disable @typescript-eslint/no-explicit-any -- columns that are newer than the generated types */
const questions = () => (supabase as any).from('questions');
interface Row { id: string; question_number: number; question_text: string; image_url: string | null; question_type: string | null; correct_option: string | null; correct_answer: string | null }
interface Written { id: string; no: number; solution: string; /** The answer before the AI's was taken. */ before?: Pick<Row, 'correct_option' | 'correct_answer'>; was?: string | null; now?: string | null; /** The AIs did not all agree on the new answer. */ doubt?: boolean }
interface Info { rows: Row[]; pictures: Set<string>; wrote: boolean; seen: boolean }

type Answer = Pick<Row, 'correct_option' | 'correct_answer'>;
/** What the popup shows, kept in this browser for a week, so a refresh or closing it loses nothing. The solutions themselves are in the database. */
interface Kept { at: number; look: (Look & { text: string; answer: Answer })[]; written: Written[]; stale: boolean }
const keyOf = (examId: string) => `rkb-solutions-${examId}`, halfKey = (examId: string) => `rkb-solutions-half-${examId}`;
const readKept = <T,>(key: string): T | null => { try { return JSON.parse(localStorage.getItem(key) ?? 'null'); } catch { return null; } };
const keep = (key: string, value: unknown) => { try { if (value) localStorage.setItem(key, JSON.stringify(value)); else localStorage.removeItem(key); } catch { /* full or not allowed: only the list is lost */ } };
const COLUMNS = 'id, question_number, question_text, image_url, question_type, correct_option, correct_answer';
const same = (a: Answer, b: Answer) => (a.correct_option ?? '') === (b.correct_option ?? '') && (a.correct_answer ?? '') === (b.correct_answer ?? '');

/** The page was closed while an answer was changed but its solution was not written yet: the old answer comes back. */
async function finishHalf(examId: string) {
  const half = readKept<{ id: string; old: Answer; now: Partial<Answer> }[]>(halfKey(examId));
  if (!half?.length) return;
  const { data, error } = await questions().select('id, correct_option, correct_answer, explanation').in('id', half.map((h) => h.id));
  if (error) throw error;
  for (const h of half) {
    const q = data.find((x: any) => x.id === h.id);
    if (!q || q.explanation || !same(q, { ...h.old, ...h.now })) continue;
    const { error: failed } = await questions().update(h.old).eq('id', h.id).is('explanation', null);
    if (failed) throw failed;
  }
  keep(halfKey(examId), null);
}

async function loadInfo(examId: string): Promise<Info> {
  const [missing, exam, sessions] = await Promise.all([
    allRows<Row>(() => questions().select(COLUMNS).eq('exam_id', examId).is('explanation', null).order('question_number').order('id')),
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
  const [sure, setSure] = useState(false); // asked before all are fixed
  const [fixed, setFixed] = useState<{ done: number; of: number } | null>(null);
  const [stale, setStale] = useState(false); // answers changed after students wrote the exam
  const seenIds = useRef(new Set<string>()); // written, to look at, or gone in the meantime
  const stop = useRef(false), changed = useRef(onChanged);
  changed.current = onChanged;

  const latest = useRef(0);
  const load = async () => {
    const mine = ++latest.current;
    try {
      await finishHalf(examId);
      const fresh = await loadInfo(examId), old = readKept<Kept>(keyOf(examId));
      let look: Look[] = [], written: Written[] = [], stale = false;
      if (old && Date.now() - old.at < 7 * 86_400_000) {
        // Only what is still true: the question has no solution and was not edited, or it still has the one from the AI.
        look = old.look.filter((l) => { const row = fresh.rows.find((q) => q.id === l.result.id); return row && row.question_text === l.text && same(row, l.answer); }).map(({ result, why }) => ({ result, why }));
        const { data, error } = await rowsFor<Row & { explanation: string | null; explanation_by: string | null }>('questions', `${COLUMNS}, explanation, explanation_by`, 'id', old.written.map((w) => w.id));
        if (error) throw error;
        const has = new Map(data.filter((q) => q.explanation && q.explanation_by === 'ai').map((q) => [q.id, q]));
        written = old.written.filter((w) => has.has(w.id)).map((w) => ({ ...w, solution: has.get(w.id)!.explanation! }));
        fresh.rows.push(...written.map((w) => has.get(w.id)!));
        stale = old.stale;
      }
      if (mine !== latest.current) return;
      seenIds.current = new Set([...look.map((l) => l.result.id), ...written.map((w) => w.id)]);
      setInfo(fresh); setLook(look); setWritten(written); setStale(stale); setDone(look.length + written.length); setRan(look.length + written.length > 0);
    } catch (e) { if (mine === latest.current) { toast.error((e as Error)?.message || 'The questions could not be loaded'); onClose(); } }
  };
  useEffect(() => {
    if (!open) return;
    setInfo(null); setWritten([]); setLook([]); setDone(0); setRan(false); setSay(''); setSure(false); setStale(false);
    seenIds.current.clear();
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when it is opened
  }, [open, examId]);
  useEffect(() => () => { stop.current = true; }, []);
  useEffect(() => {
    if (!info || !ran) return;
    const rows = new Map(info.rows.map((q) => [q.id, q]));
    keep(keyOf(examId), { at: Date.now(), written, stale, look: look.flatMap((l) => { const q = rows.get(l.result.id); return q ? [{ ...l, text: q.question_text, answer: { correct_option: q.correct_option, correct_answer: q.correct_answer } }] : []; }) } satisfies Kept);
  }, [info, ran, look, written, stale, examId]);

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

  /**
   * For questions that need a look, a few at a time: with the AI's answer, or with the saved one. An answer is only changed
   * for good when the AI's steps end in the new one; otherwise the old answer comes back.
   */
  const fix = async (list: Look[], takeAi: (r: VerifyResult) => boolean, mark: string) => {
    setBusy(mark); setSure(false);
    stop.current = false;
    let good = 0, seen = 0;
    const changedAnswers = new Map<string, Pick<Row, 'correct_option' | 'correct_answer'>>();
    const restore = async (ids: string[]) => {
      let all = true;
      for (const id of ids) {
        const old = changedAnswers.get(id);
        if (!old) continue;
        const { error } = await questions().update(old).eq('id', id);
        if (error) all = false;
        if (error) toast.error(`The old answer of question ${info?.rows.find((q) => q.id === id)?.question_number} could not be put back. Please check it.`);
        changedAnswers.delete(id);
      }
      return all;
    };
    const withPicture = (l: Look) => !!info?.pictures.has(l.result.id);
    const groups = [...chunks(list.filter((l) => !withPicture(l)), 4), ...chunks(list.filter(withPicture), 2)];
    let open: string[] = [];
    try {
      for (const group of groups) {
        if (stop.current) break;
        open = group.map((l) => l.result.id);
        if (list.length > 1) setFixed({ done: seen, of: list.length });
        keep(halfKey(examId), group.flatMap(({ result: r }) => { const row = info?.rows.find((q) => q.id === r.id); return row && takeAi(r) ? [{ id: r.id, old: { correct_option: row.correct_option, correct_answer: row.correct_answer }, now: answerPatch(r) }] : []; }));
        for (const { result: r } of group) {
          const row = info?.rows.find((q) => q.id === r.id);
          if (!row || !takeAi(r)) continue;
          changedAnswers.set(r.id, { correct_option: row.correct_option, correct_answer: row.correct_answer });
          const { error } = await questions().update(answerPatch(r)).eq('id', r.id);
          if (error) throw new Error(error.message);
        }
        let back = true;
        const replies = new Map((await ask<SolutionReply>('solutions', open)).map((x) => [x.id, x]));
        for (const { result: r } of group) {
          const reply = replies.get(r.id), before = changedAnswers.get(r.id);
          if (reply?.solution) {
            const saved = await save(r.id, reply.solution);
            open = open.filter((id) => id !== r.id);
            if (before) setStale(true);
            if (saved || before) setWritten((w) => [...w, { id: r.id, no: r.question_number, solution: reply.solution!, ...(before ? { before, was: r.key, now: r.ai_answer, doubt: !r.sure } : {}) }]);
            setLook((l) => l.filter((x) => x.result.id !== r.id));
            good++;
          } else {
            back = await restore([r.id]) && back;
            open = open.filter((id) => id !== r.id);
            setLook((l) => l.map((x) => (x.result.id === r.id ? { ...x, why: `${whyNot(reply)}${before ? ' Your answer was not changed.' : ''}` } : x)));
          }
          seen++;
        }
        if (back) keep(halfKey(examId), null);
      }
      if (list.length === 1) {
        const r = list[0].result;
        if (good) toast.success(`Question ${r.question_number}: solution saved${takeAi(r) ? `, answer is now ${r.ai_answer}` : ''}`);
        else toast.error(`Question ${r.question_number}: no solution was written`);
      } else toast[good ? 'success' : 'error'](`${good} of ${list.length} fixed${good < list.length ? '. The others still need a look.' : ''}`);
    } catch (e) {
      if (await restore(open)) keep(halfKey(examId), null);
      if (!stop.current) toast.error(`${(e as Error).message}${good ? ' What is fixed is saved.' : ''}`);
    }
    setBusy(null); setSay(''); setFixed(null);
    changed.current();
  };

  /** Everyone's marks with the answers as they are now. */
  const recalculate = async () => {
    setBusy('marks');
    try {
      const { data, error } = await allRows<{ session_id: string }>(() => supabase.from('results').select('session_id').eq('exam_id', examId).order('id'));
      if (error) throw new Error('The results could not be loaded. Please try again.');
      let bad = 0;
      // One after the other: when the results are published, every change also ranks again.
      for (const [i, r] of data.entries()) {
        setSay(`Recalculating marks, ${i + 1} of ${data.length}`);
        await callServer('recalculate-result', { session_id: r.session_id }).catch(() => { bad++; });
      }
      if (bad) toast.error(`${bad} of ${data.length} students could not be recalculated. Please press it again.`);
      else { setStale(false); toast.success(data.length ? `Marks of ${data.length} student${data.length === 1 ? '' : 's'} recalculated` : 'No student has a result yet'); }
    } catch (e) { toast.error((e as Error).message); }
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
      const again = stale || written.some((w) => w.before);
      keep(keyOf(examId), { at: Date.now(), look: [], written: [], stale: again } satisfies Kept);
      toast.success('The new solutions are removed');
      await load();
    } catch (e) { toast.error(`${(e as Error).message}. Try Undo again.`); }
    setBusy(null);
    changed.current();
  };

  const total = info?.rows.length ?? 0, running = busy === 'all', fixing = busy === 'fix', left = total - done;
  const fixable = look.filter((l) => canFix(l.result) || l.result.key), toChange = fixable.filter((l) => canFix(l.result)), unsureOnes = toChange.filter((l) => !l.result.sure);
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
            {fixed && <p role="status" className="text-sm"><Loader2 className="mr-2 inline h-4 w-4 animate-spin" />Fixing, {fixed.done} of {fixed.of} done</p>}
            {info.wrote && stale && !fixing && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-warning bg-warning/10 p-3 text-sm">
                <p>Answers were changed. The marks of the students still use the old ones.</p>
                <Button size="sm" disabled={!!busy} onClick={() => void recalculate()}>{busy === 'marks' && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}Recalculate marks</Button>
              </div>
            )}
            {look.length > 0 && (
              <section aria-label="Needs a look" className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold">Needs a look</h3>
                  {!running && !fixing && !sure && fixable.length > 1 && <Button size="sm" disabled={!!busy} onClick={() => setSure(true)}><Wand2 className="mr-1.5 h-4 w-4" />Fix all {fixable.length}</Button>}
                </div>
                {sure && (
                  <div role="alert" className="space-y-2 rounded border border-warning bg-warning/10 p-3 text-sm">
                    <p>{toChange.length ? <><strong>{toChange.length} answer{toChange.length === 1 ? '' : 's'} will change to the AI's answer</strong>, but only where its steps really end in it.</> : 'No answer changes, only solutions are written.'}{unsureOnes.length > 0 && ` For question ${unsureOnes.map((l) => l.result.question_number).join(', ')} the AI is less sure: check ${unsureOnes.length === 1 ? 'it' : 'them'} afterwards.`} You can undo it here for a week, on this computer.</p>
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" disabled={!!busy} onClick={() => void fix(fixable, canFix, 'fix')}>Yes, fix all</Button>
                      <Button size="sm" variant="outline" onClick={() => setSure(false)}>Cancel</Button>
                    </div>
                  </div>
                )}
                {info.wrote && look.some((l) => canFix(l.result)) && <p className="text-sm text-muted-foreground">Students have already written this exam. After changing answers, press Recalculate marks here.</p>}
                {look.map((l) => {
                  const r = l.result, row = info.rows.find((q) => q.id === r.id);
                  return (
                    <div key={r.id} className="space-y-2 rounded border border-warning/40 bg-warning/10 p-3 text-sm">
                      <p><strong>{r.question_number}.</strong> {l.why}</p>
                      <div className="scroll-math"><MathRenderer content={textOf(r.id)} /></div>
                      <p>Your answer: <strong>{r.key ?? 'none'}</strong>, AI: <strong>{r.ai_answer ?? 'none'}</strong></p>
                      {r.note && <div className="text-muted-foreground"><MathRenderer content={r.note} /></div>}
                      <div className="flex flex-wrap gap-2">
                        {canFix(r) && row && <Button size="sm" disabled={!!busy} onClick={() => void fix([l], () => true, r.id)}>{busy === r.id ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Wand2 className="mr-1.5 h-4 w-4" />}Use {r.ai_answer} and write</Button>}
                        {r.key && <Button size="sm" variant="outline" disabled={!!busy} onClick={() => void fix([l], () => false, r.id)}>Keep {r.key} and write</Button>}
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
                      <summary className="cursor-pointer py-1">Question {w.no}{w.before && `: answer changed from ${w.was ?? 'none'} to ${w.now}`}{w.doubt && <strong>, please check</strong>}</summary>
                      <div className="scroll-math space-y-2 pb-2 pt-1"><MathRenderer content={textOf(w.id)} className="text-muted-foreground" /><MathRenderer content={w.solution} className="whitespace-pre-wrap" /></div>
                    </details>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}
        <DialogFooter className="sticky -bottom-5 -mb-5 gap-2 border-t bg-background pb-5 pt-3 sm:-bottom-6 sm:-mb-6 sm:pb-6">
          {written.length > 0 && !running && !fixing && <Button variant="outline" disabled={!!busy} onClick={() => void undo()}><Undo2 className="mr-2 h-4 w-4" />Undo all {written.length}</Button>}
          {running || fixing ? <Button variant="outline" onClick={() => { stop.current = true; setSay('Stopping after this step'); }}>Stop</Button> : <Button variant="outline" disabled={!!busy} onClick={onClose}>Close</Button>}
          {!running && !fixing && total > 0 && (!ran || left > 0) && (
            <Button disabled={!info || !!busy} onClick={() => void start()}>
              <Sparkles className="mr-2 h-4 w-4" />{ran ? 'Go on with the rest' : `Write ${total} solution${total === 1 ? '' : 's'}`}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
