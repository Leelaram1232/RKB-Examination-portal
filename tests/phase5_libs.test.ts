import { toCsv } from '../src/lib/csv.ts';
import { seededShuffle, shuffleQuestions, optionPermutation } from '../src/lib/shuffle.ts';
import { analyzeItems, scoreHistogram } from '../src/lib/questionAnalytics.ts';
import { dobPassword } from '../supabase/functions/_shared/studentAuth.ts';

const eq = (a: unknown, b: unknown, m = '') => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m} expected ${JSON.stringify(b)} got ${JSON.stringify(a)}`);
};

Deno.test('csv: quoting and formula injection guard', () => {
  const csv = toCsv([{ a: 'x,y', b: '=HYPERLINK("evil")', c: -5, d: 'line\nbreak' }], [
    { header: 'A', value: (r) => r.a },
    { header: 'B', value: (r) => r.b },
    { header: 'C', value: (r) => r.c },
    { header: 'D', value: (r) => r.d },
  ]);
  eq(csv, 'A,B,C,D\r\n"x,y","\'=HYPERLINK(""evil"")",-5,"line\nbreak"');
});

Deno.test('shuffle: deterministic per session, a real permutation', () => {
  const arr = Array.from({ length: 20 }, (_, i) => i);
  eq(seededShuffle(arr, 's1'), seededShuffle(arr, 's1'), 'same seed same order');
  eq([...seededShuffle(arr, 's1')].sort((a, b) => a - b), arr, 'permutation');
  if (JSON.stringify(seededShuffle(arr, 's1')) === JSON.stringify(seededShuffle(arr, 's2'))) throw new Error('different seeds should differ');
});

Deno.test('shuffle: sections keep their order', () => {
  const qs = [
    { id: '1', section_name: 'Maths' }, { id: '2', section_name: 'Maths' }, { id: '3', section_name: 'Maths' },
    { id: '4', section_name: 'Physics' }, { id: '5', section_name: 'Physics' },
  ];
  const out = shuffleQuestions(qs, 'sess');
  eq(out.map((q) => q.section_name), ['Maths', 'Maths', 'Maths', 'Physics', 'Physics']);
});

Deno.test('option permutation is a bijection over present options only', () => {
  const p = optionPermutation('q1', 'sess', ['A', 'B', 'C']);
  eq([p.A, p.B, p.C].sort(), ['A', 'B', 'C']);
  eq(p.D, 'D', 'missing option untouched');
  eq(optionPermutation('q1', 'sess', ['A', 'B', 'C']), p, 'stable');
});

Deno.test('item analysis flags a wrong answer key', () => {
  const qs = [{ id: 'q', question_number: 1, correct_option: 'A' }, { id: 'e', question_number: 2, correct_option: 'B' }];
  const results = Array.from({ length: 10 }, (_, i) => ({ session_id: `s${i}`, obtained_marks: 100 - i * 10 }));
  // Strong students all pick C on q (key says A); everybody gets e right
  const answers = results.flatMap((r, i) => [
    { session_id: r.session_id, question_id: 'q', selected_option: i < 5 ? 'C' : 'A' },
    { session_id: r.session_id, question_id: 'e', selected_option: 'B' },
  ]);
  const { items } = analyzeItems(qs, answers, results, (q, a) => a?.selected_option === q.correct_option);
  eq(items[0].flags.includes('key_suspect'), true, 'q flagged');
  eq(items[0].top_choice, 'C');
  eq(items[1].difficulty, 1);
  eq(items[1].flags, ['too_easy']);
});

Deno.test('histogram and DOB password', () => {
  eq(scoreHistogram([0, 5, 99, 100], 100, 10).map((b) => b.count), [2, 0, 0, 0, 0, 0, 0, 0, 0, 2]);
  eq(dobPassword('2008-08-25'), '250808');
  eq(dobPassword('25/08/2008'), '250808');
});

import { evaluate } from '../src/lib/calcEval.ts';
Deno.test('calculator evaluator', () => {
  eq(evaluate('2+3*4'), 14);
  eq(evaluate('2^3^2'), 512, 'right assoc');
  eq(evaluate('-2^2'), -4);
  eq(evaluate('sin(30)'), 0.5, 'degrees');
  eq(evaluate('sin(pi/6)', 'rad'), 0.5);
  eq(evaluate('sqrt(16)+log(100)+ln(e)'), 7);
  eq(evaluate('2pi'), parseFloat((2 * Math.PI).toPrecision(12)), 'implicit mult');
  eq(evaluate('5!'), 120);
  eq(evaluate('0.1+0.2'), 0.3);
  eq(evaluate('(1+2)(3+4)'), 21);
  let threw = false;
  try { evaluate('alert(1)'); } catch { threw = true; }
  eq(threw, true, 'rejects code');
  threw = false;
  try { evaluate('1/0'); } catch { threw = true; }
  eq(threw, true, 'division by zero');
});
