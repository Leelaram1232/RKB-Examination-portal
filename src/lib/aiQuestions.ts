import { supabase } from '@/integrations/supabase/client';
import { callServer } from '@/lib/supabase';
import { cleanFigure, drawFigure, svgToJpeg, type AnyFigure } from '@/lib/figures';
import { autoFigure } from '@/lib/figures/auto';
import { rememberLocalPreview } from '@/lib/storageUrl';
import type { QuestionToSave } from '@/lib/saveQuestions';
import type { QuestionType } from '../../supabase/functions/_shared/examFormats';
import type { GeneratedQuestion } from '../../supabase/functions/_shared/questionGen';
import { judgeAnswer, optionLetters } from '../../supabase/functions/_shared/scoring';

/** What the AI pages (Write new questions, Chat) share. */
export type Check =
  | { status: 'checking' | 'edited' | 'fixed' | 'unchecked' }
  | { status: 'agrees' | 'differs' | 'unsure'; answer: string | null; note: string; independent: boolean };

/** A question on the page that is not saved yet. */
export interface Candidate extends QuestionToSave {
  selected: boolean;
  figure: AnyFigure | null;
  /** The question needs a diagram that could not be drawn. */
  figureFailed: boolean;
  /** What that diagram has to show, in the words of the AI. */
  pictureNote?: string;
  /** The AI that wrote it or found its answer; empty when both were copied or read from a file. */
  writer: string;
  check: Check;
  /** Part of it could not be read clearly in the PDF. */
  unclear?: boolean;
  /** "B, D": these options were not readable, an AI wrote them. */
  optionsByAi?: string;
  /** Name of the exam or file it comes from. */
  from?: string;
}

export const CHECK_BATCH = 3;
const RETRIES = 3;
const RETRY_SECONDS = 25;

export const newId = () => crypto.randomUUID();
export const dbType = (q: QuestionToSave): QuestionType => (q.questionType === 'FILL_BLANK' ? 'NUMERICAL' : q.questionType || 'MCQ');
export const mentionsFigure = (text: string) => /\b(as shown|shown in|(?:in|from) the (?:figure|diagram|graph|circuit)|the (?:given|adjoining|following) (?:figure|diagram|graph|circuit))\b/i.test(text);

/** It cannot be saved before its picture is there. */
export const needsPicture = (c: Candidate) => c.figureFailed && !c.imageUrl && !c.figure;

/** Calls an AI function. The free AI plans allow a few requests each minute, so a busy AI is asked again. */
export async function askAi<T>(name: string, body: object, stopped: () => boolean, onWait?: (seconds: number) => void): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await callServer<T>(name, body, 'The AI did not answer. Please try again.');
    } catch (e) {
      const busy = /busy|too many|429/i.test((e as Error).message);
      if (!busy || attempt >= RETRIES || stopped()) throw e;
      for (let s = RETRY_SECONDS; s > 0 && !stopped(); s--) {
        onWait?.(s);
        await new Promise((r) => setTimeout(r, 1000));
      }
      if (stopped()) throw e;
    }
  }
}

export function toCandidate(q: GeneratedQuestion, more: { section: string; marks: number; writer: string }): Candidate {
  const wanted = !!q.figure || !!q.picture || mentionsFigure(q.question_text);
  const figure = cleanFigure(q.figure) ?? (wanted ? autoFigure(q.question_text, q.picture) : null);
  const isNumber = q.question_type === 'NUMERICAL';
  const inText = isNumber || q.question_type === 'MULTI';
  return {
    id: newId(), questionNumber: 0, questionText: q.question_text, sectionName: more.section, subject: q.chapter,
    optionA: q.options?.[0] ?? '', optionB: q.options?.[1] ?? '', optionC: q.options?.[2] ?? '', optionD: q.options?.[3] ?? '',
    questionType: isNumber ? 'FILL_BLANK' : q.question_type as Exclude<QuestionType, 'NUMERICAL'>,
    correctOption: inText ? '' : q.answer, correctAnswer: inText ? q.answer : null,
    marks: more.marks, negativeMarks: 0, isValid: true, errors: [], hasLatex: true, imageUrl: null, solution: q.solution,
    figure, figureFailed: !figure && wanted, pictureNote: q.picture,
    writer: more.writer, selected: false, check: { status: 'unchecked' },
  };
}

const pictureOptions = (c: Candidate) => !!(c.optionAImage || c.optionBImage || c.optionCImage || c.optionDImage);

interface Solved { independent: boolean; model: string; results: { answer: string | null; confidence: number; note: string }[] }
/** An AI solves the questions. It never sees an answer that is already there. */
const solve = (batch: Candidate[], writer: string, stopped: () => boolean, onWait?: (seconds: number) => void) =>
  askAi<Solved>('generate-questions', {
    action: 'check',
    writer,
    questions: batch.map((c) => ({
      question_type: dbType(c), question_text: c.questionText, figure: c.figure, has_picture: !!c.imageUrl || pictureOptions(c), picture: c.figure ? undefined : c.pictureNote,
      options: c.questionType === 'FILL_BLANK' ? null : [c.optionA, c.optionB, c.optionC, c.optionD],
    })),
  }, stopped, onWait);

/** Answers for questions that have none. An answer the AI is not sure about is only shown, not filled in. */
export async function findAnswers(batch: Candidate[], stopped: () => boolean, onWait?: (seconds: number) => void): Promise<Partial<Candidate>[]> {
  // The AI gets only text, so with pictures as options it could only guess.
  const asked = batch.filter((c) => !pictureOptions(c));
  const res = asked.length ? await solve(asked, 'groq', stopped, onWait) : null;
  return batch.map((c) => {
    const r = res?.results[asked.indexOf(c)];
    if (!res || pictureOptions(c)) return { check: { status: 'unsure', answer: null, note: 'The options are pictures, which the AI cannot see. Choose the answer yourself.', independent: false } };
    const type = dbType(c);
    const answer = type === 'NUMERICAL' ? r?.answer?.trim() : type === 'MULTI' ? optionLetters(r?.answer) : r?.answer?.toUpperCase().match(/\b[A-D]\b/)?.[0];
    if (!r || !answer || r.confidence < 0.5) return { check: { status: 'unsure', answer: r?.answer ?? null, note: r?.note || '', independent: false } };
    return { ...(type === 'NUMERICAL' || type === 'MULTI' ? { correctAnswer: answer } : { correctOption: answer }), writer: res.model, check: { status: 'unchecked' } };
  });
}

/** Ids in groups for one call each. Answers of one AI go together: the whole group is then solved by the other one. */
export function checkBatches(list: Candidate[]): string[][] {
  const gemini = (c: Candidate) => c.writer.startsWith('gemini');
  return [list.filter(gemini), list.filter((c) => !gemini(c))].flatMap((group) =>
    Array.from({ length: Math.ceil(group.length / CHECK_BATCH) }, (_, i) => group.slice(i * CHECK_BATCH, (i + 1) * CHECK_BATCH).map((c) => c.id)));
}

/** The other AI solves the questions without seeing the answers; only then are the two compared. */
export async function checkAnswers(batch: Candidate[], stopped: () => boolean, onWait?: (seconds: number) => void): Promise<Check[]> {
  const res = await solve(batch, batch[0].writer, stopped, onWait);
  return batch.map((c, i) => {
    const r = res.results[i];
    const agrees = !!r?.answer && judgeAnswer(
      { question_type: dbType(c), correct_option: c.correctOption || null, correct_answer: c.correctAnswer || null },
      { selected_option: r.answer.toUpperCase().replace(/[^A-D]/g, ''), text_answer: r.answer },
    ).status === 'correct';
    return { status: !r?.answer || r.confidence < 0.5 ? 'unsure' : agrees ? 'agrees' : 'differs', answer: r?.answer ?? null, note: r?.note || '', independent: res.independent };
  });
}

/** The AI draws the diagram of one question again. What it cannot draw it describes, for the image prompt. */
export async function drawAgain(c: Candidate, wish: string, stopped: () => boolean): Promise<Partial<Candidate>> {
  const res = await askAi<{ figure: unknown; picture: string }>('generate-questions', {
    action: 'draw', wish, question: {
      question_text: c.questionText, figure: c.figure, picture: c.pictureNote,
      options: c.questionType === 'FILL_BLANK' ? null : [c.optionA, c.optionB, c.optionC, c.optionD],
    },
  }, stopped);
  const figure = cleanFigure(res.figure) ?? (c.figure ? null : autoFigure(c.questionText, res.picture || c.pictureNote));
  if (!figure) {
    if (!c.figure) return { pictureNote: res.picture || c.pictureNote };
    throw new Error('The AI could not draw it better. Press "Use my own picture" to get a prompt for an image maker.');
  }
  return { figure, imageUrl: null, figureFailed: false, pictureNote: undefined };
}

/** Uploads the drawn diagram, and marks questions whose answer nobody confirmed. */
export async function readyToSave(c: Candidate, onUploaded: (imageUrl: string) => void): Promise<QuestionToSave> {
  let imageUrl = c.imageUrl;
  if (!imageUrl && c.figure) {
    const { blob } = await svgToJpeg(drawFigure(c.figure));
    const path = `question-images/figure-${newId()}.jpg`;
    const { error } = await supabase.storage.from('question-uploads').upload(path, blob, { contentType: 'image/jpeg' });
    if (error) throw new Error(`The diagram could not be saved: ${error.message}`);
    imageUrl = supabase.storage.from('question-uploads').getPublicUrl(path).data.publicUrl;
    rememberLocalPreview(imageUrl, blob);
    onUploaded(imageUrl); // not uploaded twice if the save has to be repeated
  }
  return { ...c, imageUrl, needsReview: !!c.unclear || ((!c.from || !!c.writer) && !['agrees', 'edited', 'fixed'].includes(c.check.status)) };
}
