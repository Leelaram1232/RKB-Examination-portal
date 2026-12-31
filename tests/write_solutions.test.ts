import { assertEquals, assertRejects } from 'jsr:@std/assert@1';
import type { VerifyResult } from '../src/lib/answerCheck.ts';
import { writeSolutions, type SolutionReply, type Steps } from '../src/lib/writeSolutions.ts';

const list = (n: number, pictures: number[] = []) => Array.from({ length: n }, (_, i) => ({ id: `q${i + 1}`, question_number: i + 1, picture: pictures.includes(i + 1) }));
const result = (id: string, x: Partial<VerifyResult> = {}): VerifyResult => ({ id, question_number: +id.slice(1), key: 'A', ai_answer: 'A', agrees: true, confidence: 0.9, note: '', has_diagram: false, question_type: 'MCQ', ...x });

function run(answers: Record<string, Partial<VerifyResult>> = {}, replies: Record<string, SolutionReply> = {}, more: Partial<Steps> = {}) {
  const log = { check: [] as string[][], write: [] as string[][], saved: [] as string[], written: [] as string[], look: [] as string[], done: 0 };
  const steps: Steps = {
    check: (ids) => { log.check.push(ids); return Promise.resolve(ids.map((id) => result(id, answers[id]))); },
    write: (ids) => { log.write.push(ids); return Promise.resolve(ids.map((id) => replies[id] ?? { id, solution: `steps ${id}` })); },
    save: (id) => { log.saved.push(id); return Promise.resolve(true); },
    stopped: () => false, onWritten: (r) => log.written.push(r.id), onLook: (l) => log.look.push(`${l.result.id}: ${l.why}`), onDone: (n) => { log.done = n; }, ...more,
  };
  return { log, steps };
}

Deno.test('all are written in small groups, pictures apart', async () => {
  const { log, steps } = run();
  await writeSolutions(list(11, [3, 4, 5]), steps);
  assertEquals([log.check.map((c) => c.length), log.write.map((c) => c.length), log.saved.length, log.done, log.look], [[8, 2, 1], [4, 4, 2, 1], 11, 11, []]);
});

Deno.test('no solution where the answer is not sure', async () => {
  const { log, steps } = run({
    q1: { agrees: false, ai_answer: 'B' }, q2: { key: null, agrees: null }, q3: { confidence: 0.3 }, q4: { ai_answer: null, agrees: null, confidence: 0 }, q5: { has_diagram: true, saw_diagram: false },
  }, { q6: { id: 'q6', solution: null, answer: 'C', reason: 'other answer' } });
  await writeSolutions(list(7), steps);
  assertEquals([log.write, log.saved, log.done], [[['q6', 'q7']], ['q7'], 7]);
  assertEquals(log.look, ['q1: The AI gets another answer.', 'q2: It has no answer yet.', 'q3: The AI is not sure about it.', 'q4: The AI could not solve it.', 'q5: Its picture could not be read, so the AI could not check it.', 'q6: The steps of the AI end in C, not in your answer.']);
});

Deno.test('stopped or broken: what is written stays saved', async () => {
  let stop = false;
  const a = run({}, {}, { stopped: () => stop });
  a.steps.onDone = (n) => { a.log.done = n; if (n === 4) stop = true; };
  await writeSolutions(list(20), a.steps);
  assertEquals([a.log.saved.length, a.log.done], [4, 4]);
  let calls = 0;
  const b = run();
  const write = b.steps.write;
  b.steps.write = (ids) => (++calls === 2 ? Promise.reject(new Error('busy')) : write(ids));
  await assertRejects(() => writeSolutions(list(8), b.steps), Error, 'busy');
  assertEquals(b.log.saved.length, 4);
});

Deno.test('a question that got a solution in the meantime is not counted as written', async () => {
  const { log, steps } = run({}, {}, { save: () => Promise.resolve(false) });
  await writeSolutions(list(2), steps);
  assertEquals([log.written, log.done], [[], 2]);
});

Deno.test('a group that always fails does not keep the others waiting', async () => {
  const failing = (message: string, bad: number) => {
    const r = run(), check = r.steps.check;
    let calls = 0;
    r.steps.check = (ids) => (++calls <= bad ? Promise.reject(new Error(message)) : check(ids));
    return { ...r, calls: () => calls };
  };
  const one = failing('Model did not return valid JSON', 1);
  await assertRejects(() => writeSolutions(list(24), one.steps), Error, 'valid JSON');
  assertEquals([one.log.saved.length, one.log.saved[0], one.log.done], [16, 'q9', 16]);
  const two = failing('Model did not return valid JSON', 2);
  await assertRejects(() => writeSolutions(list(40), two.steps));
  assertEquals([two.calls(), two.log.saved.length], [2, 0]);
  const busy = failing('The AI is busy, try again in a minute', 1);
  await assertRejects(() => writeSolutions(list(24), busy.steps), Error, 'busy');
  assertEquals(busy.calls(), 1);
});
