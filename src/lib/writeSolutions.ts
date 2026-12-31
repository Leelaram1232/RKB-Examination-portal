import { BATCH, needsLook, PICTURE_BATCH, type VerifyResult } from './answerCheck.ts';

/** Writes the missing solutions of an exam, step by step. The AI and the database come from outside, so it can be tested. */
export interface Unsolved { id: string; question_number: number; picture: boolean }
export interface SolutionReply { id: string; solution: string | null; answer?: string | null; reason?: string }
/** A question without a new solution, and why. */
export interface Look { result: VerifyResult; why: string }
export interface Steps {
  /** The AI solves the questions without seeing the saved answer. */
  check: (ids: string[]) => Promise<VerifyResult[]>;
  /** It writes the steps to the saved answer. */
  write: (ids: string[]) => Promise<SolutionReply[]>;
  /** False when the question has a solution by now, or is gone. */
  save: (id: string, solution: string) => Promise<boolean>;
  stopped: () => boolean;
  onWritten: (result: VerifyResult, solution: string) => void;
  onLook: (look: Look) => void;
  onDone: (questions: number) => void;
}
const WRITE = 4; // solutions are long: more of them in one answer get cut off

const cut = <T,>(list: T[], size: number) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

export const whyNot = (r: SolutionReply | undefined) =>
  r?.reason === 'picture' ? 'Its picture could not be read.'
    : r?.reason === 'no answer' ? 'It has no answer yet.'
      : r?.reason === 'other answer' ? `The steps of the AI end in ${r.answer}, not in your answer.`
        : 'The AI could not write clear steps to your answer.';

const whyLook = (r: VerifyResult) =>
  r.has_diagram && r.saw_diagram === false ? 'Its picture could not be read, so the AI could not check it.'
    : !r.key ? 'It has no answer yet.'
      : r.agrees === false ? 'The AI gets another answer.'
        : !r.ai_answer ? 'The AI could not solve it.' : 'The AI is not sure about it.';

const BUSY = /busy|too many|429|limit|quota|reached/i;

/**
 * Only for questions whose answer the AI finds too. Each one is saved at once, so nothing is lost when it is stopped.
 * A group that fails is left out, so it cannot keep the others waiting; its error is thrown at the end. A busy AI, or two
 * failed groups one after the other, end it.
 */
export async function writeSolutions(questions: Unsolved[], steps: Steps): Promise<void> {
  let done = 0, failed: unknown = null, inRow = 0;
  const group = async (batch: Unsolved[]) => {
    const checked = await steps.check(batch.map((q) => q.id)), byId = new Map(checked.map((r) => [r.id, r]));
    const good: VerifyResult[] = [];
    for (const q of batch) {
      const r = byId.get(q.id);
      if (!r) { done++; continue; } // deleted in the meantime
      if (r.key && r.agrees === true && !needsLook(r) && !(r.has_diagram && r.saw_diagram === false)) good.push(r);
      else { steps.onLook({ result: r, why: whyLook(r) }); done++; }
    }
    steps.onDone(done);
    for (const part of cut(good, WRITE)) {
      if (steps.stopped()) return;
      const replies = new Map((await steps.write(part.map((r) => r.id))).map((r) => [r.id, r]));
      for (const r of part) {
        const reply = replies.get(r.id);
        if (reply?.solution) { if (await steps.save(r.id, reply.solution)) steps.onWritten(r, reply.solution); }
        else steps.onLook({ result: r, why: whyNot(reply) });
        steps.onDone(++done);
      }
    }
  };
  for (const batch of [...cut(questions.filter((q) => !q.picture), BATCH), ...cut(questions.filter((q) => q.picture), PICTURE_BATCH)]) {
    if (steps.stopped()) return;
    try { await group(batch); inRow = 0; } catch (e) {
      if (steps.stopped() || ++inRow === 2 || BUSY.test((e as Error)?.message ?? '')) throw e;
      failed = e;
    }
  }
  if (failed) throw failed;
}
