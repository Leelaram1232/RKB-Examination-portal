import { takeSharedFile } from '@/lib/androidApp';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CheckCircle2, FileText, Loader2, Paperclip, Pencil, RotateCcw, Save, Send, Sparkles, Square, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { AdminLayout } from '@/components/admin/AdminLayout';
import { CandidateCard } from '@/components/admin/CandidateCard';
import { ChatText } from '@/components/admin/ChatText';
import { SharedFile } from '@/components/admin/SharedFile';
import { StoppedReading, UndoBar, type Undo } from '@/components/admin/StoppedReading';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useExamMarks } from '@/hooks/useExamMarks';
import { askAi, checkAnswers, CHECK_BATCH, drawAgain, findAnswers, dbType, needsPicture, newId, readyToSave, toCandidate, type Candidate } from '@/lib/aiQuestions';
import { pagesNamed, wantsAnswers, wishFor } from '@/lib/chatWishes';
import { changed, copies, isEdit, placesFor } from '@/lib/editedQuestions';
import { extractQuestionsAccurate, pageList, type OcrQuestion } from '@/lib/pdfOcr';
import { questionProblems } from '@/lib/questionProblems';
import { saveQuestions, type QuestionToSave } from '@/lib/saveQuestions';
import { getFormat, type QuestionType } from '../../../supabase/functions/_shared/examFormats';
import { shownWhole, type ChatQuestion } from '../../../supabase/functions/_shared/chat';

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
    unclear: q.read_confidence < 0.7 || [q.question_text, q.option_a, q.option_b, q.option_c, q.option_d].some((t) => t?.includes('[?]')),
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
    // Questions from the same AI go together, so the other one checks them.
    const writer = (id: string) => listNow.current.find((c) => c.id === id)?.writer ?? '';
    ids = [...ids].sort((a, b) => writer(a).localeCompare(writer(b)));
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

  /** An AI fills in the answers of the questions that have none. Gives the sentence for the chat. */
  const solveOpen = async (ids: string[]): Promise<string> => {
    const open = listNow.current.filter((c) => ids.includes(c.id) && !answerOf(c));
    if (!open.length) return 'Every one of these questions already has an answer. Tick them and press "Check answers" to have them checked.';
    const before = new Map(open.map((c) => [c.id, c]));
    const filled = new Set<string>();
    let error = '';
    let failed = 0;
    for (let i = 0; i < open.length && !stopped() && failed < 2; i += CHECK_BATCH) {
      const batch = open.slice(i, i + CHECK_BATCH);
      setStatus(`Finding answers: ${i} of ${open.length} done`);
      try {
        const found = await findAnswers(batch, stopped, waiting);
        batch.forEach((c, k) => {
          const now = listNow.current.find((x) => x.id === c.id);
          if (!now || answerOf(now)) return; // removed or answered meanwhile
          const next = { ...now, ...found[k] };
          const p = problems(next);
          patch(c.id, { ...found[k], ...p, selected: p.isValid && !now.figureFailed });
          if (answerOf(next)) filled.add(c.id);
        });
        failed = 0;
      } catch (e) {
        error = (e as Error).message;
        failed++;
      }
    }
    if (filled.size) {
      setUndo({ text: `Answers filled in for ${plural(filled.size)}.`, run: () => {
        setList((l) => l.map((c) => (filled.has(c.id) ? before.get(c.id)! : c)));
        setUndo(null);
      } });
    }
    const left = open.length - filled.size;
    return [
      `I filled in the answer of ${plural(filled.size)}.`,
      left ? `${plural(left)} still ${left === 1 ? 'has' : 'have'} none${stopped() ? ', because you stopped it' : error ? ` (${error})` : '. I was not sure about them, for example because of a picture I cannot see'}.` : '',
      filled.size ? 'These answers come from one AI only. Press "Check answers" so a second AI solves them too, and read the ones that differ.' : '',
    ].filter(Boolean).join('\n');
  };

  /** Puts new questions in the list and changed ones in their place. `numbered` is the list the AI was shown. Returns their ids. */
  const place = (res: Reply, numbered: Candidate[], message: string): string[] => {
    const ids: string[] = [];
    const all = res.questions.map((q) => toCandidate(q, { section: q.section, marks: marksFor(q.section, q.question_type), writer: res.model }));
    const places = placesFor(all.map((c, i) => ({ ...c, said: res.questions[i].replaces })), numbered, message);
    const whole = shownWhole(numbered.map((c, i) => ({ n: i + 1, type: dbType(c), text: c.questionText, answer: answerOf(c) })), message);
    let lost = 0;
    for (const [i, made] of all.entries()) {
      const at = places[i];
      // Not clear which one, or the AI saw only the beginning of it: adding a copy would only make the list longer.
      if (at === 'unclear' || (at !== 'new' && !whole.includes(at + 1))) { lost++; continue; }
      const old = at === 'new' ? undefined : numbered[at];
      if (old && !listNow.current.some((c) => c.id === old.id)) continue; // removed meanwhile
      ids.push(made.id);
      // The picture of a question read from a file stays with it.
      if (old) setList((l) => l.map((c) => (c.id === old.id ? changed(old, made) : c)));
      else setList((l) => [...l, made]);
    }
    if (lost) toast.warning(`${plural(lost)} not changed: it was not clear which one you mean. Name its number in the list, for example "change question 5".`);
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
      open ? `${plural(open)} ${open === 1 ? 'is' : 'are'} not complete, mostly without an answer. Press "Find missing answers" above the list, or write "answer all questions".` : '',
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
    const message = all[all.length - 1].content;
    try {
      for (let round = 0; round < MAX_ROUNDS && !stopped(); round++) {
        const numbered = listNow.current;
        setStatus(written.length ? `Writing: ${written.length} of ${written.length + left} ready` : 'Thinking');
        const res = await askAi<Reply>('ai-question-assistant', {
          messages: all.slice(-8), exam_id: examId || undefined, subject: subject === ANY ? undefined : subject, left: left || undefined,
          draft: numbered.map((c, i) => ({ n: i + 1, type: dbType(c), text: c.questionText, options: c.questionType === 'FILL_BLANK' ? null : [c.optionA, c.optionB, c.optionC, c.optionD], answer: answerOf(c), picture: !!(c.figure || c.imageUrl || c.figureFailed) })),
        }, stopped, waiting);
        if (stopped()) break;
        if (round === 0) {
          const shown: Message[] = [...before, { role: 'assistant', content: res.reply }];
          setMessages(shown);
          remember(shown);
        }
        written.push(...place(res, numbered, message));
        empty = res.questions.length ? 0 : empty + 1;
        left = isEdit(message) && numbered.length ? 0 : res.left; // a change is one step, it never writes more questions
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

  /** One piece of work at a time: it can be stopped, and says what went wrong. */
  const work = async (job: () => Promise<void>) => {
    stop.current = new AbortController();
    setProblem('');
    setUndo(null);
    setStatus('Thinking');
    try { await job(); } catch (e) {
      if (!stopped()) setProblem((e as Error).message || 'Something went wrong');
    } finally {
      setStatus('');
      setList((l) => l.map((c) => (c.check.status === 'checking' ? { ...c, check: { status: 'unchecked' } } : c)));
    }
  };

  const say = (before: Message[], content: string) => {
    const next: Message[] = [...before, { role: 'assistant', content }];
    setMessages(next);
    remember(next);
  };

  /** Asked for in the chat: "answer all questions", "solve 5 to 20". False when it is something for the chat AI. */
  const answerInChat = async (text: string, before: Message[], among?: string[]) => {
    const asked = wantsAnswers(text);
    const list = listNow.current;
    if (!asked || !list.length) return false;
    const ids = asked === 'all' ? among ?? list.map((c) => c.id) : asked.map((n) => list[n - 1]?.id).filter(Boolean);
    // One question that has an answer: the chat explains it.
    if (!ids.length || (asked !== 'all' && !list.some((c) => ids.includes(c.id) && !answerOf(c)))) return false;
    say(before, await solveOpen(ids));
    return true;
  };

  const run = (all: Message[], f: File | null) => work(async () => {
    const text = all[all.length - 1].content;
    if (f) {
      const words = text.split('\n').slice(1).join('\n');
      const old = new Set(listNow.current.map((c) => c.id));
      const read = await readFile(f, words, all);
      const wish = wishFor(words);
      if (!wish || stopped()) return;
      const made = listNow.current.filter((c) => !old.has(c.id)).map((c) => c.id);
      if (!(await answerInChat(wish, read, made))) await talk(read, [...read, { role: 'user', content: wish }]);
    } else if (!(await answerInChat(text, all))) await talk(all);
  });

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
  // A paper shared from WhatsApp, Drive or Files to the Android app.
  const shared = params.has('shared');
  const [arrived, setArrived] = useState<File | null>(null);
  useEffect(() => {
    if (!shared) return;
    setParams((p) => { p.delete('shared'); return p; }, { replace: true });
    takeSharedFile().then(setArrived).catch((e) => toast.error(e.message));
  // eslint-disable-next-line react-hooks/exhaustive-deps -- once for each shared file
  }, [shared]);

  const chosen = list.filter((c) => c.selected && !needsPicture(c));
  const ready = chosen.filter((c) => c.isValid);
  // The buttons work on the ticked questions, or on the whole list when none is ticked.
  const scope = chosen.length ? chosen : list;
  const noAnswer = scope.filter((c) => !answerOf(c));
  const toCheck = scope.filter((c) => c.isValid && c.check.status !== 'agrees');
  const twice = copies(list);
  const merge = () => {
    const before = listNow.current;
    const gone = new Set(twice.flatMap((t) => t.all));
    const best = new Map(twice.map((t) => [t.keep, t.copy]));
    setList(() => before.flatMap((c, i) => {
      if (gone.has(i)) return [];
      const from = best.get(i);
      if (from === undefined || from === i) return [c];
      const next = { ...changed(c, before[from]), id: c.id };
      return [{ ...next, ...problems(next) }];
    }));
    setUndo({ text: `${gone.size} ${gone.size === 1 ? 'copy' : 'copies'} merged.`, run: () => { setList(() => before); setUndo(null); } });
  };
  const setSubjectOf = (name: string) => {
    const old = new Map(scope.map((c) => [c.id, c]));
    setList((l) => l.map((c) => (old.has(c.id) ? { ...c, sectionName: name, marks: marksFor(name, dbType(c)) } : c)));
    setUndo({ text: `${plural(old.size)} moved to ${name}.`, run: () => {
      setList((l) => l.map((c) => { const o = old.get(c.id); return o ? { ...c, sectionName: o.sectionName, marks: o.marks } : c; }));
      setUndo(null);
    } });
  };
  const save = async () => {
    const left = chosen.length - ready.length;
    setSaving(true);
    try {
      const rows: QuestionToSave[] = [];
      for (const c of ready) rows.push(await readyToSave(c, (imageUrl) => patch(c.id, { imageUrl })));
      const n = await saveQuestions(examId, null, rows);
      const ids = new Set(ready.map((c) => c.id));
      setList((l) => l.filter((c) => !ids.has(c.id)));
      setUndo(null);
      toast.success(`${plural(n)} added to ${exam?.exam_name ?? 'the exam'}.${left ? ` ${left} not complete, still in the list.` : ''}`);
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
                <div className="sticky top-0 z-10 space-y-3 rounded border bg-background p-3" role="toolbar" aria-label="Actions for the questions">
                 <div className="flex flex-wrap items-center gap-3">
                  <span className="font-medium">{list.length} to review, {chosen.length} ticked</span>
                  <Button variant="outline" size="sm" onClick={() => setList((l) => l.map((c) => ({ ...c, selected: chosen.length === 0 && !needsPicture(c) })))}>{chosen.length ? 'Untick all' : 'Tick all'}</Button>
                  <Button size="sm" className="ml-auto" disabled={!ready.length || saving || busy || !examId} onClick={save}>
                    {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}{examId ? `Save ${ready.length} to the exam` : 'Choose an exam to save'}
                  </Button>
                 </div>
                 <div className="flex flex-wrap items-center gap-2 border-t pt-3">
                  <span className="text-sm text-muted-foreground">{chosen.length ? `${chosen.length} ticked:` : 'All:'}</span>
                  <Button variant="outline" size="sm" disabled={busy || saving || !noAnswer.length} onClick={() => work(async () => say(messages, await solveOpen(noAnswer.map((c) => c.id))))}>
                    <Sparkles className="mr-1.5 h-4 w-4" />Find missing answers ({noAnswer.length})
                  </Button>
                  <Button variant="outline" size="sm" disabled={busy || saving || !toCheck.length} onClick={() => work(() => check(toCheck.map((c) => c.id)))}>
                    <CheckCircle2 className="mr-1.5 h-4 w-4" />Check answers ({toCheck.length})
                  </Button>
                  <Select value="" onValueChange={setSubjectOf} disabled={busy || saving}>
                    <SelectTrigger className="h-9 w-36" aria-label="Set the subject"><SelectValue placeholder="Set subject" /></SelectTrigger>
                    <SelectContent>{subjects.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
                  </Select>
                  <Button variant="outline" size="sm" className="text-destructive" disabled={busy || saving || !chosen.length} onClick={() => remove(chosen.map((c) => c.id), `${plural(chosen.length)} deleted.`)}>
                    <Trash2 className="mr-1.5 h-4 w-4" />Delete ({chosen.length})
                  </Button>
                  {busy && !reading && <Button variant="ghost" size="sm" onClick={() => stop.current.abort()}><Square className="mr-1.5 h-4 w-4" />Stop</Button>}
                 </div>
                 {twice.length > 0 && (
                   <p className="flex flex-wrap items-center gap-2 text-sm text-warning">
                     {plural(twice.length)} {twice.length === 1 ? 'is' : 'are'} in the list more than once.
                     <Button variant="outline" size="sm" disabled={busy || saving} onClick={merge}>Merge the copies</Button>
                   </p>
                 )}
                 {chosen.length > ready.length && <p className="text-sm text-warning">{plural(chosen.length - ready.length)} ticked {chosen.length - ready.length === 1 ? 'is' : 'are'} not complete and will stay in the list.</p>}
                </div>
                {list.map((c, i) => (
                  <CandidateCard key={c.id} number={i + 1} question={c} busy={busy} onChange={(change) => patch(c.id, change)} onRemove={() => remove([c.id], `Question ${i + 1} removed.`)}
                    onDraw={async (wish) => {
                      stop.current = new AbortController();
                      try {
                        patch(c.id, { ...(await drawAgain(c, wish, stopped)), check: { status: 'unchecked' } });
                        await check([c.id]);
                      } catch (e) { toast.error((e as Error).message); } finally { setStatus(''); }
                    }}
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
      {arrived && <SharedFile file={arrived} onClose={() => setArrived(null)} onQuestions={() => { attach(arrived); setArrived(null); }} />}
      {halted && (
        <StoppedReading count={halted.made.length} notRead={halted.notRead} onKeep={() => settle(true)} onDiscard={() => settle(false)}
          onContinue={() => { setHalted(null); run(halted.all, halted.file); }} />
      )}
    </AdminLayout>
  );
}
