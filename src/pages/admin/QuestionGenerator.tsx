import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, Copy, ExternalLink, Globe, Loader2, RefreshCw, Save, Sparkles, Square, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { AdminLayout } from '@/components/admin/AdminLayout';
import { QuestionPreviewCard } from '@/components/admin/QuestionPreviewCard';
import { MathRenderer } from '@/components/exam/MathRenderer';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { cleanFigure, drawFigure, svgToJpeg, type AnyFigure } from '@/lib/figures';
import { rememberLocalPreview } from '@/lib/storageUrl';
import { saveQuestions, type QuestionToSave } from '@/lib/saveQuestions';
import { chaptersFor, OFFICIAL_PAPERS } from '@/lib/syllabus';
import { checkFormat, getFormat, TYPE_NAMES, type QuestionType } from '../../../supabase/functions/_shared/examFormats';
import { judgeAnswer } from '../../../supabase/functions/_shared/scoring';
import type { GeneratedQuestion } from '../../../supabase/functions/_shared/questionGen';

type Check =
  | { status: 'checking' | 'edited' | 'unchecked' }
  | { status: 'agrees' | 'differs' | 'unsure'; answer: string | null; note: string; independent: boolean };

interface Candidate extends QuestionToSave {
  selected: boolean;
  figure: AnyFigure | null;
  /** The question needs a diagram that could not be drawn. */
  figureFailed: boolean;
  writer: string;
  check: Check;
  /** Name of the exam it was copied from. */
  from?: string;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- rows also carry columns that are newer than the generated types
type Row = Record<string, any>;
interface Part { subject: string; type: QuestionType; marks: number; count: number }

const BATCH = 3;
const COPY_LIMIT = 200;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const sample = <T,>(list: T[], n: number) => [...list].sort(() => Math.random() - 0.5).slice(0, n);
const newId = () => crypto.randomUUID();
const dbType = (q: QuestionToSave): QuestionType => (q.questionType === 'FILL_BLANK' ? 'NUMERICAL' : q.questionType || 'MCQ');
const mentionsFigure = (text: string) => /\b(as shown|shown in|(?:in|from) the (?:figure|diagram|graph|circuit)|the (?:given|adjoining|following) (?:figure|diagram|graph|circuit))\b/i.test(text);

async function callGenerator<T>(body: Record<string, unknown>, stopped: () => boolean): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const { data, error } = await supabase.functions.invoke('generate-questions', { body });
    if (error) throw new Error('The question generator did not answer. Check that the generate-questions function is deployed and that you are signed in.');
    if (data?.success) return data as T;
    // The free AI plans allow a few questions each minute.
    if (!data?.busy || attempt >= 3 || stopped()) throw new Error(data?.error || 'The question generator failed');
    for (let s = 0; s < 25 && !stopped(); s++) await wait(1000);
  }
}

function CheckBadge({ check, writer }: { check: Check; writer: string }) {
  switch (check.status) {
    case 'checking': return <Badge variant="outline"><Loader2 className="mr-1 h-3 w-3 animate-spin" />Second AI is solving it</Badge>;
    case 'agrees': return <Badge className="bg-green-700"><CheckCircle2 className="mr-1 h-3 w-3" />{check.independent ? 'Second AI got the same answer' : 'Same AI solved it again: same answer'}</Badge>;
    case 'differs': return <Badge variant="destructive"><AlertTriangle className="mr-1 h-3 w-3" />Second AI got {check.answer}</Badge>;
    case 'unsure': return <Badge variant="outline" className="border-amber-500"><AlertTriangle className="mr-1 h-3 w-3" />Second AI is not sure</Badge>;
    case 'edited': return <Badge variant="secondary">Edited by you</Badge>;
    default: return writer ? <Badge variant="outline" className="border-amber-500">Answer not checked</Badge> : null;
  }
}

export default function QuestionGenerator() {
  const [params, setParams] = useSearchParams();
  const examId = params.get('exam') || '';
  const [exams, setExams] = useState<Row[]>([]);
  const [existing, setExisting] = useState<Row[]>([]);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [subject, setSubject] = useState('');
  const [type, setType] = useState<QuestionType>('MCQ');
  const [count, setCount] = useState(3);
  const [chapters, setChapters] = useState<string[]>([]);
  const [otherChapters, setOtherChapters] = useState('');
  const [difficulty, setDifficulty] = useState('mixed');
  const [diagrams, setDiagrams] = useState('useful');
  const [instructions, setInstructions] = useState('');
  const [sourceId, setSourceId] = useState('');
  const [sourceRows, setSourceRows] = useState<Row[]>([]);
  const [useWeb, setUseWeb] = useState(false);
  const [progress, setProgress] = useState('');
  const [saving, setSaving] = useState(false);
  const stop = useRef(false);

  const exam = exams.find((e) => e.id === examId);
  const format = getFormat(exam?.exam_format);
  const busy = !!progress;

  useEffect(() => {
    supabase.from('exams').select('*').order('exam_date', { ascending: false })
      .then(({ data, error }) => { if (error) toast.error(error.message); setExams(data || []); });
  }, []);

  const loadExisting = useCallback(async () => {
    if (!examId) return setExisting([]);
    const { data, error } = await supabase.from('questions').select('*').eq('exam_id', examId).order('question_number');
    if (error) toast.error(error.message);
    setExisting(data || []);
  }, [examId]);
  useEffect(() => { loadExisting(); }, [loadExisting]);

  useEffect(() => {
    if (!sourceId) return setSourceRows([]);
    let stale = false;
    supabase.from('questions').select('*').eq('exam_id', sourceId).order('question_number')
      .then(({ data, error }) => { if (stale) return; if (error) toast.error(error.message); setSourceRows(data || []); });
    return () => { stale = true; };
  }, [sourceId]);

  const subjects = useMemo(() => format
    ? format.subjects.map((s) => s.name)
    : [...new Set([...existing.map((q) => q.section_name as string).filter(Boolean), 'Mathematics', 'Physics', 'Chemistry', 'Botany', 'Zoology'])], [format, existing]);
  useEffect(() => { if (subjects.length && !subjects.includes(subject)) setSubject(subjects[0]); }, [subjects, subject]);
  useEffect(() => { setChapters([]); }, [subject, examId]);
  const chapterList = chaptersFor(exam?.exam_format, subject);

  // What the exam still needs, counting the questions waiting on this page.
  const missing = useMemo((): Part[] => {
    if (!format) return [];
    const all = [...existing, ...candidates.map((c) => ({ section_name: c.sectionName, question_type: dbType(c), marks: c.marks }))];
    return checkFormat(format, all).rows.filter((r) => r.need > r.have).map((r) => ({ subject: r.subject, type: r.type, marks: r.marks, count: r.need - r.have }));
  }, [format, existing, candidates]);

  const marksFor = (s: string, t: QuestionType): number =>
    format?.subjects.find((x) => x.name === s)?.parts.find((p) => p.type === t)?.marks ?? (Number(exam?.marks_per_question) || 4);

  const patch = (id: string, change: Partial<Candidate> | ((c: Candidate) => Partial<Candidate>)) =>
    setCandidates((list) => list.map((c) => (c.id === id ? { ...c, ...(typeof change === 'function' ? change(c) : change) } : c)));

  /** The other AI solves the questions without seeing the answers; only then are the two compared. */
  const checkBatch = async (batch: Candidate[]) => {
    batch.forEach((c) => patch(c.id, { check: { status: 'checking' } }));
    try {
      const res = await callGenerator<{ independent: boolean; results: { answer: string | null; confidence: number; note: string }[] }>({
        action: 'check',
        writer: batch[0].writer,
        questions: batch.map((c) => ({
          question_type: dbType(c), question_text: c.questionText, figure: c.figure, has_picture: !!c.imageUrl,
          options: c.questionType === 'FILL_BLANK' ? null : [c.optionA, c.optionB, c.optionC, c.optionD],
        })),
      }, () => stop.current);
      batch.forEach((c, i) => {
        const r = res.results[i];
        const agrees = !!r?.answer && judgeAnswer(
          { question_type: dbType(c), correct_option: c.correctOption || null, correct_answer: c.correctAnswer || null },
          { selected_option: r.answer.toUpperCase().replace(/[^A-D]/g, ''), text_answer: r.answer },
        ).status === 'correct';
        const status = !r?.answer || r.confidence < 0.5 ? 'unsure' : agrees ? 'agrees' : 'differs';
        patch(c.id, (now) => (now.check.status !== 'checking' ? {} : {
          check: { status, answer: r?.answer ?? null, note: r?.note || '', independent: res.independent },
          selected: status === 'agrees' && !now.figureFailed,
        }));
      });
    } catch (e) {
      batch.forEach((c) => patch(c.id, { check: { status: 'unchecked' } }));
      throw e;
    }
  };

  const generate = async (parts: Part[], anyChapter: boolean) => {
    if (!exam || busy) return;
    stop.current = false;
    const total = parts.reduce((n, p) => n + p.count, 0);
    const notes = new Map<string, string>();
    const written: string[] = [];
    let done = 0;
    let dropped = 0;
    try {
      for (const part of parts) {
        const typed = otherChapters.split(/[,\n]/).map((c) => c.trim()).filter(Boolean);
        const chosen = anyChapter ? [] : [...chapters, ...typed];
        const pool = chosen.length ? chosen : chaptersFor(exam.exam_format, part.subject);
        if (useWeb && !notes.has(part.subject)) {
          setProgress(`Looking online: recent ${part.subject} questions…`);
          try {
            notes.set(part.subject, (await callGenerator<{ notes: string }>({ action: 'research', format: exam.exam_format, subject: part.subject, chapters: chosen }, () => stop.current)).notes);
          } catch (e) {
            notes.set(part.subject, '');
            toast.warning(`${e instanceof Error ? e.message : 'Web search failed'}. Continuing without it.`);
          }
        }
        const examples = sourceRows.filter((q) => (q.question_type || 'MCQ') === part.type && sameSection(q.section_name, part.subject));
        // Two extra tries make up for questions that were dropped as incomplete.
        let left = part.count;
        for (let tries = Math.ceil(part.count / BATCH) + 2; left > 0 && tries > 0 && !stop.current; tries--) {
          setProgress(`Writing ${part.subject}, ${TYPE_NAMES[part.type]}: ${done} of ${total} ready`);
          const res = await callGenerator<{ model: string; questions: GeneratedQuestion[]; dropped: number }>({
            action: 'write', format: exam.exam_format, subject: part.subject, type: part.type, count: Math.min(BATCH, left),
            chapters: sample(pool, BATCH), difficulty, diagrams, instructions: instructions || undefined,
            examples: sample(examples, 3).map((q) => [q.question_text, q.option_a, q.option_b, q.option_c, q.option_d].filter(Boolean).join(' | ')),
            avoid: [...written, ...sample(existing.filter((q) => sameSection(q.section_name, part.subject)).map((q) => q.question_text as string), 20)].slice(0, 30),
            research: notes.get(part.subject) || undefined,
          }, () => stop.current);
          dropped += res.dropped;
          const batch = res.questions.slice(0, left).map((q): Candidate => {
            const figure = cleanFigure(q.figure);
            const isNumber = q.question_type === 'NUMERICAL';
            return {
              id: newId(), questionNumber: 0, questionText: q.question_text, sectionName: part.subject, subject: q.chapter,
              optionA: q.options?.[0] ?? '', optionB: q.options?.[1] ?? '', optionC: q.options?.[2] ?? '', optionD: q.options?.[3] ?? '',
              questionType: isNumber ? 'FILL_BLANK' : q.question_type as Exclude<QuestionType, 'NUMERICAL'>,
              correctOption: isNumber || q.question_type === 'MULTI' ? '' : q.answer, correctAnswer: isNumber || q.question_type === 'MULTI' ? q.answer : null,
              marks: part.marks, negativeMarks: 0, isValid: true, errors: [], hasLatex: true, imageUrl: null, solution: q.solution,
              figure, figureFailed: !figure && (!!q.figure || mentionsFigure(q.question_text)),
              writer: res.model, selected: false, check: { status: 'unchecked' },
            };
          });
          if (!batch.length) continue;
          written.push(...batch.map((c) => c.questionText));
          setCandidates((list) => [...list, ...batch]);
          left -= batch.length;
          done += batch.length;
          setProgress(`A second AI is solving them: ${done} of ${total} written`);
          await checkBatch(batch);
        }
      }
      if (!stop.current) toast.success(`${done} question(s) ready${dropped ? `; ${dropped} incomplete one(s) thrown away` : ''}. Read each one before saving.`);
    } catch (e) {
      toast.error(`${e instanceof Error ? e.message : 'Generation failed'}. ${done} question(s) are ready below.`);
    } finally {
      setProgress('');
    }
  };

  const copyFromSource = async () => {
    const source = exams.find((e) => e.id === sourceId);
    const rows = sourceRows.filter((q) => sameSection(q.section_name, subject)).slice(0, COPY_LIMIT);
    if (!source || !rows.length) return toast.error(`No ${subject} questions in that exam`);
    const { data: pictures, error } = await supabase.from('question_images').select('question_id, image_url, option_key').in('question_id', rows.map((q) => q.id));
    if (error) return toast.error(error.message);
    const picture = (id: string, key: string) => pictures?.find((p) => p.question_id === id && p.option_key === key)?.image_url ?? null;
    const have = new Set([...existing.map((q) => q.question_text), ...candidates.map((c) => c.questionText)]);
    const fresh = rows.filter((q) => !have.has(q.question_text));
    setCandidates((list) => [...list, ...fresh.map((q): Candidate => ({
      id: newId(), questionNumber: 0, questionText: q.question_text, sectionName: subject,
      optionA: q.option_a ?? '', optionB: q.option_b ?? '', optionC: q.option_c ?? '', optionD: q.option_d ?? '',
      optionAImage: picture(q.id, 'A'), optionBImage: picture(q.id, 'B'), optionCImage: picture(q.id, 'C'), optionDImage: picture(q.id, 'D'),
      questionType: q.question_type === 'NUMERICAL' ? 'FILL_BLANK' : q.question_type || 'MCQ',
      correctOption: q.correct_option ?? '', correctAnswer: q.correct_answer || (q.question_type === 'NUMERICAL' ? q.correct_option : null),
      marks: marksFor(subject, q.question_type || 'MCQ'), negativeMarks: 0, isValid: true, errors: [], hasLatex: true,
      imageUrl: q.image_url, solution: q.explanation, figure: null, figureFailed: false, writer: '', selected: false,
      check: { status: 'unchecked' }, from: source.exam_name,
    }))]);
    toast.success(`${fresh.length} question(s) listed below. Tick the ones to use.${rows.length > fresh.length ? ` ${rows.length - fresh.length} are already in this exam.` : ''}`);
  };

  const recheck = async (c: Candidate) => {
    stop.current = false;
    try { await checkBatch([c]); } catch (e) { toast.error(e instanceof Error ? e.message : 'Check failed'); }
  };

  const chosen = candidates.filter((c) => c.selected);
  const save = async () => {
    const bad = chosen.find((c) => !c.isValid);
    if (bad) return toast.error(`Fix this question first: ${bad.errors.join(', ')}`);
    setSaving(true);
    try {
      const ready: QuestionToSave[] = [];
      for (const c of chosen) {
        let imageUrl = c.imageUrl;
        if (!imageUrl && c.figure) {
          const { blob } = await svgToJpeg(drawFigure(c.figure));
          const path = `question-images/figure-${newId()}.jpg`;
          const { error } = await supabase.storage.from('question-uploads').upload(path, blob, { contentType: 'image/jpeg' });
          if (error) throw new Error(`The diagram could not be saved: ${error.message}`);
          imageUrl = supabase.storage.from('question-uploads').getPublicUrl(path).data.publicUrl;
          rememberLocalPreview(imageUrl, blob);
          patch(c.id, { imageUrl }); // not uploaded twice if the save has to be repeated
        }
        ready.push({ ...c, imageUrl, needsReview: !c.from && c.check.status !== 'agrees' && c.check.status !== 'edited' });
      }
      const n = await saveQuestions(examId, null, ready);
      const ids = new Set(chosen.map((c) => c.id));
      setCandidates((list) => list.filter((c) => !ids.has(c.id)));
      toast.success(`${n} question(s) added to ${exam?.exam_name}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : (e as { message?: string })?.message || 'Could not save');
    } finally {
      setSaving(false);
      loadExisting();
    }
  };

  const missingHere = missing.filter((m) => m.subject === subject);
  const sum = (list: Part[]) => list.reduce((n, p) => n + p.count, 0);

  return (
    <AdminLayout title="Question Generator" description="Write JEE and EAPCET questions, or reuse past papers">
      <div className="space-y-6">
        <Card>
          <CardContent className="grid gap-4 pt-6 md:grid-cols-2">
            <div>
              <Label htmlFor="exam">Exam</Label>
              <Select value={examId} onValueChange={(v) => { setParams({ exam: v }); setCandidates([]); }} disabled={busy || saving}>
                <SelectTrigger id="exam" className="mt-1"><SelectValue placeholder="Choose the exam to fill" /></SelectTrigger>
                <SelectContent>{exams.map((e) => <SelectItem key={e.id} value={e.id}>{e.exam_name}</SelectItem>)}</SelectContent>
              </Select>
              {exam && (
                <p className="mt-2 text-sm text-muted-foreground">
                  {existing.length} questions now. {format ? format.name : <>No exam format yet. <Link className="underline" to={`/admin/exams/${examId}/edit`}>Choose JEE or EAPCET</Link> to set the level and marks.</>}
                </p>
              )}
            </div>
            <div>
              <Label htmlFor="subject">Subject</Label>
              <Select value={subject} onValueChange={setSubject} disabled={!exam || busy}>
                <SelectTrigger id="subject" className="mt-1"><SelectValue /></SelectTrigger>
                <SelectContent>{subjects.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          </CardContent>
        </Card>

        {exam && (
          <Tabs defaultValue="write" className="space-y-4">
            <TabsList>
              <TabsTrigger value="write">Write new</TabsTrigger>
              <TabsTrigger value="past">Past papers</TabsTrigger>
            </TabsList>

            <TabsContent value="write">
              <Card>
                <CardHeader>
                  <CardTitle>Write new questions</CardTitle>
                  <CardDescription>One AI writes the questions and a different one solves them without seeing the answers. You decide what is saved.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-5">
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    <div>
                      <Label htmlFor="type">Question type</Label>
                      <Select value={type} onValueChange={(v) => setType(v as QuestionType)}>
                        <SelectTrigger id="type" className="mt-1"><SelectValue /></SelectTrigger>
                        <SelectContent>{(Object.keys(TYPE_NAMES) as QuestionType[]).map((t) => <SelectItem key={t} value={t}>{TYPE_NAMES[t]}</SelectItem>)}</SelectContent>
                      </Select>
                    </div>
                    <div>
                      <Label htmlFor="count">How many</Label>
                      <Input id="count" type="number" min={1} max={30} className="mt-1" value={count} onChange={(e) => setCount(Math.min(30, Math.max(1, parseInt(e.target.value) || 1)))} />
                    </div>
                    <div>
                      <Label htmlFor="difficulty">Difficulty</Label>
                      <Select value={difficulty} onValueChange={setDifficulty}>
                        <SelectTrigger id="difficulty" className="mt-1"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="mixed">Mixed, like the real exam</SelectItem>
                          <SelectItem value="easy">Easy</SelectItem>
                          <SelectItem value="medium">Medium</SelectItem>
                          <SelectItem value="hard">Hard</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div>
                      <Label htmlFor="diagrams">Diagrams</Label>
                      <Select value={diagrams} onValueChange={setDiagrams}>
                        <SelectTrigger id="diagrams" className="mt-1"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="useful">Where they help</SelectItem>
                          <SelectItem value="all">In every question</SelectItem>
                          <SelectItem value="none">None</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  <fieldset>
                    <legend className="text-sm font-medium">Chapters {chapters.length ? `(${chapters.length} chosen)` : '(none chosen: whole syllabus)'}</legend>
                    <div className="mt-2 grid max-h-56 gap-2 overflow-y-auto rounded border p-3 sm:grid-cols-2 lg:grid-cols-3">
                      {chapterList.map((c) => (
                        <label key={c} className="flex items-start gap-2 text-sm">
                          <Checkbox checked={chapters.includes(c)} onCheckedChange={(on) => setChapters((list) => (on ? [...list, c] : list.filter((x) => x !== c)))} />
                          {c}
                        </label>
                      ))}
                    </div>
                    <Input className="mt-2" aria-label="Other chapters" placeholder="Other chapters or topics, separated by commas" value={otherChapters} onChange={(e) => setOtherChapters(e.target.value)} />
                  </fieldset>

                  <div>
                    <Label htmlFor="notes">Your instructions (optional)</Label>
                    <Textarea id="notes" className="mt-1" rows={2} maxLength={600} value={instructions} onChange={(e) => setInstructions(e.target.value)} placeholder="For example: include two assertion and reason questions" />
                  </div>

                  <div className="grid gap-4 md:grid-cols-2">
                    <div>
                      <Label htmlFor="model">Match the level of (optional)</Label>
                      <SourceSelect id="model" exams={exams} examId={examId} value={sourceId} onChange={setSourceId} />
                      <p className="mt-1 text-xs text-muted-foreground">Choose an exam holding a real past paper. The AI sees a few of its questions as examples.</p>
                    </div>
                    <div className="flex items-start gap-3 pt-6">
                      <Switch id="web" checked={useWeb} onCheckedChange={setUseWeb} />
                      <Label htmlFor="web" className="leading-snug">
                        <Globe className="mr-1 inline h-4 w-4" />Look online first
                        <span className="block text-xs font-normal text-muted-foreground">Searches the web for what this exam asked recently. Slower, and uses more of the daily free AI limit.</span>
                      </Label>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <Button disabled={busy || !subject} onClick={() => generate([{ subject, type, marks: marksFor(subject, type), count }], false)}>
                      <Sparkles className="mr-2 h-4 w-4" />Write {count} question{count > 1 ? 's' : ''}
                    </Button>
                    {missingHere.length > 0 && (
                      <Button variant="outline" disabled={busy} onClick={() => generate(missingHere, false)}>Fill {subject} ({sum(missingHere)} missing)</Button>
                    )}
                    {missing.length > missingHere.length && (
                      <Button variant="outline" disabled={busy} onClick={() => generate(missing, true)}>Fill the whole paper ({sum(missing)} missing)</Button>
                    )}
                    {busy && <Button variant="destructive" onClick={() => { stop.current = true; setProgress('Stopping after this step…'); }}><Square className="mr-2 h-4 w-4" />Stop</Button>}
                  </div>
                  <p className="text-sm text-muted-foreground" role="status" aria-live="polite">
                    {busy ? <><Loader2 className="mr-2 inline h-4 w-4 animate-spin" />{progress}. Keep this page open.</> : 'Free AI plans allow only a few questions each minute, so a full paper takes a while and may need more than one day.'}
                  </p>
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="past">
              <Card>
                <CardHeader>
                  <CardTitle>Past papers</CardTitle>
                  <CardDescription>Keep each past paper as its own exam in Draft. Then reuse its questions here, or use it as the level to match.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-5">
                  <div>
                    <p className="text-sm font-medium">1. Download the paper and its key from the official site</p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {OFFICIAL_PAPERS.map((p) => (
                        <Button key={p.url} variant="outline" size="sm" asChild><a href={p.url} target="_blank" rel="noreferrer">{p.name}<ExternalLink className="ml-2 h-3 w-3" /></a></Button>
                      ))}
                    </div>
                  </div>
                  <p className="text-sm"><span className="font-medium">2. Create a draft exam for it</span>, choose the same exam format, and add the PDF in <Link className="underline" to="/admin/questions">Questions</Link>, Upload. Check the answers against the official key. The PDF reader finds one answer only: for JEE Advanced, change those questions to One or more correct and tick every right option.</p>
                  <div>
                    <Label htmlFor="copy">3. Copy {subject} questions from</Label>
                    <div className="mt-1 flex flex-wrap items-center gap-3">
                      <div className="min-w-64 flex-1"><SourceSelect id="copy" exams={exams} examId={examId} value={sourceId} onChange={setSourceId} /></div>
                      <Button disabled={!sourceId || busy} onClick={copyFromSource}><Copy className="mr-2 h-4 w-4" />List its {subject} questions</Button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            </TabsContent>
          </Tabs>
        )}

        {candidates.length > 0 && (
          <section className="space-y-4" aria-label="Questions to review">
            <div className="sticky top-0 z-10 flex flex-wrap items-center gap-3 rounded border bg-background p-3">
              <span className="font-medium">{candidates.length} to review, {chosen.length} ticked</span>
              <Button variant="outline" size="sm" onClick={() => setCandidates((l) => l.map((c) => ({ ...c, selected: chosen.length === 0 })))}>{chosen.length ? 'Untick all' : 'Tick all'}</Button>
              <Button size="sm" className="ml-auto" disabled={!chosen.length || saving} onClick={save}>
                {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}Save {chosen.length} to the exam
              </Button>
            </div>
            {candidates.map((c) => (
              <div key={c.id} className="space-y-2 rounded border p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Checkbox checked={c.selected} aria-label="Use this question" onCheckedChange={(on) => patch(c.id, { selected: on === true })} />
                  {c.from ? <Badge variant="secondary">From {c.from}</Badge> : <CheckBadge check={c.check} writer={c.writer} />}
                  {c.figureFailed && !c.imageUrl && <Badge variant="destructive">Needs a picture: edit and upload one</Badge>}
                  <div className="ml-auto flex gap-1">
                    <Button size="sm" variant="ghost" disabled={busy || c.check.status === 'checking'} onClick={() => recheck(c)}><RefreshCw className="mr-1 h-4 w-4" />{c.writer ? 'Check again' : 'Check the answer'}</Button>
                    <Button size="sm" variant="ghost" aria-label="Remove this question" onClick={() => setCandidates((l) => l.filter((x) => x.id !== c.id))}><Trash2 className="h-4 w-4" /></Button>
                  </div>
                </div>
                {'note' in c.check && c.check.status !== 'agrees' && c.check.note && <p className="text-sm text-amber-800 dark:text-amber-300">Second AI: {c.check.note}</p>}
                {c.figure && !c.imageUrl && (
                  <div className="relative mx-auto w-fit">
                    <img className="max-h-64 rounded border bg-white" alt="Diagram for this question" src={`data:image/svg+xml;utf8,${encodeURIComponent(drawFigure(c.figure))}`} />
                    <Button size="sm" variant="ghost" className="absolute right-1 top-1" aria-label="Remove the diagram" onClick={() => patch(c.id, { figure: null, figureFailed: mentionsFigure(c.questionText) })}><Trash2 className="h-4 w-4" /></Button>
                  </div>
                )}
                <QuestionPreviewCard question={c} sectionName={c.sectionName || ''} onUpdate={(u) => patch(c.id, (now) => ({ ...now, ...u, figure: now.figure, figureFailed: now.figureFailed, check: { status: 'edited' }, selected: u.isValid }))} />
                {c.solution && (
                  <details className="text-sm">
                    <summary className="cursor-pointer font-medium">Solution</summary>
                    <div className="mt-2 whitespace-pre-wrap"><MathRenderer content={c.solution} /></div>
                  </details>
                )}
              </div>
            ))}
          </section>
        )}
      </div>
    </AdminLayout>
  );
}

function sameSection(a: string | null | undefined, b: string): boolean {
  const key = (s: string) => s.trim().toLowerCase().replace(/^math.*/, 'maths');
  return key(a || '') === key(b);
}

function SourceSelect({ id, exams, examId, value, onChange }: { id: string; exams: Row[]; examId: string; value: string; onChange: (v: string) => void }) {
  return (
    <Select value={value || 'none'} onValueChange={(v) => onChange(v === 'none' ? '' : v)}>
      <SelectTrigger id={id} className="mt-1"><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectItem value="none">No exam chosen</SelectItem>
        {exams.filter((e) => e.id !== examId).map((e) => <SelectItem key={e.id} value={e.id}>{e.exam_name}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}
