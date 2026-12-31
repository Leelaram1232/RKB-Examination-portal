// deno-lint-ignore-file no-explicit-any
/* eslint-disable @typescript-eslint/no-explicit-any -- untyped JSON from AI providers */
/** Prompt and checks for the question chat (ai-question-assistant). No network here, so it can be tested. */
import { cleanGenerated, FIGURES, level, TABLES, TYPE_RULES, type GeneratedQuestion } from './questionGen.ts';
import { hasTable, withoutTables } from './tables.ts';
import { TYPE_NAMES, type QuestionType } from './examFormats.ts';

export const MAX_PER_REPLY = 4; // more would not fit in the free per-minute limit
export const MAX_PER_REQUEST = 40;
export const MAX_MESSAGE = 8000;

export interface ChatMessage { role: 'user' | 'assistant'; content: string }
export interface ListedQuestion { n: number; type: string; text: string; options?: (string | null)[] | null; answer?: string | null; /** It has a diagram. */ picture?: boolean }
export interface ChatRequest {
  messages: ChatMessage[];
  subject?: string;
  exam?: { name: string; format?: string | null; summary: string } | null;
  /** Questions waiting on the page, not saved yet. */
  draft?: ListedQuestion[];
  /** Questions already in the exam. */
  saved?: ListedQuestion[];
  /** Set while a long request is written in parts. */
  left?: number;
}
export interface ChatQuestion extends GeneratedQuestion { replaces: number | null; section: string }

const clip = (s: unknown, n: number) => {
  const t = String(s ?? '').trim();
  return t.length > n ? `${t.slice(0, n)}...` : t;
};
const oneLine = (s: unknown, n: number) => clip(String(s ?? '').replace(/\s+/g, ' '), n);

/** "question 5", "Q12", "questions 3, 4 and 6", "Q 2-4" */
export function numbersNamed(text: string): number[] {
  const out = new Set<number>();
  for (const m of text.matchAll(/\b(?:q|ques|questions?)\s*(?:no|number)?s?\s*\.?\s*(\d{1,3}(?:\s*(?:,|and|&|-|to)\s*\d{1,3})*)/gi)) {
    for (const p of m[1].split(/,|and|&/i)) {
      const [a, b] = p.split(/-|to/i).map((x) => Number(x.trim()));
      for (let i = a; i <= Math.min(b || a, a + 10); i++) if (i > 0) out.add(i);
    }
  }
  return [...out];
}

const full = (q: ListedQuestion) => [
  `${q.n}. [${q.type}]${q.picture ? ' [diagram]' : ''} ${clip(q.text, 900)}`,
  q.options?.some(Boolean) ? q.options.slice(0, 4).map((o, i) => `${'ABCD'[i]}) ${clip(o, 200)}`).join('  ') : '',
  `Answer: ${q.answer || 'none'}`,
].filter(Boolean).join('\n');

const MAX_FULL = 6;
/** Numbers of the waiting questions the AI sees whole. Only these may be changed: the others are shortened. */
export function shownWhole(draft: ListedQuestion[], message: string): number[] {
  if (draft.length <= MAX_FULL) return draft.map((q) => q.n);
  const named = numbersNamed(message);
  const pick = draft.filter((q) => named.includes(q.n));
  if (pick.length) return pick.slice(0, MAX_FULL).map((q) => q.n);
  const open = /answer|solve|key|missing/i.test(message) ? draft.filter((q) => !q.answer) : [];
  return (open.length ? open.slice(0, MAX_FULL) : draft.slice(-MAX_FULL)).map((q) => q.n);
}

function listed(all: ListedQuestion[], whole: number[], max: number): string {
  const wanted = all.filter((q) => whole.includes(q.n));
  const rest = all.filter((q) => !wanted.includes(q)).slice(-max);
  return [...wanted.map(full), ...rest.map((q) => `${q.n}. ${q.picture ? '[diagram] ' : ''}${hasTable(q.text) ? '[table] ' : ''}${oneLine(withoutTables(q.text), 90)}`)].join('\n');
}

export function chatPrompt(r: ChatRequest): { system: string; user: string } {
  const history = r.messages.slice(-8);
  const last = history[history.length - 1]?.content ?? '';
  const whole = shownWhole(r.draft ?? [], last);
  const savedWhole = r.draft?.length ? [] : numbersNamed(last).slice(0, MAX_FULL);
  const asked = history.filter((m) => m.role === 'user').slice(-2).map((m) => m.content).join(' ');
  const wantsFigure = /diagram|figure|graph|chart|circuit|picture|image|sketch|draw/i.test(asked), wantsTable = /\btables?\b|tabular|data interpretation/i.test(asked) || (r.draft ?? []).some((q) => whole.includes(q.n) && hasTable(q.text));
  const system = `You are the assistant of a teacher at an Indian coaching centre (JEE, EAPCET, NEET). You help with their exam papers and with any subject question.
Return ONLY JSON: {"reply":string,"questions":[{"replaces":number|null,"question_type":string,"question_text":string,"options":[string,string,string,string]|null,"answer":string,"solution":string,"section":string,"figure":object|null,"picture":string|null,"table":object|null}],"still_to_write":number}

What to do:
- Read what the teacher really wants. A greeting, a doubt, "explain", a problem to solve or a question about the paper gets a normal answer in "reply" and an empty "questions" list. Explain step by step when they ask why or how.
- Fill "questions" only when the teacher asks to write, add, convert or change questions. Follow the number, topic, type, level and language they ask for. No number given: write ${MAX_PER_REPLY}.
- At most ${MAX_PER_REPLY} questions in one reply. "still_to_write" is how many of the asked questions are missing from this reply (20 asked, ${MAX_PER_REPLY} written: ${20 - MAX_PER_REPLY}), otherwise 0. The rest is asked for by itself, so do not apologise or ask "shall I continue".
- To change a question in the waiting list, send the whole changed question with "replaces" = its number. New questions have "replaces": null. Say in "reply" which numbers you changed; if the teacher asked for more than you could change now, tell them to ask for the next numbers. Never change a question you see only shortened. You cannot remove questions (the teacher uses the bin next to each one) or change questions already saved in the exam (they are edited in Question bank).
- "Solve question 3" or "fill in the answers" for waiting questions with "Answer: none": send each whole question with "replaces" and the answer and solution, keeping its wording and options exactly.
- If the teacher pastes their own questions, keep their wording; solve them and give the answer.
- Something important missing or unclear: ask one short question. Never invent facts about the exam, students or the website.
- "reply": in the teacher's language, short and friendly, at most 2 sentences when you send questions (never repeat the questions there). Plain text; **bold** and lines starting with "- " are allowed, no headings, no tables.

Rules for questions:
- Level: ${level(r.exam?.format)} The teacher's own words about the level come first.
- "question_type" is one of:
${(Object.keys(TYPE_RULES) as QuestionType[]).map((t) => `  ${t} (${TYPE_NAMES[t]}): ${TYPE_RULES[t]}`).join('\n')}
- Use MCQ unless asked otherwise. "Fill in the blank" is NUMERICAL if the answer is a number, else MCQ.
- Solve each question completely BEFORE writing its answer. Wrong options come from mistakes students really make. No letters in front of options.
- "solution": 2 to 5 short steps with the final value; never name an option by its letter.
- "section": the subject, for example "Physics".
- All maths and chemical formulas, also in "reply", in LaTeX inside $...$. In JSON write each LaTeX backslash twice, e.g. "$\\\\frac{1}{2}$".
- Do not repeat questions that are listed below.
${wantsFigure || wantsTable ? '- A number like "3 with diagrams, 2 with tables" means exactly that many; the others have neither. In the waiting list [diagram] and [table] mark the ones already written.\n' : ''}${wantsFigure ? `- ${FIGURES}` : '- "figure" and "picture" are null and the text must not mention a figure.'}
${wantsTable ? `- ${TABLES}` : '- "table" is null.'}`;

  const user = [
    r.exam ? `EXAM: ${oneLine(r.exam.name, 100)}\n${r.exam.summary}` : 'EXAM: none chosen yet (needed only for saving).',
    r.subject ? `SUBJECT chosen on the page: ${oneLine(r.subject, 60)}. Use it unless the teacher names another.` : '',
    r.saved?.length ? `ALREADY SAVED IN THE EXAM:\n${listed(r.saved, savedWhole, 20)}` : '',
    r.draft?.length ? `WAITING LIST (questions on the page, not saved yet). You see these whole and may change only these: ${whole.join(', ')}.\n${listed(r.draft, whole, 30)}` : 'WAITING LIST: empty.',
    `CONVERSATION:\n${history.map((m, i) => `${m.role === 'user' ? 'Teacher' : 'You'}: ${clip(m.content, i === history.length - 1 ? MAX_MESSAGE : 700)}`).join('\n')}`,
    r.left ? `You are in the middle of the teacher's last request. The waiting list shows what is already written. Write the next ${Math.min(MAX_PER_REPLY, r.left)} now, all new ("replaces": null), with different ideas.` : '',
  ].filter(Boolean).join('\n\n');
  return { system, user };
}

/** Keeps only complete questions, and works out how many are still to be written. */
export function cleanChat(raw: any, r: Partial<Pick<ChatRequest, 'draft' | 'subject' | 'left' | 'messages'>>, random = Math.random): { reply: string; questions: ChatQuestion[]; dropped: number; left: number } {
  const list: any[] = Array.isArray(raw?.questions) ? raw.questions.slice(0, MAX_PER_REPLY * 2) : [];
  const whole = shownWhole(r.draft ?? [], r.messages?.[r.messages.length - 1]?.content ?? '');
  const refused: number[] = [];
  const questions: ChatQuestion[] = [];
  let newOnes = 0;
  let droppedNew = 0;
  for (const q of list) {
    const type = (Object.keys(TYPE_NAMES).includes(q?.question_type) ? q.question_type : Array.isArray(q?.options) ? 'MCQ' : 'NUMERICAL') as QuestionType;
    const replaces = !r.left && Number(q?.replaces) > 0 ? Number(q.replaces) : null;
    // The AI saw this one only in part (or it does not exist), so its version would be made up.
    if (replaces && !whole.includes(replaces)) { refused.push(replaces); continue; }
    // A changed question keeps its option order: the teacher may have asked for exactly that.
    const [good] = cleanGenerated({ questions: [q] }, type, replaces ? () => 0.999 : random).questions;
    if (!good) { if (!replaces) droppedNew++; continue; }
    if (!replaces) newOnes++;
    questions.push({ ...good, replaces, section: oneLine(q?.section || r.subject || 'General', 60) });
  }
  const asked = r.left ? r.left - newOnes : Math.max(0, Math.round(Number(raw?.still_to_write)) || 0) + droppedNew;
  const left = newOnes || r.left ? Math.min(MAX_PER_REQUEST, Math.max(0, asked)) : 0;
  const dropped = list.length - questions.length;
  const reply = clip(raw?.reply, 6000) || (questions.length ? 'The questions are in the list.' : dropped ? 'The questions I wrote were incomplete. Please ask once more.' : 'I have no answer to that. Please ask in another way.');
  const note = refused.length ? `\nQuestion ${refused.join(', ')}: not changed. Ask for ${refused.length > 1 ? 'them' : 'it'} by number, for example "make question ${refused[0]} harder".` : '';
  return { reply: reply + note, questions, dropped, left };
}
