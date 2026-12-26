import { cleanGenerated, shuffleOptions, solveInput, writePrompt } from '../supabase/functions/_shared/questionGen.ts';
import { parseJsonLoose } from '../supabase/functions/_shared/ai.ts';
import { cleanFigure, drawFigure } from '../src/lib/figures/index.ts';

const eq = (a: unknown, b: unknown, m = '') => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m} expected ${JSON.stringify(b)} got ${JSON.stringify(a)}`);
};

Deno.test('LaTeX with single backslashes survives JSON', () => {
  const raw = String.raw`{"a":"$\frac{1}{2}\theta + \sigma \nu \rho \beta \times 3\,m$","b":"line\nnext \"q\" 30\u00b0","c":"$\\frac{1}{2} \\nu$","d":"\nto do","e":"$\{1\}$"}`;
  eq(parseJsonLoose(raw), {
    a: String.raw`$\frac{1}{2}\theta + \sigma \nu \rho \beta \times 3\,m$`, b: 'line\nnext "q" 30°', c: String.raw`$\frac{1}{2} \nu$`, d: '\nto do', e: String.raw`$\{1\}$`,
  });
});

const mcq = (over = {}) => ({ question_text: 'What is the value of $1+1$?', options: ['1', '2', '3', '4'], answer: 'B', solution: 'Add them: 2', chapter: 'Numbers', figure: null, ...over });

Deno.test('incomplete questions are thrown away', () => {
  const bad = (over: object, type = 'MCQ') => cleanGenerated({ questions: [mcq(over)] }, type as never).questions.length;
  eq(bad({}), 1); eq(bad({ options: ['1', '2', '2', '4'] }), 0, 'same option twice'); eq(bad({ options: ['1', '2'] }), 0); eq(bad({ answer: 'E' }), 0);
  eq(bad({ answer: 'A,B' }), 0, 'two answers in single correct'); eq(bad({ answer: 'A,B' }, 'MULTI'), 1);
  eq(bad({ answer: '12.5' }, 'NUMERICAL'), 1); eq(bad({ answer: '2.49 to 2.51' }, 'NUMERICAL'), 1); eq(bad({ answer: 'five' }, 'NUMERICAL'), 0);
  eq(cleanGenerated({ questions: [mcq(), mcq({ answer: '' })] }, 'MCQ').dropped, 1);
  eq(cleanGenerated(null, 'MCQ').questions, []);
});

Deno.test('mixing the options keeps the right answer right', () => {
  const options = ['w', 'x', 'y', 'z'];
  for (let i = 0; i < 50; i++) {
    const r = shuffleOptions(options, 'A,C', 'no letters');
    eq(r.answer.split(',').map((l) => r.options['ABCD'.indexOf(l)]).sort(), ['w', 'y']);
  }
  eq(shuffleOptions(['1', '2', '3', 'none of these'], 'A', '', () => 0).options[0], '1', 'order matters');
  eq(shuffleOptions(options, 'A', 'So option A is right', () => 0).answer, 'A');
});

Deno.test('the checker never receives the answer or solution', () => {
  const text = solveInput([{ ...mcq(), question_type: 'MCQ', answer: 'SECRETKEY', solution: 'SECRETSOLUTION', correct_option: 'SECRETKEY' }]);
  eq([/SECRET/.test(text), text.includes('B) 2')], [false, true]);
});

Deno.test('prompts follow the exam and the diagram choice', () => {
  const a = writePrompt({ format: 'jee_advanced_1', subject: 'Physics', type: 'MULTI', count: 2, diagrams: 'none' });
  eq([a.system.includes('JEE Advanced'), a.system.includes('"kind":"sketch"'), a.system.includes('\\\\frac')], [true, false, true]);
  eq(writePrompt({ format: 'tg_eapcet_eng', subject: 'Physics', type: 'MCQ', count: 2 }).system.includes('Telangana'), true);
});

Deno.test('figures: good ones are drawn, bad ones refused, no markup gets through', () => {
  const good = [
    { kind: 'graph', functions: ['x^2-2*x'], xMin: -3, xMax: 5 }, { kind: 'triangle', a: 3, b: 4, c: 5 }, { kind: 'circuit', count: 2, arrangement: 'parallel', labels: '2, 3' },
    { kind: 'ray', device: 'convex_lens', position: 'at2F' }, { kind: 'numberline', from: 0, to: 5 }, { kind: 'rectangle', length: 4, breadth: 2 }, { kind: 'circle' },
    { kind: 'sketch', items: [{ t: 'poly', points: [[10, 60], [90, 60], [90, 20]], closed: true }, { t: 'text', x: 20, y: 55, s: '<script>30°' }, { t: 'arrow', x1: 1, y1: 1, x2: 9, y2: 9 }, { t: 'curve', points: [[0, 0], [5, 9], [9, 3]] }] },
  ];
  for (const g of good) {
    const svg = drawFigure(cleanFigure(g)!);
    if (!svg.startsWith('<svg') || /NaN|undefined|<script/.test(svg)) throw new Error(`${g.kind}: ${svg.slice(0, 200)}`);
  }
  for (const b of [null, 'x', {}, { kind: 'graph', functions: ['alert(1)'] }, { kind: 'triangle', a: 1, b: 1, c: 5 }, { kind: 'circuit', count: 9 }, { kind: 'ray', device: 'prism' },
    { kind: 'sketch', items: [{ t: 'line', x1: 0, y1: 0, x2: 500, y2: 0 }] }, { kind: 'sketch', items: [{ t: 'text', x: 1, y: 1, s: 'a' }] }, { kind: 'sketch', items: [{ t: 'blob' }] }]) {
    eq(cleanFigure(b), null, JSON.stringify(b));
  }
  eq((cleanFigure({ kind: 'ray', device: 'convex_lens', show: 'full' }) as { show: string }).show, 'object', 'answer not shown');
});
