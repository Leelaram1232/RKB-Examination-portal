import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { FileText, Loader2, Paperclip, Pencil, RotateCcw, Save, Send, Square, X } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { AdminLayout } from '@/components/admin/AdminLayout';
import { CandidateCard } from '@/components/admin/CandidateCard';
import { ChatText } from '@/components/admin/ChatText';
import { StoppedReading, UndoBar, type Undo } from '@/components/admin/StoppedReading';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useExamMarks } from '@/hooks/useExamMarks';
import { askAi, checkAnswers, CHECK_BATCH, dbType, newId, readyToSave, toCandidate, type Candidate } from '@/lib/aiQuestions';
import { extractQuestionsAccurate, pageList, type OcrQuestion } from '@/lib/pdfOcr';
import { questionProblems } from '@/lib/questionProblems';
import { saveQuestions, type QuestionToSave } from '@/lib/saveQuestions';
import { getFormat, type QuestionType } from '../../../supabase/functions/_shared/examFormats';
import type { ChatQuestion } from '../../../supabase/functions/_shared/chat';

interface Message { role: 'user' | 'assistant'; content: string }
interface Exam { id: string; exam_name: string; exam_format?: string | null }
interface Reply { reply: string; questions: ChatQuestion[]; left: number; model: string }

const ANY = 'any';
const KEEP = 60; // messages kept in the saved chat
const MAX_ROUNDS = 15;
const FILE_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
const IDEAS = [
  'What is still missing in this exam?',
  'Write 5 JEE Main questions on rotational motion',
  'Explain why the time period of a pendulum does not depend on mass',
];

const plural = (n: number) => `${n} question${n === 1 ? '' : 's'}`;
const sameSubject = (a: string, b: string) => a.trim().slice(0, 4).toLowerCase() === b.trim().slice(0, 4).toLowerCase();
const answerOf = (c: Candidate) => c.correctOption || c.correctAnswer || '';
// Newer than the generated types.
const history = () => supabase.from('ai_chat_history' as never) as unknown as ReturnType<typeof supabase.from>;

const PAGES = /\bpages?\s*(\d[\d\s,&-]*(?:(?:to|and)\s*\d[\d\s,&-]*)*)/i;
/** What the teacher wants besides reading the file: "pages 3 to 7, then write 5 similar" gives "then write 5 similar". */
function wishFor(text: string): string {
  const rest = text.replace(PAGES, ' ').trim();
  return /\p{L}/u.test(rest.replace(/\b(read|only|please|from|the|all|extract|get|questions?|this|file|pdf|photo|in|of)\b/gi, '')) ? rest : '';
}
/** "pages 3 to 7" or "page 2, 5" in the message that comes with a file. */
function pagesNamed(text: string): number[] | undefined {
  const m = text.match(PAGES);
  if (!m) return undefined;
  const out = m[1].split(/,|and|&/i).flatMap((p) => {
    const [a, b] = p.split(/-|to/i).map((x) => Number(x.trim()));
    return a ? Array.from({ length: Math.max(1, Math.min(200, (b || a) - a + 1)) }, (_, i) => a + i) : [];
  });
  return out.length ? [...new Set(out)] : undefined;
}

function problems(c: Candidate): Pick<Candidate, 'isValid' | 'errors'> {
  const errors = questionProblems({
    type: dbType(c) === 'NUMERICAL' ? 'FILL_BLANK' : dbType(c), text: c.questionText, options: [c.optionA, c.optionB, c.optionC, c.optionD], key: answerOf(c),
    pictures: [c.optionAImage && 'A', c.optionBImage && 'B', c.optionCImage && 'C', c.optionDImage && 'D'].filter(Boolean) as string[],
  });
  return { errors, isValid: !errors.length };
}

function fromFile(q: OcrQuestion, file: string, marks: number): Candidate {
  const c: Candidate = {
    id: newId(), questionNumber: q.question_number, questionText: q.question_text, sectionName: q.section_name || 'General',
    optionA: q.option_a ?? '', optionB: q.option_b ?? '', optionC: q.option_c ?? '', optionD: q.option_d ?? '',
    optionAImage: q.option_images?.A, optionBImage: q.option_images?.B, optionCImage: q.option_images?.C, optionDImage: q.option_images?.D,
    questionType: q.question_type === 'NUMERICAL' ? 'FILL_BLANK' : q.question_type, correctOption: q.correct_option ?? '', correctAnswer: q.correct_answer,
    marks, negativeMarks: 0, isValid: true, errors: [], hasLatex: true, imageUrl: q.image_url, solution: q.solution_text,
    figure: null, figureFailed: q.picture_failed, writer: '', selected: false, check: { status: 'unchecked' }, from: file,
  };
  const p = problems(c);
  return { ...c, ...p, selected: p.isValid && !c.figureFailed };
}

const draftKey = (exam: string) => `rkb-chat-questions:${exam}`;
function loadDraft(exam: string): Candidate[] {
  try {
    const list = JSON.parse(localStorage.getItem(draftKey(exam)) || '[]') as Candidate[];
    return list.map((c) => (c.check.status === 'checking' ? { ...c, check: { status: 'unchecked' } } : c));
  } catch { return []; }
}

export default function AIQuestionAssistant() {
  const [params, setParams] = useSearchParams();
  const examId = params.get('exam') || '';
  const examMarks = useExamMarks(examId);
  const [exams, setExams] = useState<Exam[]>([]);
  const [subject, setSubject] = useState(ANY);
  const [messages, setMessages] = useState<Message[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [input, setInput] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [status, setStatus] = useState('');
  const [problem, setProblem] = useState('');
  const [saving, setSaving] = useState(false);
  const [reading, setReading] = useState(false);
  const [halted, setHalted] = useState<{ made: Candidate[]; notRead: number[]; file: File; all: Message[] } | null>(null);
  const [undo, setUndo] = useState<Undo | null>(null);
  const [list, setListState] = useState<Candidate[]>(() => loadDraft(examId));
  const messagesNow = useRef(messages);
  messagesNow.current = messages;
  const listNow = useRef(list);
  const stop = useRef(new AbortController());
  const chatRow = useRef<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);

  const exam = exams.find((e) => e.id === examId);
  const format = getFormat(exam?.exam_format);
  const subjects = format ? format.subjects.map((s) => s.name) : ['Mathematics', 'Physics', 'Chemistry', 'Botany', 'Zoology'];
  const busy = !!status;
  const stopped = () => stop.current.signal.aborted;

  /** The questions stay on this computer until they are saved or removed. */
  const setList = useCallback((change: (l: Candidate[]) => Candidate[]) => {
    listNow.current = change(listNow.current);
    setListState(listNow.current);
    try {
      if (listNow.current.length) localStorage.setItem(draftKey(examId), JSON.stringify(listNow.current));
      else localStorage.removeItem(draftKey(examId));
    } catch { /* storage full: the list still works on this page */ }
  }, [examId]);
  const patch = (id: string, change: Partial<Candidate>) => setList((l) => l.map((c) => (c.id === id ? { ...c, ...change } : c)));

  /** Takes questions out of the list, with a way back to the same places. */
  const remove = (ids: string[], text: string) => {
    const gone = listNow.current.map((c, i) => [i, c] as const).filter(([, c]) => ids.includes(c.id));
    if (!gone.length) return setUndo(null);
    setList((l) => l.filter((c) => !ids.includes(c.id)));
    setUndo({ text, run: () => {
      setList((l) => { const next = [...l]; gone.forEach(([i, c]) => next.splice(i, 0, c)); return next; });
      setUndo(null);
    } });
  };
  /** Adds the questions of a file, with a way back. */
  const add = (made: Candidate[], file: string) => {
    if (!made.length) return;
    setList((l) => [...l, ...made]);
    setUndo({ text: `${plural(made.length)} added from ${file}.`, run: () => remove(made.map((c) => c.id), `Questions from ${file} removed.`) });
  };

  const chooseExam = (id: string) => {
    setUndo(null);
    // Questions made before an exam was chosen go along to it.
    const loose = examId ? [] : listNow.current;
    if (!examId) localStorage.removeItem(draftKey(''));
    const next = [...loadDraft(id), ...loose];
    if (next.length) localStorage.setItem(draftKey(id), JSON.stringify(next));
    listNow.current = next;
    setListState(next);
    setSubject(ANY);
    setParams({ exam: id });
  };

  useEffect(() => {
    supabase.from('exams').select('*').order('exam_date', { ascending: false })
      .then(({ data, error }) => { if (error) toast.error(error.message); setExams((data as unknown as Exam[]) || []); });
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (user) {
        const { data } = await history().select('*').eq('user_id', user.id).order('updated_at', { ascending: false }).limit(1).maybeSingle();
        const row = data as unknown as { id: string; messages: Message[] } | null;
        if (row) {
          chatRow.current = row.id;
          const old = (Array.isArray(row.messages) ? row.messages : []).filter((m) => m?.content && !/^Hello! I'm your Advanced Exam/.test(m.content));
          setMessages((now) => (now.length ? now : old.slice(-KEEP)));
        }
      }
      setLoaded(true);
    })();
    const leaving = stop;
    return () => leaving.current.abort();
  }, []);

  useEffect(() => { box.current?.scrollTo({ top: box.current.scrollHeight, behavior: 'smooth' }); }, [messages, status, problem]);

  const remember = async (all: Message[]) => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    const { data } = await history().upsert({
      ...(chatRow.current ? { id: chatRow.current } : {}), user_id: user.id, messages: all.slice(-KEEP), updated_at: new Date().toISOString(),
    } as never).select('id');
    chatRow.current = (data as unknown as { id: string }[] | null)?.[0]?.id ?? chatRow.current;
  };

  const newChat = async () => {
    setMessages([]);
    setProblem('');
    chatRow.current = null;
    const { data: { user } } = await supabase.auth.getUser();
    if (user) await history().delete().eq('user_id', user.id);
  };

  const marksFor = (section: string, type: QuestionType) =>
    format?.subjects.find((s) => sameSubject(s.name, section))?.parts.find((p) => p.type === type)?.marks ?? examMarks;

  const waiting = (seconds: number) => setStatus(`The free AI is busy. Trying again in ${seconds} s`);

  const check = async (ids: string[]) => {
    for (let i = 0; i < ids.length && !stopped(); i += CHECK_BATCH) {
      const batch = listNow.current.filter((c) => ids.slice(i, i + CHECK_BATCH).includes(c.id));
      if (!batch.length) continue;
      batch.forEach((c) => patch(c.id, { check: { status: 'checking' } }));
      setStatus(`A second AI is solving them: ${i} of ${ids.length} checked`);
      try {
        const checks = await checkAnswers(batch, stopped, waiting);
        batch.forEach((c, k) => {
          const now = listNow.current.find((x) => x.id === c.id);
          if (now?.check.status === 'checking') patch(c.id, { check: checks[k], selected: checks[k].status === 'agrees' && !now.figureFailed && now.isValid });
        });
      } catch (e) {
        setList((l) => l.map((c) => (c.check.status === 'checking' ? { ...c, check: { status: 'unchecked' } } : c)));
        throw new Error(`The answers could not be checked: ${(e as Error).message}`);
      }
    }
  };

  /** Puts new questions in the list and changed ones in their place. `numbered` is the list the AI was shown. Returns their ids. */
  const place = (res: Reply, numbered: Candidate[]): string[] => {
    const ids: string[] = [];
    for (const q of res.questions) {
      const made = toCandidate(q, { section: q.section, marks: marksFor(q.section, q.question_type), writer: res.model });
      const old = q.replaces ? numbered[q.replaces - 1] : undefined;
      if (old && !listNow.current.some((c) => c.id === old.id)) continue; // removed meanwhile
      ids.push(made.id);
      // The picture of a question read from a file stays with it.
      if (old) setList((l) => l.map((c) => (c.id === old.id ? { ...made, imageUrl: old.imageUrl, figureFailed: made.figureFailed && !old.imageUrl } : c)));
      else setList((l) => [...l, made]);
    }
    return ids;
  };

  const readFile = async (f: File, text: string, all: Message[]) => {
    setReading(true);
    const { questions, failedPages, failedReason, stopped: early, notRead } = await extractQuestionsAccurate(f, {
      examId, signal: stop.current.signal, pages: pagesNamed(text),
      onProgress: (p) => setStatus(p.done < p.total ? `Reading ${f.name}: page ${p.done + 1} of ${p.total}` : p.message),
    }).finally(() => setReading(false));
    const made = questions.map((q) => fromFile(q, f.name, marksFor(q.section_name || '', q.question_type)));
    if (early) {
      if (made.length) setHalted({ made, notRead, file: f, all });
      else setProblem('Reading stopped. No question had been read yet.');
      return all;
    }
    add(made, f.name);
    const open = made.filter((c) => !c.isValid).length;
    const lost = made.filter((c) => c.figureFailed).length;
    const reply = [
      made.length ? `I read ${plural(made.length)} from the file. They are in the list.` : `I found no questions in the file.`,
      open ? `${plural(open)} ${open === 1 ? 'is' : 'are'} not complete, mostly without an answer. Edit them, or write for example "solve question ${listNow.current.findIndex((c) => !c.isValid) + 1}".` : '',
      lost ? `The picture of ${plural(lost)} could not be stored. Look for "Needs a picture".` : '',
      failedPages.length ? `Page ${failedPages.join(', ')} could not be read${failedReason ? ` (${failedReason})` : ''}. Attach the same file again and only those pages are read.` : '',
    ].filter(Boolean).join('\n');
    const next: Message[] = [...all, { role: 'assistant', content: reply }];
    setMessages(next);
    await remember(next);
    return next;
  };

  /** The answer to "save the questions already read?" */
  const settle = (keep: boolean) => {
    if (!halted) return;
    const { made, notRead, file: f } = halted;
    const left = `Page ${pageList(notRead)} ${notRead.length === 1 ? 'was' : 'were'} not read.`;
    const say = (content: string) => { const next: Message[] = [...messagesNow.current, { role: 'assistant', content }]; setMessages(next); remember(next); };
    const keepThem = () => {
      add(made, f.name);
      say(`Reading stopped. ${plural(made.length)} already read ${made.length === 1 ? 'is' : 'are'} in the list. ${left} To read the rest, attach the file again and write "pages ${pageList(notRead)}".`);
    };
    setHalted(null);
    if (keep) return keepThem();
    say(`Reading stopped. The ${plural(made.length)} already read ${made.length === 1 ? 'was' : 'were'} not saved.`);
    setUndo({ text: `${plural(made.length)} from ${f.name} not saved.`, run: keepThem });
  };

  /** `shown` is the chat on the page; `all` is what the AI gets, when that is different. */
  const talk = async (before: Message[], all = before) => {
    const written: string[] = [];
    let left = 0;
    let empty = 0;
    try {
      for (let round = 0; round < MAX_ROUNDS && !stopped(); round++) {
        const numbered = listNow.current;
        setStatus(written.length ? `Writing: ${written.length} of ${written.length + left} ready` : 'Thinking');
        const res = await askAi<Reply>('ai-question-assistant', {
          messages: all.slice(-8), exam_id: examId || undefined, subject: subject === ANY ? undefined : subject, left: left || undefined,
          draft: numbered.map((c, i) => ({ n: i + 1, type: dbType(c), text: c.questionText, options: c.questionType === 'FILL_BLANK' ? null : [c.optionA, c.optionB, c.optionC, c.optionD], answer: answerOf(c) })),
        }, stopped, waiting);
        if (stopped()) break;
        if (round === 0) {
          const shown: Message[] = [...before, { role: 'assistant', content: res.reply }];
          setMessages(shown);
          remember(shown);
        }
        written.push(...place(res, numbered));
        empty = res.questions.length ? 0 : empty + 1;
        left = res.left;
        if (!left || empty > 1) break;
      }
      if (left && !stopped()) toast.warning(`${plural(written.length)} written, ${left} could not be. Ask for the rest.`);
    } catch (e) {
      // Keep and check what is already there.
      if (!written.length) throw e;
      setProblem(`${plural(written.length)} written, then it stopped: ${(e as Error).message}`);
    }
    if (written.length) {
      await check(written);
      const doubtful = listNow.current.filter((c) => written.includes(c.id) && (c.check.status === 'differs' || c.check.status === 'unsure')).length;
      if (!stopped()) toast[doubtful ? 'warning' : 'success'](`${plural(written.length)} ready.${doubtful ? ` ${doubtful} to look at: the two AIs do not agree.` : ''} Read each one before saving.`);
    }
  };

  const run = async (all: Message[], f: File | null) => {
    stop.current = new AbortController();
    setProblem('');
    setUndo(null);
    setStatus('Thinking');
    try {
      if (f) {
        const words = all[all.length - 1].content.split('\n').slice(1).join('\n');
        const read = await readFile(f, words, all);
        const wish = wishFor(words);
        if (wish && !stopped()) await talk(read, [...read, { role: 'user', content: wish }]);
      }
      else await talk(all);
    } catch (e) {
      if (!stopped()) setProblem((e as Error).message || 'Something went wrong');
    } finally {
      setStatus('');
      setList((l) => l.map((c) => (c.check.status === 'checking' ? { ...c, check: { status: 'unchecked' } } : c)));
    }
  };

  const send = (text = input) => {
    const words = text.trim();
    if (busy || !loaded || (!words && !file)) return;
    if (file && !examId) return toast.error('Choose the exam first, so the pictures in the file can be stored');
    const all: Message[] = [...messages, { role: 'user', content: file ? `File: ${file.name}${words ? `\n${words}` : ''}` : words }];
    setMessages(all);
    setInput('');
    setFile(null);
    lastFile.current = file;
    run(all, file);
  };
  const lastFile = useRef<File | null>(null);

  const attach = (f: File | undefined) => {
    if (!f) return;
    if (!FILE_TYPES.includes(f.type)) return toast.error('Attach a PDF or a photo (JPG, PNG, WebP)');
    setFile(f);
  };

  const chosen = list.filter((c) => c.selected);
  const save = async () => {
    const bad = chosen.find((c) => !c.isValid);
    if (bad) return toast.error(`Question ${list.indexOf(bad) + 1} is not complete: ${bad.errors.join(', ')}`);
    setSaving(true);
    try {
      const ready: QuestionToSave[] = [];
      for (const c of chosen) ready.push(await readyToSave(c, (imageUrl) => patch(c.id, { imageUrl })));
      const n = await saveQuestions(examId, null, ready);
      const ids = new Set(chosen.map((c) => c.id));
      setList((l) => l.filter((c) => !ids.has(c.id)));
      setUndo(null);
      toast.success(`${plural(n)} added to ${exam?.exam_name ?? 'the exam'}`);
    } catch (e) {
      toast.error((e as { message?: string })?.message || 'Could not save');
    } finally {
      setSaving(false);
    }
  };

  return (
    <AdminLayout title="Questions">
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2 lg:max-w-3xl">
          <div>
            <Label htmlFor="exam">Exam</Label>
            <Select value={examId} onValueChange={chooseExam} disabled={busy || saving}>
              <SelectTrigger id="exam" className="mt-1"><SelectValue placeholder="Choose an exam" /></SelectTrigger>
              <SelectContent>{exams.map((e) => <SelectItem key={e.id} value={e.id}>{e.exam_name}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div>
            <Label htmlFor="subject">Subject</Label>
            <Select value={subject} onValueChange={setSubject} disabled={busy}>
              <SelectTrigger id="subject" className="mt-1"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ANY}>As I write it</SelectItem>
                {subjects.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
          <section aria-label="Chat" className="flex h-[70dvh] min-h-[26rem] flex-col rounded border bg-card lg:sticky lg:top-4 lg:h-[calc(100dvh-15rem)]">
            <div className="flex items-center justify-between border-b px-4 py-2">
              <h2 className="font-semibold">Chat</h2>
              <Button variant="ghost" size="sm" onClick={newChat} disabled={busy || !messages.length}>New chat</Button>
            </div>

            <div ref={box} className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 text-sm" aria-live="polite">
              {!messages.length && loaded && (
                <div className="space-y-3">
                  <p className="text-muted-foreground">Ask a doubt, ask for questions, or attach a question paper. New questions come in the list, and nothing is saved until you press Save.</p>
                  {IDEAS.map((t) => (
                    <button key={t} type="button" className="block w-full rounded border px-3 py-2 text-left hover:bg-muted" onClick={() => send(t)}>{t}</button>
                  ))}
                </div>
              )}
              {messages.map((m, i) => (
                <div key={i} className={`group flex items-start gap-1 ${m.role === 'user' ? 'justify-end' : ''}`}>
                  {m.role === 'user' && !busy && (
                    <Button variant="ghost" size="icon" className="h-7 w-7 opacity-0 focus:opacity-100 group-hover:opacity-100" aria-label="Edit and send again"
                      onClick={() => { setInput(m.content.replace(/^File: .*\n?/, '')); setMessages(messages.slice(0, i)); setProblem(''); }}><Pencil className="h-3.5 w-3.5" /></Button>
                  )}
                  <div className={`max-w-[88%] rounded px-3 py-2 ${m.role === 'user' ? 'bg-primary text-primary-foreground' : 'bg-muted'}`}><ChatText text={m.content} /></div>
                </div>
              ))}
              {busy && <p className="flex items-center gap-2 text-muted-foreground"><Loader2 className="h-4 w-4 shrink-0 animate-spin" /><span className="min-w-0 break-words">{status}</span>
                {reading && <Button variant="outline" size="sm" className="ml-auto shrink-0" onClick={() => stop.current.abort()}>Cancel reading</Button>}</p>}
              {problem && (
                <div role="alert" className="rounded border border-destructive/40 bg-destructive/10 px-3 py-2">
                  <p>{problem}</p>
                  {messages[messages.length - 1]?.role === 'user' && (
                    <Button variant="outline" size="sm" className="mt-2" onClick={() => run(messages, lastFile.current)}><RotateCcw className="mr-1 h-4 w-4" />Try again</Button>
                  )}
                </div>
              )}
            </div>

            <div className="space-y-2 border-t p-3">
              {file && (
                <div className="flex items-center gap-2 rounded bg-muted px-2 py-1 text-sm">
                  <FileText className="h-4 w-4 shrink-0" />
                  <span className="min-w-0 flex-1 truncate">{file.name}</span>
                  <Button variant="ghost" size="icon" className="h-6 w-6" aria-label="Remove the file" onClick={() => setFile(null)}><X className="h-4 w-4" /></Button>
                </div>
              )}
              <div className="flex items-end gap-2">
                <input ref={picker} type="file" className="hidden" accept={FILE_TYPES.join(',')} onChange={(e) => { attach(e.target.files?.[0]); e.target.value = ''; }} />
                <Button variant="outline" size="icon" aria-label="Attach a PDF or photo" title="Attach a PDF or photo" disabled={busy} onClick={() => picker.current?.click()}><Paperclip className="h-4 w-4" /></Button>
                <Textarea aria-label="Your message" rows={2} className="max-h-40 min-h-[2.5rem] resize-none" value={input}
                  placeholder={file ? 'Optional: pages 3 to 7, or what to do with it' : 'Write your message'}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }} />
                {busy
                  ? <Button variant="outline" size="icon" aria-label="Stop" title="Stop" onClick={() => stop.current.abort()}><Square className="h-4 w-4" /></Button>
                  : <Button size="icon" aria-label="Send" disabled={!loaded || (!input.trim() && !file)} onClick={() => send()}><Send className="h-4 w-4" /></Button>}
              </div>
            </div>
          </section>

          <section aria-label="Questions to review" className="min-w-0 space-y-4">
            {undo && <UndoBar undo={undo} disabled={busy || saving} onClose={() => setUndo(null)} />}
            {list.length === 0 ? (
              <div className="rounded border border-dashed p-8 text-center text-sm text-muted-foreground">Questions you ask for appear here, numbered. You can then write "make question 2 harder".</div>
            ) : (
              <>
                <div className="sticky top-0 z-10 flex flex-wrap items-center gap-3 rounded border bg-background p-3">
                  <span className="font-medium">{list.length} to review, {chosen.length} ticked</span>
                  <Button variant="outline" size="sm" onClick={() => setList((l) => l.map((c) => ({ ...c, selected: chosen.length === 0 })))}>{chosen.length ? 'Untick all' : 'Tick all'}</Button>
                  <Button size="sm" className="ml-auto" disabled={!chosen.length || saving || busy || !examId} onClick={save}>
                    {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}{examId ? `Save ${chosen.length} to the exam` : 'Choose an exam to save'}
                  </Button>
                </div>
                {list.map((c, i) => (
                  <CandidateCard key={c.id} number={i + 1} question={c} busy={busy} onChange={(change) => patch(c.id, change)} onRemove={() => remove([c.id], `Question ${i + 1} removed.`)}
                    onCheck={async () => {
                      stop.current = new AbortController();
                      try { await check([c.id]); } catch (e) { toast.error((e as Error).message); } finally { setStatus(''); }
                    }} />
                ))}
              </>
            )}
          </section>
        </div>
      </div>
      {halted && (
        <StoppedReading count={halted.made.length} notRead={halted.notRead} onKeep={() => settle(true)} onDiscard={() => settle(false)}
          onContinue={() => { setHalted(null); run(halted.all, halted.file); }} />
      )}
    </AdminLayout>
  );
}
