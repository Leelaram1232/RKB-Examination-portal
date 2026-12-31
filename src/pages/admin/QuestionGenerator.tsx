import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Copy, ExternalLink, Globe, Loader2, Save, Sparkles, Square } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { AdminLayout } from '@/components/admin/AdminLayout';
import { PatternRows } from '@/components/admin/PatternRows';
import { CandidateCard } from '@/components/admin/CandidateCard';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { askAi, checkAnswers, CHECK_BATCH as BATCH, dbType, drawAgain, needsPicture, newId, readyToSave, toCandidate, type Candidate } from '@/lib/aiQuestions';
import { shareOut, type Part } from '@/lib/extras';
import { setPattern } from '@/lib/arrangeQuestions';
import { tellAppExamChanged } from '@/lib/appSync';
import { repeatGroups, repeatsOf, type Compared } from '@/lib/repeats';
import { examSessions } from '@/lib/rows';
import { cn } from '@/lib/utils';
import { saveQuestions, type QuestionToSave } from '@/lib/saveQuestions';
import { chaptersFor, OFFICIAL_PAPERS } from '@/lib/syllabus';
import { checkFormat, EXAM_FORMATS, formatQuestions, getFormat, TYPE_NAMES, type FormatRow, type QuestionType } from '../../../supabase/functions/_shared/examFormats';
import type { Extra, GeneratedQuestion } from '../../../supabase/functions/_shared/questionGen';
import { hasTable } from '../../../supabase/functions/_shared/tables';

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- rows also carry columns that are newer than the generated types
type Row = Record<string, any>;

const COPY_LIMIT = 200;
const rowText = (q: Row): Compared => ({ text: q.question_text, options: [q.option_a, q.option_b, q.option_c, q.option_d], type: q.question_type, picture: !!q.image_url });
const candidateText = (c: Candidate): Compared => ({ text: c.questionText, options: [c.optionA, c.optionB, c.optionC, c.optionD], type: c.questionType, picture: !!c.imageUrl || !!c.figure });
const sum = (list: Part[]) => list.reduce((n, p) => n + p.count, 0);
const partsOf = (rows: FormatRow[]): Part[] => rows.filter((r) => r.need > r.have).map((r) => ({ subject: r.subject, type: r.type, marks: r.marks, count: r.need - r.have }));
const sample = <T,>(list: T[], n: number) => [...list].sort(() => Math.random() - 0.5).slice(0, n);

export default function QuestionGenerator() {
  const [params, setParams] = useSearchParams();
  const examId = params.get('exam') || '';
  const [exams, setExams] = useState<Row[]>([]);
  const [existing, setExisting] = useState<Row[]>([]);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [formatId, setFormatId] = useState(''); // chosen here; the exam gets it when questions are saved
  const [subject, setSubject] = useState('');
  const [type, setType] = useState<QuestionType>('MCQ');
  const [count, setCount] = useState(3);
  const [chapters, setChapters] = useState<string[]>([]);
  const [otherChapters, setOtherChapters] = useState('');
  const [difficulty, setDifficulty] = useState('mixed');
  const [extras, setExtras] = useState<Record<Extra, { on: boolean; count: number }>>({ diagram: { on: false, count: 5 }, table: { on: false, count: 3 } });
  const [short, setShort] = useState<Part[]>([]); // asked for, but not written
  const anywhere = useRef(true); // they may come from the whole syllabus
  const [instructions, setInstructions] = useState('');
  const [sourceId, setSourceId] = useState('');
  const [sourceRows, setSourceRows] = useState<Row[]>([]);
  const [useWeb, setUseWeb] = useState(false);
  const [progress, setProgress] = useState('');
  const [saving, setSaving] = useState(false);
  const stop = useRef(false);

  const exam = exams.find((e) => e.id === examId);
  const format = getFormat(formatId || exam?.exam_format);
  const newFormat = !!format && exam?.exam_format !== format.id;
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
  const chapterList = chaptersFor(format?.id, subject);

  // What the exam still needs, counting the questions waiting on this page.
  const pattern = useMemo(() => {
    if (!format) return null;
    const all = [...existing, ...candidates.map((c) => ({ section_name: c.sectionName, question_type: dbType(c), marks: c.marks }))];
    // With another pattern the marks change when questions are saved, so they are counted as they will be.
    const marks = (q: Row) => {
      const parts = format.subjects.flatMap((s) => s.parts).filter((p) => p.type === (q.question_type || 'MCQ'));
      return (parts.find((p) => p.marks === Number(q.marks)) ?? parts[0])?.marks ?? q.marks;
    };
    const found = checkFormat(format, all.map((q) => ({ ...q, marks: marks(q) })));
    const noSection = all.filter((q) => !format.subjects.some((s) => sameSection(q.section_name, s.name))).length;
    return { rows: found.rows, noSection, otherType: found.other - noSection };
  }, [format, existing, candidates]);
  const missing = useMemo(() => partsOf(pattern?.rows ?? []), [pattern]);

  const marksFor = (s: string, t: QuestionType): number =>
    format?.subjects.find((x) => x.name === s)?.parts.find((p) => p.type === t)?.marks ?? (Number(exam?.marks_per_question) || 4);

  const patch = (id: string, change: Partial<Candidate> | ((c: Candidate) => Partial<Candidate>)) =>
    setCandidates((list) => list.map((c) => (c.id === id ? { ...c, ...(typeof change === 'function' ? change(c) : change) } : c)));

  const checkBatch = async (batch: Candidate[]) => {
    batch.forEach((c) => patch(c.id, { check: { status: 'checking' } }));
    try {
      const checks = await checkAnswers(batch, () => stop.current);
      batch.forEach((c, i) => patch(c.id, (now) => (now.check.status !== 'checking' ? {} : { check: checks[i], selected: checks[i].status === 'agrees' && !now.figureFailed })));
    } catch (e) {
      batch.forEach((c) => patch(c.id, { check: { status: 'unchecked' } }));
      throw e;
    }
  };

  const wantedExtras = (e: Extra) => (extras[e].on ? extras[e].count : 0);
  /** `asIs`: the parts already say which questions need a diagram or a table. */
  const generate = async (wanted: Part[], anyChapter: boolean, asIs = false) => {
    if (!exam || busy) return;
    const parts = asIs ? wanted : shareOut(wanted, wantedExtras('diagram'), wantedExtras('table')), open = parts.map((p) => p.count);
    setShort([]);
    anywhere.current = anyChapter;
    stop.current = false;
    const total = parts.reduce((n, p) => n + p.count, 0);
    const notes = new Map<string, string>();
    const written: string[] = [];
    const known = [...existing.map(rowText), ...candidates.map(candidateText)];
    let repeated = 0;
    let done = 0;
    let dropped = 0;
    try {
      for (const [at, part] of parts.entries()) {
        if (stop.current) break;
        const typed = otherChapters.split(/[,\n]/).map((c) => c.trim()).filter(Boolean);
        const chosen = anyChapter ? [] : [...chapters, ...typed];
        const pool = chosen.length ? chosen : chaptersFor(format?.id, part.subject);
        if (useWeb && !notes.has(part.subject)) {
          setProgress(`Looking online: recent ${part.subject} questions…`);
          try {
            notes.set(part.subject, (await askAi<{ notes: string }>('generate-questions', { action: 'research', format: format?.id, subject: part.subject, chapters: chosen }, () => stop.current)).notes);
          } catch (e) {
            notes.set(part.subject, '');
            toast.warning(`${e instanceof Error ? e.message : 'Web search failed'}. Continuing without it.`);
          }
        }
        const examples = sourceRows.filter((q) => (q.question_type || 'MCQ') === part.type && sameSection(q.section_name, part.subject));
        // Extra tries make up for questions that were incomplete or already there.
        let left = part.count;
        for (let tries = Math.ceil(part.count / BATCH) + 3; left > 0 && tries > 0 && !stop.current; tries--) {
          setProgress(`Writing ${part.subject}, ${TYPE_NAMES[part.type]}${part.extra ? ` with a ${part.extra}` : ''}: ${done} of ${total} ready`);
          const res = await askAi<{ model: string; questions: GeneratedQuestion[]; dropped: number }>('generate-questions', {
            action: 'write', format: format?.id, subject: part.subject, type: part.type, count: Math.min(BATCH, left),
            chapters: sample(pool, BATCH), difficulty, diagrams: part.extra === 'diagram' ? 'all' : 'none', extra: part.extra, instructions: instructions || undefined,
            examples: sample(examples, 3).map((q) => [q.question_text, q.option_a, q.option_b, q.option_c, q.option_d].filter(Boolean).join(' | ')),
            avoid: [...written.slice(-15), ...sample(existing.filter((q) => sameSection(q.section_name, part.subject)).map((q) => q.question_text as string), 20)].slice(0, 30),
            research: notes.get(part.subject) || undefined,
          }, () => stop.current);
          dropped += res.dropped;
          const batch: Candidate[] = [];
          for (const q of res.questions.slice(0, left)) {
            const c = toCandidate(q, { section: part.subject, marks: part.marks, writer: res.model });
            if ((part.extra === 'table' && !hasTable(c.questionText)) || (part.extra === 'diagram' && !c.figure && !c.figureFailed)) { dropped++; continue; }
            const text = candidateText(c);
            written.push(c.questionText); // a repeated one too, so the AI does not write it again
            if (repeatsOf([text], known)[0]) { repeated++; continue; }
            known.push(text);
            batch.push(c);
          }
          if (!batch.length) continue;
          setCandidates((list) => [...list, ...batch]);
          left -= batch.length;
          open[at] = left;
          done += batch.length;
          setProgress(`A second AI is solving them: ${done} of ${total} written`);
          await checkBatch(batch);
        }
      }
      const away = [dropped && `${dropped} incomplete`, repeated && `${repeated} repeated`].filter(Boolean).join(' and ');
      if (!stop.current) toast.success(`${done} of ${total} ready${away ? `. ${away} thrown away` : ''}. Read each one before saving.`);
    } catch (e) {
      toast.error(`${e instanceof Error ? e.message : 'Generation failed'}. ${done} question(s) are ready below.`);
    } finally {
      setProgress('');
      setShort(parts.map((p, i) => ({ ...p, count: open[i] })).filter((p) => p.count > 0));
    }
  };

  const copyFromSource = async () => {
    const source = exams.find((e) => e.id === sourceId);
    const rows = sourceRows.filter((q) => sameSection(q.section_name, subject)).slice(0, COPY_LIMIT);
    if (!source || !rows.length) return toast.error(`No ${subject} questions in that exam`);
    const { data: pictures, error } = await supabase.from('question_images').select('question_id, image_url, option_key').in('question_id', rows.map((q) => q.id));
    if (error) return toast.error(error.message);
    const picture = (id: string, key: string) => pictures?.find((p) => p.question_id === id && p.option_key === key)?.image_url ?? null;
    const twice = new Set(repeatGroups(rows.map(rowText)).flatMap((g) => g.others.filter((o) => o.kind === 'same').map((o) => o.at)));
    const have = repeatsOf(rows.map(rowText), [...existing.map(rowText), ...candidates.map(candidateText)]);
    const fresh = rows.filter((_, i) => have[i]?.kind !== 'same' && !twice.has(i));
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
    toast.success(`${fresh.length} question(s) listed below. Tick the ones to use.${rows.length > fresh.length ? ` ${rows.length - fresh.length} were already there.` : ''}`);
  };

  const recheck = async (c: Candidate) => {
    stop.current = false;
    try { await checkBatch([c]); } catch (e) { toast.error(e instanceof Error ? e.message : 'Check failed'); }
  };

  const redraw = async (c: Candidate, wish: string) => {
    stop.current = false;
    try {
      const next: Candidate = { ...c, ...(await drawAgain(c, wish, () => stop.current)), check: { status: 'unchecked' } };
      patch(c.id, next);
      await checkBatch([next]);
    } catch (e) { toast.error(e instanceof Error ? e.message : 'It could not be drawn'); }
  };

  const chosen = candidates.filter((c) => c.selected && !needsPicture(c));
  const noPicture = candidates.filter(needsPicture).length;
  const missed = (extra?: Extra) => short.reduce((n, p) => n + (p.extra === extra ? p.count : 0), 0);
  const missedText = ([['with a diagram', missed('diagram')], ['with a table', missed('table')], ['without either', missed()]] as [string, number][]).filter(([, n]) => n).map(([t, n]) => `${n} ${t}`).join(', ');
  const save = async () => {
    const bad = chosen.find((c) => !c.isValid);
    if (bad) return toast.error(`Fix this question first: ${bad.errors.join(', ')}`);
    setSaving(true);
    try {
      const ready: QuestionToSave[] = [];
      for (const c of chosen) ready.push(await readyToSave(c, (imageUrl) => patch(c.id, { imageUrl })));
      // Two copies can still come together here, for example when a question was edited.
      const texts = ready.map((q) => candidateText(q as Candidate));
      const again = repeatsOf(texts, existing.map(rowText)).findIndex((r) => r?.kind === 'same');
      const twice = repeatGroups(texts).flatMap((g) => g.others).find((o) => o.kind === 'same');
      if (twice) throw new Error(`This question is ticked twice: "${ready[twice.at].questionText.slice(0, 80)}". Untick one of them.`);
      if (again >= 0) throw new Error(`This question is already in the exam: "${ready[again].questionText.slice(0, 80)}". Untick it.`);
      if (newFormat) {
        if ((await examSessions(examId, 'id, registration_id')).length) throw new Error(`Students have already started this exam, so its pattern cannot change to ${format!.name}. Choose the exam's own pattern again.`);
        await setPattern(examId, format!);
        setExams((l) => l.map((e) => (e.id === examId ? { ...e, exam_format: format!.id } : e)));
        if (exam?.app_test_id) void tellAppExamChanged(examId);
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

  return (
    <AdminLayout title="Questions">
      <div className="space-y-6">
        <Card>
          <CardContent className="grid gap-4 pt-6 md:grid-cols-2">
            <div>
              <Label htmlFor="exam">Exam</Label>
              <Select value={examId} onValueChange={(v) => { setParams({ exam: v }); setCandidates([]); setFormatId(''); setShort([]); }} disabled={busy || saving}>
                <SelectTrigger id="exam" className="mt-1"><SelectValue placeholder="Choose the exam to fill" /></SelectTrigger>
                <SelectContent>{exams.map((e) => <SelectItem key={e.id} value={e.id}>{e.exam_name}</SelectItem>)}</SelectContent>
              </Select>
              {exam && (
                <p className="mt-2 text-sm text-muted-foreground">
                  {existing.length} question{existing.length === 1 ? '' : 's'} in this exam now.
                </p>
              )}
            </div>
            <div>
              <Label htmlFor="format">Exam format</Label>
              <Select value={format?.id ?? ''} onValueChange={setFormatId} disabled={!exam || busy || saving}>
                <SelectTrigger id="format" className="mt-1"><SelectValue placeholder="Choose JEE Main, JEE Advanced or EAPCET" /></SelectTrigger>
                <SelectContent>{EXAM_FORMATS.map((f) => <SelectItem key={f.id} value={f.id}>{f.name}</SelectItem>)}</SelectContent>
              </Select>
              {format && <p className="mt-2 text-sm text-muted-foreground">{newFormat && existing.length > 0 ? `When you save, the exam and its ${existing.length} questions get the marks of this format.` : `The real paper has ${formatQuestions(format)} questions in ${format.minutes} minutes.`}</p>}
            </div>
            <div className="md:col-span-2">
              <Label htmlFor="subject">Subject for your own choice below</Label>
              <Select value={subject} onValueChange={setSubject} disabled={!exam || busy}>
                <SelectTrigger id="subject" className="mt-1"><SelectValue /></SelectTrigger>
                <SelectContent>{subjects.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          </CardContent>
        </Card>

        {exam && (
          <Card>
            <CardHeader>
              <CardTitle>Diagrams and tables</CardTitle>
              <CardDescription>Turn one on and say how many of the new questions need it. The rest are written without.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              {([['diagram', 'Diagram questions', 'Drawn by the portal. For the ones it cannot draw you get a prompt for ChatGPT or Gemini.'], ['table', 'Table questions', 'With a table of data to read or calculate from.']] as [Extra, string, string][]).map(([key, title, help]) => (
                <div key={key} className={cn('rounded border p-4 transition-colors', extras[key].on && 'border-primary/50 bg-primary/5')}>
                  <div className="flex items-start justify-between gap-3">
                    <Label htmlFor={`${key}-on`} className="cursor-pointer leading-snug">{title}<span className="mt-1 block text-sm font-normal text-muted-foreground">{help}</span></Label>
                    <Switch id={`${key}-on`} checked={extras[key].on} disabled={busy} onCheckedChange={(on) => setExtras((e) => ({ ...e, [key]: { ...e[key], on } }))} />
                  </div>
                  {extras[key].on && (
                    <div className="mt-3 flex items-center gap-3">
                      <Label htmlFor={`${key}-count`}>How many</Label>
                      <Input id={`${key}-count`} type="number" inputMode="numeric" min={1} max={60} className="w-24" disabled={busy} value={extras[key].count || ''} onChange={(e) => setExtras((x) => ({ ...x, [key]: { ...x[key], count: Math.min(60, Math.max(0, parseInt(e.target.value) || 0)) } }))} />
                    </div>
                  )}
                </div>
              ))}
            </CardContent>
          </Card>
        )}

        {exam && !busy && short.length > 0 && (
          <div role="status" className="flex flex-wrap items-center gap-3 rounded border border-warning bg-warning/10 p-4 text-sm">
            <p className="min-w-0 flex-1 basis-60"><strong className="font-medium">{sum(short)} question{sum(short) === 1 ? ' was' : 's were'} not written:</strong> {missedText}.</p>
            <Button size="sm" disabled={saving} onClick={() => generate(short, anywhere.current, true)}><Sparkles className="mr-2 h-4 w-4" />Make the missing ones</Button>
            <Button size="sm" variant="ghost" onClick={() => setShort([])}>Leave them</Button>
          </div>
        )}

        {exam && format && pattern && (
          <Card key={`${examId}${format.id}`}>
            <CardHeader>
              <CardTitle>{missing.length ? `${sum(missing)} question${sum(missing) === 1 ? ' is' : 's are'} missing` : 'All sections are full'}</CardTitle>
              <CardDescription>What {format.name} needs, with the questions waiting for you on this page counted in.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <PatternRows format={format} rows={pattern.rows} busy={busy || saving} onWrite={(rows) => generate(partsOf(rows), true)} />
              {pattern.noSection > 0 && (
                <p className="rounded border border-warning bg-warning/10 p-3 text-sm">{pattern.noSection} question{pattern.noSection === 1 ? ' is' : 's are'} in none of these sections, so too many look missing. Go to the <Link className="font-medium underline underline-offset-4" to={`/admin/questions?exam=${examId}`}>Question bank</Link> and press Fill sections first.</p>
              )}
              {pattern.otherType > 0 && (
                <p className="text-sm text-muted-foreground">{pattern.otherType} question{pattern.otherType === 1 ? ' has' : 's have'} a type that {format.name} does not use, so {pattern.otherType === 1 ? 'it is' : 'they are'} not counted.</p>
              )}
              {missing.length > 0 && (
                <div className="flex flex-wrap items-center gap-3">
                  <Button disabled={busy || saving} onClick={() => generate(missing, true)}><Sparkles className="mr-2 h-4 w-4" />{sum(missing) === 1 ? 'Write the missing question' : `Write all ${sum(missing)} missing questions`}</Button>
                  {busy && <Button variant="destructive" onClick={() => { stop.current = true; setProgress('Stopping after this step'); }}><Square className="mr-2 h-4 w-4" />Stop</Button>}
                </div>
              )}
              <p className="text-sm text-muted-foreground">{busy ? <><Loader2 className="mr-2 inline h-4 w-4 animate-spin" />{progress}. Keep this page open.</> : missing.length > 0 ? 'Repeated questions are left out by themselves. The free AI writes a few each minute, so a full paper takes a while. Press Stop at any time: what is written stays below.' : ''}</p>
            </CardContent>
          </Card>
        )}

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
                  <div className="grid gap-4 sm:grid-cols-3">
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
                    {busy && <Button variant="destructive" onClick={() => { stop.current = true; setProgress('Stopping after this step…'); }}><Square className="mr-2 h-4 w-4" />Stop</Button>}
                  </div>
                  {wantedExtras('diagram') + wantedExtras('table') > 0 && (
                    <p className="text-sm">{mixText(count, wantedExtras('diagram'), wantedExtras('table'))}</p>
                  )}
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
              <span className="font-medium">{candidates.length} to review, {chosen.length} ticked{noPicture > 0 && <span className="block text-sm font-normal text-warning">{noPicture} need{noPicture === 1 ? 's' : ''} a picture from you</span>}</span>
              <Button variant="outline" size="sm" onClick={() => setCandidates((l) => l.map((c) => ({ ...c, selected: chosen.length === 0 && !needsPicture(c) })))}>{chosen.length ? 'Untick all' : 'Tick all'}</Button>
              <Button size="sm" className="ml-auto" disabled={!chosen.length || saving} onClick={save}>
                {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}Save {chosen.length} to the exam
              </Button>
            </div>
            {candidates.map((c) => (
              <CandidateCard key={c.id} question={c} busy={busy} onChange={(change) => patch(c.id, change)} onCheck={() => recheck(c)} onDraw={(wish) => redraw(c, wish)}
                onRemove={() => setCandidates((l) => l.filter((x) => x.id !== c.id))} />
            ))}
          </section>
        )}
      </div>
    </AdminLayout>
  );
}

/** "Of these 20: 5 with a diagram, 3 with a table, 12 without." */
function mixText(count: number, diagrams: number, tables: number): string {
  const d = Math.min(count, diagrams), t = Math.min(count - d, tables), rest = count - d - t;
  return `Of ${count === 1 ? 'this 1 question' : `these ${count}`}: ${[d && `${d} with a diagram`, t && `${t} with a table`, rest && `${rest} without`].filter(Boolean).join(', ')}.${diagrams + tables > count ? ' You asked for more diagrams and tables than questions.' : ''}`;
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
