import { calculate } from '../supabase/functions/_shared/calc.ts';
import { readVote, settled, verdict, type Vote } from '../supabase/functions/_shared/verify.ts';

const assert = (c: unknown, m: string) => { if (!c) throw new Error(m); };
const near = (e: string, v: number | null) => { const r = calculate(e); assert(v === null ? r === null : r !== null && Math.abs(r - v) < 1e-6, `${e} gave ${r}`); };

Deno.test('calculator', () => {
  near('0.5*9.8*2^2', 19.6); near('2*sqrt(3)^2 + 5!/60', 8); near('-3^2', -9); near('2^-1', 0.5); near('6.022e23/1e23', 6.022); near('sin(pi/6)', 0.5); near('10/4/5', 0.5); near('2^3^2', 512); near('-(4-6)', 2);
  near('alert(1)', null); near('2x+1', null); near('(2+3', null); near('1/0', null); near('constructor(1)', null); near('', null); near('2 apples', null);
});
const mcq = { question_type: 'MCQ', correct_option: 'A' }, num = { question_type: 'NUMERICAL', correct_answer: '5' };
const v = (answer: string | null, confidence = 0.9, by = 'x'): Vote => ({ by, answer, confidence, note: '' });
Deno.test('a wrong sum makes the answer doubtful', () => {
  assert(readVote(num, { answer: '12', calc: '2*5', confidence: 0.95 }, 'x').confidence === 0.4, 'doubt');
  assert(readVote(num, { answer: '3.33', calc: '10/3', confidence: 0.95 }, 'x').confidence === 0.95, 'rounded');
  assert(readVote(num, { answer: '5', calc: 'see above', confidence: 0.9 }, 'x').confidence === 0.9, 'no sum');
  assert(readVote(mcq, { answer: 'Option B', confidence: 1 }, 'x').answer === 'B' && readVote(mcq, { answer: 'none' }, 'x').answer === null, 'letters');
});
Deno.test('when is it settled', () => {
  assert(settled(mcq, [v('A')]) && !settled(mcq, [v('A', 0.5)]) && !settled(mcq, [v('B')]) && !settled({ question_type: 'MCQ' }, [v('A')]), 'one');
  assert(settled(mcq, [v('B'), v('B')]) && !settled(mcq, [v('B'), v('C')]) && settled(mcq, [v('B'), v('C'), v('C')]), 'more');
});
Deno.test('what is told to the teacher', () => {
  const two = verdict(mcq, [v('B'), v('B', 0.9, 'y')]);
  assert(!verdict(mcq, [v('B'), v('B')]).sure, 'the same AI twice');
  assert(two.agrees === false && two.sure && two.same === 2, JSON.stringify(two));
  const split = verdict(mcq, [v('B'), v('C')]);
  assert(!split.sure && split.confidence <= 0.5 && /Another AI got/.test(split.note), JSON.stringify(split));
  const back = verdict(mcq, [v('B'), v('A'), v('A')]);
  assert(back.agrees === true && back.same === 2, 'the key was right');
  assert(verdict({ question_type: 'MCQ' }, [v('D'), v('D')]).agrees === null, 'no key');
  assert(verdict(num, [v('5.00'), v('5')]).agrees === true, 'numbers');
  assert(verdict(mcq, []).ai_answer === null, 'nothing');
});
