import { repeatGroups, repeatsOf, type Compared } from '../src/lib/repeats.ts';
const eq = (a: unknown, b: unknown, m = '') => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m} expected ${JSON.stringify(b)} got ${JSON.stringify(a)}`); };
const q = (text: string, options: string[] = [], x: Partial<Compared> = {}): Compared => ({ text, options, ...x });

Deno.test('the same question, whatever the spaces, LaTeX and order of options', () => {
  const a = q('A block of mass $2\\,\\text{kg}$ slides down a smooth plane of angle $30^\\circ$. Its acceleration is', ['5', '10', '2', '8']);
  eq(repeatsOf([q('A block of mass 2 kg slides down a  smooth plane of angle $30^{\\circ}$. Its acceleration is', ['10', '5', '8', '2'])], [q('something else'), a]), [{ at: 1, kind: 'same' }]);
  eq(repeatsOf([q('A block of mass 5 kg slides down a smooth plane of angle $45^\\circ$. Its acceleration is', ['7', '1', '3', '4'])], [a]), [{ at: 0, kind: 'near' }]);
});
Deno.test('no false alarm', () => {
  eq(repeatsOf([
    q('Which of the following is correct?', ['Iron rusts', 'Gold rusts', 'Zinc rusts', 'Tin rusts']),
    q('The pH of 0.1 M HCl is', ['1', '2', '3', '4']),
    q('Find the current in the circuit', [], { picture: true }),
    q('Find the molar mass of calcium carbonate in grams'),
    q('The bond order of $O_2$ is', ['1', '2', '3', '4']),
  ], [
    q('Which of the following is correct?', ['Frogs fly', 'Cats bark', 'Dogs meow', 'Birds swim']),
    q('The pH of 0.001 M NaOH is', ['11', '3', '7', '9']),
    q('Find the current in the circuit', [], { picture: true }),
    q('Find the molar mass of calcium in grams'),
    q('The magnetic moment of $O_2$ is', ['1', '2', '3', '4']),
  ]), [null, null, null, null, null]);
});
Deno.test('groups', () => {
  const g = repeatGroups([q('The unit of force is', ['N', 'J', 'W', 'Pa']), q('Other thing'), q('The unit of force is', ['J', 'N', 'W', 'Pa']), q('The unit of force is', ['N', 'J', 'W', 'Hz'])]);
  eq(g, [{ first: 0, others: [{ at: 2, kind: 'same' }, { at: 3, kind: 'near' }] }]);
});
Deno.test('a sign, an order or a "not" makes another question', () => {
  const kind = (a: Compared, b: Compared) => repeatsOf([a], [b])[0]?.kind ?? null;
  const o = ['Iron rusts', 'Gold rusts', 'Zinc rusts', 'Tin rusts'];
  for (const [a, b] of [
    [q('Find the roots of $x^2-3x+2=0$'), q('Find the roots of $x^2+3x+2=0$')],
    [q('Find the least value of $x^2+2x+3$'), q('Find the least value of $x^2+3x+2$')],
    [q('Which of the following is correct?', o), q('Which of the following is not correct?', o)],
    [q('Which graph is right?', [], { type: 'MCQ' }), q('Which graph is right?', [], { type: 'MCQ' })],
  ]) if (kind(a, b) === 'same') throw new Error(a.text);
  eq(kind(q('Find $x^{2}$ in $2\\,\\text{kg}$.', [], { type: 'NUMERICAL' }), q('Find $x^2$ in 2 kg', [], { type: 'NUMERICAL' })), 'same');
});
