import { useExamMarks } from '@/hooks/useExamMarks';
import { useState } from 'react';
import { BrainCircuit, Check, Copy, Languages, Loader2, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { askAi } from '@/lib/aiQuestions';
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
  question_type?: string | null;
  /** Mistakes found without AI: an empty option, no answer. */
  problems?: string[];
}

const BATCH = 10;
const needsLook = (r: VerifyResult) => r.agrees === false || r.confidence < 0.6 || !!r.problems?.length;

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
}

/**
 * Extra question tools for admins:
 *  - AI answer-key check (nothing changes unless the admin accepts a suggestion)
 *  - AI solution drafts (reviewed/edited before saving)
 *  - Translations & solutions editor (second language + explanation)
 *  - Copy questions from another exam (question bank)
 */
export function QuestionToolsPanel({ examId, exams, onChanged }: Props) {
  const [busy, setBusy] = useState<string | null>(null);
  const [progress, setProgress] = useState('');

  // ---- AI check
  const [verifyOpen, setVerifyOpen] = useState(false);
  const [verify, setVerify] = useState<VerifyResult[]>([]);


  const runVerify = async () => {
    setBusy('verify');
    setVerify([]);
    setVerifyOpen(true);
    try {
      const qs = await loadQuestions(examId);
      if (!qs.length) throw new Error('This exam has no questions yet');
      const { data: pictures } = await supabase.from('question_images').select('question_id, option_key').in('question_id', qs.map((q) => q.id)).not('option_key', 'is', null);
      const problemsOf = new Map(qs.map((q) => [q.id, questionProblems({
        type: q.question_type as string, text: q.question_text as string, key: answerKey(q as never), options: [q.option_a, q.option_b, q.option_c, q.option_d] as string[],
        pictures: (pictures || []).filter((p) => p.question_id === q.id).map((p) => String(p.option_key)),
      })]));
      const out: VerifyResult[] = [];
      for (let i = 0; i < qs.length; i += BATCH) {
        setProgress(`Checking questions ${i + 1}–${Math.min(i + BATCH, qs.length)} of ${qs.length}…`);
        const res = await callTool<VerifyResult>({ action: 'verify', exam_id: examId, question_ids: qs.slice(i, i + BATCH).map((q) => q.id) },
          (s) => setProgress(`The free AI is busy. Trying again in ${s} s (${i} of ${qs.length} checked)`));
        out.push(...res.results.map((r) => ({ ...r, problems: problemsOf.get(r.id) })));
        setVerify([...out]);
      }
      const issues = out.filter((r) => needsLook(r)).length;
      toast[issues ? 'warning' : 'success'](issues ? `${issues} question(s) need a look` : 'AI agrees with every answer');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'AI check failed');
    } finally {
      setBusy(null);
      setProgress('');
    }
  };

  const acceptAi = async (r: VerifyResult) => {
    const patch = r.question_type === 'NUMERICAL' ? { correct_answer: r.ai_answer }
      : r.question_type === 'MULTI' ? { correct_answer: optionLetters(r.ai_answer).split('').join(',') } : { correct_option: r.ai_answer?.toUpperCase().replace(/[^A-D]/g, '') };
    const { error } = await db.from('questions').update(patch as never).eq('id', r.id);
    if (error) return toast.error(error.message);
    toast.success(`Question ${r.question_number}: answer changed`);
    setVerify((v) => v.map((x) => (x.id === r.id ? { ...x, key: r.ai_answer, agrees: true } : x)));
    onChanged();
  };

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
      const [src, existing] = await Promise.all([loadQuestions(sourceExam), loadQuestions(examId)]);
      if (!src.length) throw new Error('The selected exam has no questions');
      let next = existing.reduce((m, q) => Math.max(m, Number(q.question_number) || 0), 0);
      const skip = new Set(['id', 'exam_id', 'created_at', 'updated_at', 'question_number', 'subjects']);
      const payload = src.map((q) => ({
        ...Object.fromEntries(Object.entries(q).filter(([k]) => !skip.has(k))),
        exam_id: examId,
        marks: examMarks, // a 4-mark JEE question is worth 1 in an EAPCET exam
        question_number: ++next,
      }));
      const { data: inserted, error } = await db.from('questions').insert(payload as never).select('id');
      if (error) throw new Error(error.message);

      // Option images follow their question (same order as inserted)
      const newIds = ((inserted as unknown as { id: string }[]) || []).map((r) => r.id);
      const idMap = new Map(src.map((q, i) => [q.id, newIds[i]]));
      const { data: imgs } = await supabase.from('question_images').select('*').in('question_id', src.map((q) => q.id));
      const imgRows = (imgs || [])
        .map((im) => {
          const { id: _id, created_at: _c, ...rest } = im as Record<string, unknown>;
          return { ...rest, question_id: idMap.get(String(im.question_id)) };
        })
        .filter((im) => im.question_id);
      if (imgRows.length) await supabase.from('question_images').insert(imgRows as never);

      toast.success(`Copied ${src.length} question(s)`);
      setCopyOpen(false);
      onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Copy failed');
    } finally {
      setBusy(null);
    }
  };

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
      <Dialog open={verifyOpen} onOpenChange={(o) => busy !== 'verify' && setVerifyOpen(o)}>
        <DialogContent className="max-w-4xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Check the answers</DialogTitle>
            <DialogDescription>
              The AI solves every question without seeing your answer, then the two are compared. Look at the ones that differ yourself. Nothing changes unless you accept it.
            </DialogDescription>
          </DialogHeader>
          {progress && <p className="text-sm flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> {progress}</p>}
          <div className="space-y-2">
            {verify
              .slice()
              .sort((a, b) => Number(needsLook(b)) - Number(needsLook(a)) || Number(a.agrees !== false) - Number(b.agrees !== false) || a.confidence - b.confidence)
              .map((r) => {
                const issue = needsLook(r);
                return (
                  <div key={r.id} className={`rounded border p-3 text-sm ${r.agrees === false ? 'border-destructive/40 bg-destructive/10' : issue ? 'border-warning/40 bg-warning/10' : ''}`}>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">Q{r.question_number}</span>
                      <span>Key: <strong>{r.key ?? '—'}</strong></span>
                      <span>AI: <strong>{r.ai_answer ?? '—'}</strong></span>
                      <Badge variant="outline">{Math.round(r.confidence * 100)}% sure</Badge>
                      {r.agrees === true && <Badge className="bg-success">Agrees</Badge>}
                      {r.agrees === false && <Badge variant="destructive">Disagrees</Badge>}
                      {r.has_diagram && <Badge variant="outline">Has diagram (AI can't see it)</Badge>}
                      {r.agrees === false && r.ai_answer && (
                        <Button size="sm" variant="outline" className="ml-auto" onClick={() => acceptAi(r)}>
                          <Check className="w-3 h-3 mr-1" /> Use AI answer
                        </Button>
                      )}
                    </div>
                    {!!r.problems?.length && <p className="mt-1 font-medium text-destructive">{r.problems.join('. ')}</p>}
                    {r.note && <p className="text-muted-foreground mt-1">{r.note}</p>}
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
