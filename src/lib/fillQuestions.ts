import { askAi, CHECK_BATCH, checkAnswers, checkBatches, dbType, findAnswers, newId, type Candidate } from '@/lib/aiQuestions';
import type { OcrQuestion } from '@/lib/pdfOcr';
import { questionProblems } from '@/lib/questionProblems';
import { optionRead } from '../../supabase/functions/_shared/questionGen';

const KEYS = ['optionA', 'optionB', 'optionC', 'optionD'] as const;
const answerOf = (c: Candidate) => c.correctOption || c.correctAnswer || '';

/** What is missing or wrong in it, without an AI. */
export function problems(c: Candidate): Pick<Candidate, 'isValid' | 'errors'> {
  const errors = questionProblems({
    type: dbType(c) === 'NUMERICAL' ? 'FILL_BLANK' : dbType(c), text: c.questionText, options: [c.optionA, c.optionB, c.optionC, c.optionD], key: answerOf(c),
    pictures: [c.optionAImage && 'A', c.optionBImage && 'B', c.optionCImage && 'C', c.optionDImage && 'D'].filter(Boolean) as string[],
  });
  return { errors, isValid: !errors.length };
}

/** A question read from a PDF or photo. */
export function fromFile(q: OcrQuestion, file: string, marks: number): Candidate {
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

/** Letters of the options that are empty or could not be read. None when a picture is part of it: the AI would only guess. */
export function missingOptions(c: Candidate): string[] {
  if (dbType(c) === 'NUMERICAL' || c.imageUrl || c.figure || c.figureFailed || c.optionAImage || c.optionBImage || c.optionCImage || c.optionDImage || c.questionText.includes('[?]')) return [];
  return KEYS.flatMap((k, i) => (optionRead(c[k]) ? [] : 'ABCD'[i]));
}
/** Something an AI can fill in. */
export const isOpen = (c: Candidate) => !answerOf(c) || missingOptions(c).length > 0;

interface Hooks {
  /** The question as it is now; undefined when it was removed meanwhile. */
  get: (id: string) => Candidate | undefined;
  update: (id: string, change: Partial<Candidate>) => void;
  stopped: () => boolean;
  onStatus: (text: string) => void;
}
export interface Filled { options: number; answers: number; agreed: number; doubtful: number; left: number; error: string; ids: string[] }

/**
 * Fills in what could not be read in a paper: first the options, then the answers. After that another AI solves
 * each of these questions without seeing the answer. What was read on the paper is never changed.
 */
export async function fillQuestions(ids: string[], { get, update, stopped, onStatus }: Hooks): Promise<Filled> {
  const now = (list: string[]) => list.map(get).filter((c): c is Candidate => !!c);
  const wait = (seconds: number) => onStatus(`The free AI is busy. Trying again in ${seconds} s`);
  let error = '';
  const threes = (list: string[]) => Array.from({ length: Math.ceil(list.length / CHECK_BATCH) }, (_, i) => list.slice(i * CHECK_BATCH, (i + 1) * CHECK_BATCH));
  const inBatches = async (batches: string[][], text: string, job: (batch: Candidate[]) => Promise<void>) => {
    const total = batches.flat().length;
    let done = 0, failed = 0;
    for (const ids of batches) {
      if (stopped() || failed > 1) return;
      const batch = now(ids);
      onStatus(`${text}: ${done} of ${total} done`);
      done += ids.length;
      if (!batch.length) continue;
      try { await job(batch); failed = 0; } catch (e) { error = (e as Error).message; failed++; }
    }
  };
  const wrote = new Set<string>(), solved = new Set<string>();

  await inBatches(threes(now(ids).filter((c) => dbType(c) !== 'MULTI' && missingOptions(c).length).map((c) => c.id)), 'Writing missing options', async (batch) => {
    const res = await askAi<{ model: string; results: { options: string[] | null; answer: string | null; note: string }[] }>('generate-questions', {
      action: 'complete', questions: batch.map((c) => ({ question_text: c.questionText, options: KEYS.map((k) => c[k]), key: answerOf(c) || undefined })),
    }, stopped, wait);
    batch.forEach((c, k) => {
      const r = res.results[k], at = get(c.id), letters = at ? missingOptions(at) : [];
      if (!at || !letters.length) return; // removed or written by the teacher meanwhile
      if (!r?.options) return update(c.id, { check: { status: 'unsure', answer: null, note: r?.note || 'The AI could not write the missing options.', independent: false } });
      const change: Partial<Candidate> = { optionsByAi: letters.join(', '), unclear: true, writer: res.model, check: { status: 'unchecked' } };
      KEYS.forEach((key, i) => { if (letters.includes('ABCD'[i])) change[key] = r.options![i]; });
      if (!answerOf(at) && r.answer) { change.correctOption = r.answer; solved.add(c.id); }
      update(c.id, change);
      wrote.add(c.id);
    });
  });

  // Without its options a question cannot be solved.
  await inBatches(threes(now(ids).filter((c) => !answerOf(c) && (dbType(c) === 'NUMERICAL' || KEYS.every((k, i) => c[k].trim() || c[`option${'ABCD'[i]}Image` as 'optionAImage']))).map((c) => c.id)), 'Finding answers', async (batch) => {
    const found = await findAnswers(batch, stopped, wait);
    batch.forEach((c, k) => {
      const at = get(c.id);
      if (!at || answerOf(at)) return;
      update(c.id, found[k]);
      if (answerOf({ ...at, ...found[k] })) solved.add(c.id);
    });
  });

  const filled = [...new Set([...wrote, ...solved])];
  let agreed = 0, doubtful = 0;
  await inBatches(checkBatches(now(filled)), 'A second AI is checking them', async (batch) => {
    const checks = await checkAnswers(batch, stopped, wait);
    batch.forEach((c, k) => {
      const at = get(c.id);
      if (!at || answerOf(at) !== answerOf(c) || at.check.status !== 'unchecked') return; // changed meanwhile
      const r = checks[k];
      // The other AI was busy and the same one answered: that confirms nothing.
      if (r.status === 'agrees' && !r.independent) return;
      update(c.id, { check: r });
      if (r.status === 'agrees') agreed++; else doubtful++;
    });
  });
  return { options: wrote.size, answers: solved.size, agreed, doubtful, left: now(ids).filter((c) => !answerOf(c) || (dbType(c) !== 'NUMERICAL' && KEYS.some((k, i) => !c[k].trim() && !c[`option${'ABCD'[i]}Image` as 'optionAImage']))).length, error: stopped() ? '' : error, ids: filled };
}

const plural = (n: number) => `${n} question${n === 1 ? '' : 's'}`;
/** What was done, for the teacher. */
export function filledText(f: Filled, stopped: boolean): string {
  const unchecked = f.ids.length - f.agreed - f.doubtful;
  return [
    f.options ? `AI wrote the missing options of ${plural(f.options)}. They are not the printed ones: compare them with the paper.` : '',
    f.answers ? `AI found the answer of ${plural(f.answers)}.` : '',
    f.agreed ? `A second AI got the same answer in ${f.agreed}.` : '',
    f.doubtful ? `Please look at ${f.doubtful}: the second AI does not agree or is not sure.` : '',
    unchecked > 0 ? `${unchecked} ${unchecked === 1 ? 'is' : 'are'} not checked by a second AI yet.` : '',
    f.left ? `${plural(f.left)} could not be filled in${stopped ? ', because you stopped it' : f.error ? ` (${f.error})` : ', for example because of a picture the AI cannot see'}. Please complete ${f.left === 1 ? 'it' : 'them'} yourself.` : '',
  ].filter(Boolean).join('\n') || 'Nothing is missing.';
}
