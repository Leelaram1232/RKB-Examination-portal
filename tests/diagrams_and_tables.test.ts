import { cleanTable, hasTable, joinParts, putTable, splitTables, tableText, withoutTables } from '../supabase/functions/_shared/tables.ts';
import { cleanGenerated, drawPrompt, solveInput, writePrompt } from '../supabase/functions/_shared/questionGen.ts';
import { chatPrompt } from '../supabase/functions/_shared/chat.ts';
import { cleanFigure, drawFigure } from '../src/lib/figures/index.ts';
import { autoFigure } from '../src/lib/figures/auto.ts';
import { imagePrompt } from '../src/lib/figures/imagePrompt.ts';
import { shareOut } from '../src/lib/extras.ts';
import { forTeachers, isTable, namesOption, readOptions, textLines, writeOptions } from '../src/lib/paper.ts';

const eq = (a: unknown, b: unknown, m = '') => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m} expected ${JSON.stringify(b)} got ${JSON.stringify(a)}`);
};
const T = '| t (s) | $|v|$ |\n|---|---|\n| 1 | 5 |\n| 2 | 10 |';

Deno.test('tables are found in the text and go back the same', () => {
  const text = `The table shows a motion.\n${T}\nFind the acceleration.`;
  const parts = splitTables(text);
  eq(parts.map((p) => p.table ?? p.text), ['The table shows a motion.', [['t (s)', '$|v|$'], ['1', '5'], ['2', '10']], 'Find the acceleration.']);
  eq(joinParts(parts), text);
  eq(withoutTables(text), 'The table shows a motion. [table] Find the acceleration.');
  eq(splitTables(tableText([['a|b', 'c'], ['', '$x|y$']]))[0].table, [['a|b', 'c'], ['', '$x|y$']], 'a | in a cell');
  eq(splitTables(tableText([['Cost ($)', 'n'], ['5', '6']]))[0].table, [['Cost ($)', 'n'], ['5', '6']], 'one $ sign');
  eq(splitTables(`${T}\r\n`.replace(/\n/g, '\r\n')).filter((p) => p.table).length, 1, 'Windows lines');
});
Deno.test('text that only has a | is not a table', () => {
  for (const s of ['Find $|x|$ if |x| = 2', '|a| < |b|', '| one line |', '|x|\n|y|', '']) eq([hasTable(s), splitTables(s)], [false, [{ text: s }]], s);
});
Deno.test('a table of the AI is put in its place, a broken one refused', () => {
  const table = cleanTable({ columns: ['x', 'y'], rows: [[1, 2], [3, 4]] })!;
  eq(putTable('See this. [TABLE] What is y?', table), 'See this.\n| x | y |\n|---|---|\n| 1 | 2 |\n| 3 | 4 |\nWhat is y?');
  eq(putTable('What is y?', table).startsWith('What is y?\n| x'), true);
  eq(putTable('See [TABLE] this', null), 'See\nthis');
  eq(putTable(`Q\n${T}`, table), `Q\n${T}`, 'never two');
  for (const b of [null, {}, { columns: ['a'], rows: [['1']] }, { columns: ['a', 'b'], rows: [] }, { columns: ['a', 'b'], rows: [['1']] }, { columns: ['a', 'b'], rows: [['', '']] }]) eq(cleanTable(b), null, JSON.stringify(b));
});
Deno.test('a question without the diagram or table it was asked for is thrown away', () => {
  const q = (more = {}) => ({ question_text: 'What is the acceleration of the block?', options: ['1', '2', '3', '4'], answer: 'B', solution: 's', figure: null, ...more });
  const n = (extra: 'diagram' | 'table' | undefined, more = {}) => cleanGenerated({ questions: [q(more)] }, 'MCQ', Math.random, extra).questions.length;
  eq([n('table'), n('table', { table: { columns: ['a', 'b'], rows: [['1', '2']] } }), n('diagram'), n('diagram', { figure: { kind: 'pie' } }), n('diagram', { picture: 'A heart with four chambers' }), n(undefined)], [0, 1, 0, 1, 1, 1]);
});
Deno.test('prompts ask for the right thing', () => {
  const p = (extra?: 'diagram' | 'table') => writePrompt({ subject: 'Physics', type: 'MCQ', count: 2, diagrams: 'none', extra }).system;
  eq([p().includes('"kind":"plot"'), p('diagram').includes('Every question needs a figure'), p('table').includes('[TABLE]'), p('table').includes('"kind":"plot"')], [false, true, true, false]);
  const chat = (content: string) => chatPrompt({ messages: [{ role: 'user', content }] }).system;
  eq([chat('10 questions, 3 with diagrams and 2 with tables').includes('[TABLE]'), chat('10 questions on optics').includes('[TABLE]'), chat('10 questions with graphs').includes('"kind":"plot"')], [true, false, true]);
  eq(/SECRET/.test(solveInput([{ question_text: 'Q', solution: 'SECRET' }]) + drawPrompt({ question_text: 'Q', solution: 'SECRET', answer: 'SECRET' }, '').user), false);
});
Deno.test('the wanted numbers are shared out exactly', () => {
  const parts = [{ subject: 'M', type: 'MCQ' as const, marks: 4, count: 20 }, { subject: 'P', type: 'MATCH_COLUMN' as const, marks: 4, count: 4 }, { subject: 'C', type: 'NUMERICAL' as const, marks: 4, count: 5 }];
  const count = (list: ReturnType<typeof shareOut>, extra?: string) => list.filter((p) => p.extra === extra).reduce((n, p) => n + p.count, 0);
  for (const [d, t] of [[0, 0], [5, 3], [25, 0], [27, 4], [60, 60]]) {
    const out = shareOut(parts, d, t), diagrams = Math.min(29, d);
    eq([count(out, 'diagram'), count(out, 'table'), out.reduce((n, p) => n + p.count, 0)], [diagrams, Math.min(29 - diagrams, t), 29], `${d}/${t}`);
  }
  eq(shareOut(parts, 5, 0).filter((p) => p.extra).map((p) => [p.subject, p.count]), [['M', 4], ['C', 1]]);
});
Deno.test('new diagrams: good ones are drawn, bad ones refused', () => {
  for (const g of GOOD) {
    const svg = drawFigure(cleanFigure(g)!);
    if (!svg.startsWith('<svg') || /NaN|undefined|Infinity|<script/.test(svg)) throw new Error(`${g.kind}: ${svg.slice(0, 300)}`);
  }
  for (const b of [{ kind: 'plot', points: [[0, 0]] }, { kind: 'plot', points: [[0, 0], [0, 5]] }, { kind: 'plot', lines: [{ points: [[0, 0], [1, 'x']] }] }, { kind: 'bar', labels: ['a'], values: [1, 2] }, { kind: 'pie', labels: ['a', 'b'], values: [0, 0] }, { kind: 'pie', labels: ['a', 'b'], values: [3, -1] }, { kind: 'incline', angle: 90 }, { kind: 'pulley', left: '2 kg' }]) eq(cleanFigure(b), null, JSON.stringify(b));
});
Deno.test('a forgotten diagram is drawn from the question only when it is sure', () => {
  eq(autoFigure('An object is placed at 2F in front of a convex lens as shown in the figure.')?.kind, 'ray');
  eq(autoFigure('The graph of $y = x^2 - 4$ is shown. How many roots are there?')?.kind, 'graph');
  for (const s of ['The figure shows a human heart. Name part A.', 'In the figure, a block rests on a wedge.', 'In a triangle with sides 6 cm, 8 cm and 10 cm, find the hypotenuse']) eq(autoFigure(s), null, s);
});
Deno.test('the image prompt has the labels, no LaTeX and never the answer', () => {
  const p = imagePrompt('Identify the part labelled $A$ in the nephron.', 'A nephron with parts A, B, C and D, radius $\\frac{r}{2}$ and $30^\\circ$', ['Loop', 'Duct']);
  eq([/biology diagram/.test(p), p.includes('30°'), /[\\$]/.test(p), /Do NOT write the names/.test(p), p.includes('(A) Loop')], [true, true, false, true, true]);
});
Deno.test('solutions on the paper', () => {
  const o = readOptions(new URLSearchParams('solutions=1'));
  eq([o.solutions, forTeachers(o), readOptions(new URLSearchParams(writeOptions(o))).solutions, readOptions(new URLSearchParams()).solutions], [true, true, true, false]);
  const lines = textLines(`Read the table\n${T}\nand find a.`);
  eq([lines.length, lines.map(isTable)], [3, [false, true, false]]);
  eq(['Hence option B is right', 'So (C) holds', 'The answer is D'].map(namesOption), [true, true, true]);
  eq(['The current is 2 A in B', 'Point A moves', 'So $x = (A)$'].map(namesOption), [false, false, false]);
});

export const GOOD = [
  { kind: 'plot', lines: [{ points: [[0, 0], [4, 20], [10, 20], [14, 0]], names: ['O', 'A', 'B', 'C'] }], xLabel: 't (s)', yLabel: 'v (m/s)', guides: true },
  { kind: 'plot', lines: [{ points: [[1, 4], [3, 4], [3, 1], [1, 1]], names: ['A', 'B', 'C', 'D'] }], xLabel: 'V (L)', yLabel: 'P (atm)', closed: true, arrows: true },
  { kind: 'plot', lines: [{ points: [[0, 0], [1, 3], [2, 4], [3, 4.4]], curved: true, label: 'T1' }, { points: [[0, 0], [1, 2], [2, 2.7], [3, 3]], curved: true, dash: true, label: 'T2' }], xLabel: 'V', yLabel: 'I', numbers: false },
  { kind: 'plot', lines: [{ points: [[0, 10], [5, -10], [10, 0]], names: ['A', 'B', ''] }], xLabel: 't (s)', yLabel: 'v (m/s)' },
  { kind: 'plot', points: [[300, 101], [310, 104], [330, 110]], xLabel: 'T (K)', yLabel: 'P (kPa)' },
  { kind: 'bar', labels: ['2019', '2020', '2021', '2022'], values: [12, 18, 7, 25], xLabel: 'Year', yLabel: 'Students (hundreds)', showValues: true },
  { kind: 'bar', labels: ['Mathematics', 'Physics', 'Physical education', 'Chemistry', 'Botany <b>'], values: [0.4, 0.8, 0.15, 0.6, 0.3], yLabel: 'Share' },
  { kind: 'pie', labels: ['Rent', 'Food', 'Travel', 'Books', 'Other'], values: [40, 30, 15, 12, 3], show: 'percent' },
  { kind: 'pie', labels: ['Yes', 'No'], values: [90, 270], show: 'degrees' },
  { kind: 'incline', angle: 30, mass: '2 kg', force: 'up', forceLabel: 'F', rough: true }, { kind: 'incline', angle: 37, mass: '4 kg', hanging: '3 kg' },
  { kind: 'incline', angle: 60, angleLabel: 'θ', mass: 'm', force: 'horizontal' }, { kind: 'incline', angle: 12, mass: '10 kg', force: 'down' },
  { kind: 'pulley', left: '4 kg', right: '6 kg' }, { kind: 'pulley', type: 'table', left: '5 kg', right: '2 kg', rough: true },
];
