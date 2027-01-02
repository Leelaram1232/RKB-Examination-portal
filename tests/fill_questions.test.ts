import { assertEquals as eq } from 'jsr:@std/assert@1';
import { cleanCompleted, completeInput } from '../supabase/functions/_shared/questionGen.ts';

const q = (options: string[], key?: string) => ({ question_text: 'Find the speed.', options, key });
const reply = (options: string[], answer: string, confidence = 0.9) => ({ results: [{ n: 1, options, answer, confidence, note: 'ok' }] });

Deno.test('what was read on the paper stays, only the gaps are filled', () => {
  const r = cleanCompleted(reply(['999 m/s', '(B) 20 m/s', '30 m/s', '40 m/s'], 'B'), [q(['10 m/s', '', '3[?] m/s', '40 m/s'])])[0];
  eq([r.options, r.answer], [['10 m/s', '20 m/s', '30 m/s', '40 m/s'], 'B']);
});

Deno.test('unusable replies change nothing', () => {
  const given = q(['10', '', '30', '40']);
  for (const raw of [null, {}, reply(['10', '', '30', '40'], 'A'), reply(['10', '$ 30 $', '30', '40'], 'A'), reply(['10', '20', '30', '40'], 'E'), reply(['10', '20', '30', '40'], 'B', 0.3), reply(['10', '[?]', '30', '40'], 'B')]) eq(cleanCompleted(raw, [given])[0].options, null);
});

Deno.test('the printed answer wins', () => {
  const given = q(['10', '', '30', '40'], 'C'), good = ['10', '20', '30', '40'];
  eq(cleanCompleted(reply(good, 'B'), [given])[0].options, null);
  eq(cleanCompleted(reply(good, 'C'), [given])[0].options, good);
});

Deno.test('the AI is told what is missing and the printed answer', () => {
  const text = completeInput([q(['10', '', '3[?]', '40'], 'C'), q(['', '', '', ''])]);
  eq([/B\) MISSING\nC\) MISSING, read as: 3\[\?\]/.test(text), /printed answer: C/.test(text), text.split('MISSING').length - 1, text.match(/printed answer/g)?.length], [true, true, 6, 1]);
});
