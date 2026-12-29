import { useExamMarks } from '@/hooks/useExamMarks';
import { useEffect, useRef, useState } from 'react';
import { BrainCircuit, Copy, Languages, Loader2, Pencil, Sparkles, Undo2, Wand2 } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { askAi } from '@/lib/aiQuestions';
import { copyQuestions as copyAll } from '@/lib/newExam';
import { chunks, examSessions } from '@/lib/rows';
import { questionProblems } from '@/lib/questionProblems';
import { answerKey, optionLetters } from '../../../supabase/functions/_shared/scoring';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { MathRenderer } from '@/components/exam/MathRenderer';

/** Columns added in migration 20261118000003 are newer than the generated types. */
type Row = Record<string, unknown> & { id: string; question_number: number };
const db = supabase as unknown as { from: (t: string) => ReturnType<typeof supabase.from> };

interface VerifyResult {
  id: string;
  question_number: number;
  key: string | null;
  ai_answer: string | null;
  agrees: boolean | null;
  confidence: number;
  note: string;
  has_diagram: boolean;
  /** Newer server: the AI saw the picture, how many AIs answered, how many the same, and whether that is enough. */
  saw_diagram?: boolean;
  votes?: number;
  same?: number;
  sure?: boolean;
  text?: string;
  options?: string[];
  question_type?: string | null;
  /** Mistakes found without AI: an empty option, no answer. */
  problems?: string[];
}

const BATCH = 8;
const PICTURE_BATCH = 2; // each one is its own request to an AI that can see
const needsLook = (r: VerifyResult) => r.agrees === false || r.confidence < 0.6 || !!r.problems?.length;
const lettersOf = (r: VerifyResult) => (r.question_type === 'NUMERICAL' ? '' : optionLetters(r.ai_answer));
/** The AI has another answer, or there is none yet, and it can be used as it is. */
const canFix = (r: VerifyResult) => !!r.ai_answer && r.agrees !== true && (r.question_type === 'NUMERICAL' || (r.question_type === 'MULTI' ? !!lettersOf(r) : lettersOf(r).length === 1));
const ANSWER = ['correct_option', 'correct_answer'] as const;

async function loadQuestions(examId: string): Promise<Row[]> {
  const { data, error } = await db.from('questions').select('*').eq('exam_id', examId).order('question_number');
  if (error) throw new Error(error.message);
  return (data as unknown as Row[]) || [];
}

const callTool = <T,>(body: Record<string, unknown>, onWait?: (seconds: number) => void) =>
  askAi<{ results: T[]; model?: string }>('ai-answer-tools', body, () => false, onWait);

interface Props {
  examId: string;
  exams: { id: string; exam_name: string }[];
  onChanged: () => void;
  onEdit: (id: string) => void;
  /** Start checking right away, once. */
  autoCheck?: React.MutableRefObject<boolean>;
}

/**
 * Extra question tools for admins:
 *  - AI answer-key check (nothing changes unless the admin accepts a suggestion)
 *  - AI solution drafts (reviewed/edited before saving)
 *  - Translations & solutions editor (second language + explanation)
 *  - Copy questions from another exam (question bank)
 */
export function QuestionToolsPanel({ examId, exams, onChanged, onEdit, autoCheck }: Props) {
  const [busy, setBusy] = useState<string | null>(null);
  const [progress, setProgress] = useState('');

  // ---- AI check
  const [verifyOpen, setVerifyOpen] = useState(false);
  const [verify, setVerify] = useState<VerifyResult[]>([]);
  const [fixed, setFixed] = useState<{ result: VerifyResult; before: Row }[][]>([]); // for Undo, the newest last
  const [wrote, setWrote] = useState(false);
  const stopCheck = useRef(false);

  const runVerify = async () => {
    setBusy('verify');
    setVerify([]);
    setFixed([]);
    stopCheck.current = false;
    setVerifyOpen(true);
    examSessions(examId, 'id, registration_id').then((s) => setWrote(s.length > 0)).catch(() => {});
    try {
      const qs = await loadQuestions(examId);
      if (!qs.length) throw new Error('This exam has no questions yet');
      const { data: pictures } = await supabase.from('question_images').select('question_id, option_key').in('question_id', qs.map((q) => q.id)).not('option_key', 'is', null);
      const problemsOf = new Map(qs.map((q) => [q.id, questionProblems({
        type: q.question_type as string, text: q.question_text as string, key: answerKey(q as never), options: [q.option_a, q.option_b, q.option_c, q.option_d] as string[],
        pictures: (pictures || []).filter((p) => p.question_id === q.id).map((p) => String(p.option_key)),
      })]));
      const out: VerifyResult[] = [];
      const withPicture = (q: Row) => !!q.image_url || !!pictures?.some((p) => p.question_id === q.id);
      const batches = [...chunks(qs.filter((q) => !withPicture(q)), BATCH), ...chunks(qs.filter(withPicture), PICTURE_BATCH)];
      const byId = new Map(qs.map((q) => [q.id, q]));
      for (const batch of batches) {
        if (stopCheck.current) break;
        setProgress(`${out.length} of ${qs.length} questions checked`);
        const res = await callTool<VerifyResult>({ action: 'verify', exam_id: examId, question_ids: batch.map((q) => q.id) },
          (s) => setProgress(`The free AI is busy. Trying again in ${s} s (${out.length} of ${qs.length} checked)`));
        out.push(...res.results.map((r) => { const q = byId.get(r.id)!; return { ...r, problems: problemsOf.get(r.id), text: String(q.question_text ?? ''), options: [q.option_a, q.option_b, q.option_c, q.option_d].map((o) => String(o ?? '')) }; }));
        setVerify([...out]);
      }
      if (!stopCheck.current) localStorage.setItem(`rkb-checked-${examId}`, new Date().toISOString()); // for the steps on the exam page
      const issues = out.filter((r) => needsLook(r)).length;
      toast[issues ? 'warning' : 'success'](issues ? `${issues} question(s) need a look` : stopCheck.current ? 'No problem in the questions checked so far' : 'AI agrees with every answer');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'AI check failed');
    } finally {
      setBusy(null);
      setProgress('');
    }
  };

  /** Puts the AI's answer in the place of the old one. */
  const fix = async (list: VerifyResult[]) => {
    if (!list.length) return;
    setBusy('fix');
    const done: { result: VerifyResult; before: Row }[] = [];
    try {
      const { data, error } = await db.from('questions').select('id, question_number, correct_option, correct_answer').in('id', list.map((r) => r.id));
      if (error) throw new Error(error.message);
      const now = new Map((data as unknown as Row[]).map((q) => [q.id, q]));
      for (const r of list) {
        const before = now.get(r.id);
        if (!before) continue; // deleted in the meantime
        const patch = r.question_type === 'NUMERICAL' ? { correct_answer: r.ai_answer } : r.question_type === 'MULTI' ? { correct_answer: lettersOf(r).split('').join(',') } : { correct_option: lettersOf(r) };
        const { error: failed } = await db.from('questions').update(patch as never).eq('id', r.id);
        if (failed) throw new Error(`Question ${r.question_number}: ${failed.message}`);
        done.push({ result: r, before });
      }
      toast.success(done.length === 1 ? `Question ${done[0].result.question_number}: answer is now ${done[0].result.ai_answer}` : `${done.length} answers fixed`);
    } catch (e) { toast.error((e as Error).message); }
    if (done.length) {
      const ids = new Set(done.map((d) => d.result.id));
      setVerify((v) => v.map((x) => (ids.has(x.id) ? { ...x, key: x.ai_answer, agrees: true, problems: x.problems?.filter((p) => !/answer/i.test(p)) } : x)));
      setFixed((f) => [...f, done]);
      onChanged();
    }
    setBusy(null);
  };
  const undoFix = async () => {
    const last = fixed[fixed.length - 1];
    setBusy('fix');
    try {
      for (const { result, before } of last) {
        const { error } = await db.from('questions').update(Object.fromEntries(ANSWER.map((k) => [k, before[k] ?? null])) as never).eq('id', result.id);
        if (error) throw new Error(error.message);
      }
      const old = new Map(last.map((d) => [d.result.id, d.result]));
      setVerify((v) => v.map((x) => old.get(x.id) ?? x));
      setFixed((f) => f.slice(0, -1));
      toast.success('The old answers are back');
    } catch (e) { toast.error(`${(e as Error).message}. Try Undo again.`); }
    onChanged();
    setBusy(null);
  };
  const sureFixes = verify.filter((r) => canFix(r) && r.sure);

  // ---- Solutions + translations editor
  const [editorOpen, setEditorOpen] = useState(false);
  const [rows, setRows] = useState<Row[]>([]);
  const [dirty, setDirty] = useState<Set<string>>(new Set());

  const openEditor = async () => {
    setBusy('editor');
    try {
      setRows(await loadQuestions(examId));
      setDirty(new Set());
      setEditorOpen(true);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not load questions');
    } finally {
      setBusy(null);
    }
  };

  const setField = (id: string, field: string, value: string) => {
    setRows((rs) => rs.map((r) => (r.id === id ? { ...r, [field]: value } : r)));
    setDirty((d) => new Set(d).add(id));
  };

  const draftSolutions = async () => {
    const missing = rows.filter((r) => !String(r.explanation ?? '').trim());
    if (!missing.length) return toast.info('Every question already has a solution');
    setBusy('solutions');
    try {
      for (let i = 0; i < missing.length; i += BATCH) {
        setProgress(`Drafting solutions ${i + 1}–${Math.min(i + BATCH, missing.length)} of ${missing.length}…`);
        const res = await callTool<{ id: string; solution: string | null }>({ action: 'solutions', exam_id: examId, question_ids: missing.slice(i, i + BATCH).map((q) => q.id) });
        for (const s of res.results) if (s.solution) setField(s.id, 'explanation', s.solution);
      }
      toast.success('Drafts added. Review them, then Save.');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'AI drafting failed');
    } finally {
      setBusy(null);
      setProgress('');
    }
  };

  const saveEditor = async () => {
    setBusy('save');
    try {
      const fields = ['explanation', 'question_text_alt', 'option_a_alt', 'option_b_alt', 'option_c_alt', 'option_d_alt'];
      for (const r of rows.filter((x) => dirty.has(x.id))) {
        const patch = Object.fromEntries(fields.map((f) => [f, String(r[f] ?? '').trim() || null]));
        const { error } = await db.from('questions').update(patch as never).eq('id', r.id);
        if (error) throw new Error(`Q${r.question_number}: ${error.message}`);
      }
      toast.success(`Saved ${dirty.size} question(s)`);
      setDirty(new Set());
      onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Save failed');
    } finally {
      setBusy(null);
    }
  };

  // ---- Copy from another exam
  const [copyOpen, setCopyOpen] = useState(false);
  const [sourceExam, setSourceExam] = useState('');
  const examMarks = useExamMarks(examId);

  const copyQuestions = async () => {
    if (!sourceExam) return;
    setBusy('copy');
    try {
      const existing = await loadQuestions(examId);
      const after = existing.reduce((m, q) => Math.max(m, Number(q.question_number) || 0), 0);
      const n = await copyAll(sourceExam, examId, { marks: examMarks, after }); // a 4-mark JEE question is worth 1 in an EAPCET exam
      if (!n) throw new Error('The selected exam has no questions');
      toast.success(`Copied ${n} question(s)`);
      setCopyOpen(false);
      onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Copy failed');
    } finally {
      setBusy(null);
    }
  };

  useEffect(() => {
    if (!autoCheck?.current || !examId) return;
    autoCheck.current = false;
    void runVerify();
  }, [examId]);

  const rowsById = new Map(rows.map((r) => [r.id, r]));

  return (
    <>
      <Button variant="outline" onClick={runVerify} disabled={!!busy} className="flex-1 xl:flex-none" title="AI solves every question and compares with your answer key">
        {busy === 'verify' ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <BrainCircuit className="w-4 h-4 mr-2" />}
        Check answers
      </Button>
      <Button variant="outline" onClick={openEditor} disabled={!!busy} className="flex-1 xl:flex-none">
        {busy === 'editor' ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Languages className="w-4 h-4 mr-2" />}
        Translations & Solutions
      </Button>
      <Button variant="outline" onClick={() => setCopyOpen(true)} disabled={!!busy} className="flex-1 xl:flex-none">
        <Copy className="w-4 h-4 mr-2" /> Copy From Exam
      </Button>

      {/* AI key check */}
      <Dialog open={verifyOpen} onOpenChange={(o) => { if (busy !== 'verify' && busy !== 'fix') setVerifyOpen(o); }}>
        <DialogContent className="max-w-4xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Check the answers</DialogTitle>
            <DialogDescription>
              The AI solves every question without seeing your answer. Where it gets another one, a second AI solves it too, and a third try decides. Nothing changes until you press Fix.
            </DialogDescription>
          </DialogHeader>
          {busy === 'verify' && (
            <p className="flex items-center gap-2 text-sm"><Loader2 className="h-4 w-4 animate-spin" /><span className="flex-1">{progress || 'Starting'}</span>
              <Button size="sm" variant="outline" onClick={() => { stopCheck.current = true; setProgress('Stopping after this step'); }}>Stop</Button></p>
          )}
          {wrote && <p className="rounded border border-warning bg-warning/10 p-3 text-sm">Students have already written this exam. After fixing an answer, recalculate their marks on the Results page.</p>}
          {(sureFixes.length > 0 || fixed.length > 0) && (
            <div className="flex flex-wrap items-center gap-2 rounded border p-3 text-sm">
              <span className="min-w-0 flex-1 basis-56">{sureFixes.length ? `${sureFixes.length} answer${sureFixes.length === 1 ? '' : 's'} where two AIs got the same other result` : 'The fixes are saved.'}</span>
              {fixed.length > 0 && <Button size="sm" variant="outline" disabled={!!busy} onClick={undoFix}><Undo2 className="mr-1.5 h-4 w-4" />Undo last fix</Button>}
              {sureFixes.length > 0 && <Button size="sm" disabled={!!busy} onClick={() => fix(sureFixes)}>{busy === 'fix' ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Wand2 className="mr-1.5 h-4 w-4" />}Fix all {sureFixes.length}</Button>}
            </div>
          )}
          <div className="space-y-2">
            {verify
              .slice()
              .sort((a, b) => Number(needsLook(b)) - Number(needsLook(a)) || Number(a.agrees !== false) - Number(b.agrees !== false) || a.confidence - b.confidence)
              .map((r) => {
                const issue = needsLook(r);
                const option = (key: string | null) => (r.question_type === 'NUMERICAL' || r.question_type === 'MULTI' ? '' : r.options?.['ABCD'.indexOf(optionLetters(key)[0])] || '');
                return (
                  <div key={r.id} className={`space-y-2 rounded border p-3 text-sm ${r.agrees === false ? 'border-destructive/40 bg-destructive/5' : issue ? 'border-warning/40 bg-warning/10' : ''}`}>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">{r.question_number}.</span>
                      {r.agrees === true && <Badge className="bg-success">Agrees</Badge>}
                      {r.agrees === false && <Badge variant="destructive">{r.sure ? 'Different' : 'Different, please check'}</Badge>}
                      {r.votes ? <Badge variant="outline">{r.votes === 1 ? '1 AI' : `${r.same} of ${r.votes} AIs`}, {Math.round(r.confidence * 100)}% sure</Badge> : <Badge variant="outline">{Math.round(r.confidence * 100)}% sure</Badge>}
                      {r.has_diagram && !r.saw_diagram && <Badge variant="outline">The AI did not see the picture</Badge>}
                      <span className="ml-auto flex flex-wrap gap-2">
                        {canFix(r) && <Button size="sm" disabled={!!busy && busy !== 'verify'} onClick={() => fix([r])}><Wand2 className="mr-1.5 h-4 w-4" />Fix: use {r.ai_answer}</Button>}
                        {issue && <Button size="sm" variant="outline" disabled={busy === 'fix'} onClick={() => { stopCheck.current = true; setVerifyOpen(false); onEdit(r.id); }}><Pencil className="mr-1.5 h-4 w-4" />Edit</Button>}
                      </span>
                    </div>
                    {issue && r.text && <div className="scroll-math"><MathRenderer content={r.text} /></div>}
                    <div className="grid gap-1 sm:grid-cols-2">
                      <p>Your answer: <strong>{r.key ?? 'none'}</strong> {issue && <MathRenderer content={option(r.key)} />}</p>
                      <p>AI: <strong>{r.ai_answer ?? 'none'}</strong> {issue && <MathRenderer content={option(r.ai_answer)} />}</p>
                    </div>
                    {!!r.problems?.length && <p className="font-medium text-destructive">{r.problems.join('. ')}</p>}
                    {r.note && <p className="text-muted-foreground"><MathRenderer content={r.note} /></p>}
                  </div>
                );
              })}
          </div>
        </DialogContent>
      </Dialog>

      {/* Translations & solutions */}
      <Dialog open={editorOpen} onOpenChange={(o) => !busy && setEditorOpen(o)}>
        <DialogContent className="max-w-5xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Translations & solutions</DialogTitle>
            <DialogDescription>
              Solutions are shown on scorecards only if the exam has "Show answers & solutions after results" on. Translations appear when the exam has a second language set.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-wrap gap-2 items-center">
            <Button variant="outline" onClick={draftSolutions} disabled={!!busy}>
              {busy === 'solutions' ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Sparkles className="w-4 h-4 mr-2" />}
              AI draft missing solutions
            </Button>
            {progress && <span className="text-sm text-muted-foreground">{progress}</span>}
          </div>
          <div className="space-y-6">
            {rows.map((r) => (
              <div key={r.id} className="rounded border p-3 space-y-2">
                <div className="flex items-start gap-2">
                  <Badge variant="outline">Q{r.question_number}</Badge>
                  <MathRenderer content={String(r.question_text ?? '')} className="text-sm" />
                </div>
                <div className="grid md:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label htmlFor={`exp-${r.id}`}>Solution</Label>
                    <Textarea id={`exp-${r.id}`} rows={4} value={String(rowsById.get(r.id)?.explanation ?? '')} onChange={(e) => setField(r.id, 'explanation', e.target.value)} />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor={`alt-${r.id}`}>Question (second language)</Label>
                    <Textarea id={`alt-${r.id}`} rows={4} value={String(r.question_text_alt ?? '')} onChange={(e) => setField(r.id, 'question_text_alt', e.target.value)} />
                  </div>
                </div>
                {String(r.question_type ?? 'MCQ') !== 'NUMERICAL' && (
                  <div className="grid sm:grid-cols-2 md:grid-cols-4 gap-2">
                    {(['a', 'b', 'c', 'd'] as const).map((k) => (
                      <Input key={k} aria-label={`Option ${k.toUpperCase()} second language`} placeholder={`Option ${k.toUpperCase()} (2nd language)`}
                        value={String(r[`option_${k}_alt`] ?? '')} onChange={(e) => setField(r.id, `option_${k}_alt`, e.target.value)} />
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
          <DialogFooter className="sticky bottom-0 bg-background pt-3">
            <span className="text-sm text-muted-foreground mr-auto">{dirty.size} unsaved change(s)</span>
            <Button variant="outline" onClick={() => setEditorOpen(false)} disabled={!!busy}>Close</Button>
            <Button onClick={saveEditor} disabled={!dirty.size || !!busy}>
              {busy === 'save' && <Loader2 className="w-4 h-4 mr-2 animate-spin" />} Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Copy from exam */}
      <Dialog open={copyOpen} onOpenChange={(o) => !busy && setCopyOpen(o)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Copy questions from another exam</DialogTitle>
            <DialogDescription>All questions (with answers, images, solutions and translations) are appended after the existing ones.</DialogDescription>
          </DialogHeader>
          <Select value={sourceExam} onValueChange={setSourceExam}>
            <SelectTrigger aria-label="Source exam"><SelectValue placeholder="Choose an exam" /></SelectTrigger>
            <SelectContent>
              {exams.filter((e) => e.id !== examId).map((e) => <SelectItem key={e.id} value={e.id}>{e.exam_name}</SelectItem>)}
            </SelectContent>
          </Select>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCopyOpen(false)} disabled={!!busy}>Cancel</Button>
            <Button onClick={copyQuestions} disabled={!sourceExam || !!busy}>
              {busy === 'copy' && <Loader2 className="w-4 h-4 mr-2 animate-spin" />} Copy questions
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
