import { assert, assertEquals } from 'jsr:@std/assert@1';
import { fileOptions, forTeachers, mixOptions, omrPlan, paginate, paperFiles, paperSet, paperSections, printedAnswer, readOptions, textLines, twoLists, writeOptions, type Block } from '../src/lib/paper.ts';

const q = (x: object) => ({ id: 'q', question_text: 't', section_name: 'Physics', marks: 4, option_a: 'a', option_b: 'b', option_c: 'c', option_d: 'd', ...x });

Deno.test('answers are off unless they were asked for', () => {
  const none = readOptions(new URLSearchParams(''));
  assert(!forTeachers(none) && none.columns === 2);
  const all = { key: true, answers: false, solutions: true, columns: 1 as const, wide: true, large: true, rough: true, notes: false, second: true, sets: ['A' as const, 'C' as const], mix: true, omr: true, who: 'pick' as const, picked: ['r1', 'r2'], names: 'Ravi, 0042\nSai', spare: 7 };
  assertEquals(readOptions(new URLSearchParams(writeOptions(all))), all);
  assertEquals(readOptions(new URLSearchParams(writeOptions(none))), none);
});

Deno.test('every file on its own, and the question paper never has answers', () => {
  const none = readOptions(new URLSearchParams('')), all = { ...none, key: true, answers: true, solutions: true, rough: true, omr: true };
  assertEquals(paperFiles(none), ['paper', 'solutions', 'key']);
  assertEquals(paperFiles({ ...none, solutions: true })[0], 'solutions');
  assertEquals(paperFiles(all), ['copy', 'paper', 'solutions', 'key', 'omr', 'omrkey']);
  assert(!forTeachers(fileOptions(all, 'paper')) && !forTeachers(fileOptions(all, 'omr')));
  assertEquals(fileOptions(all, 'copy'), all);
  assertEquals(fileOptions(none, 'solutions'), { ...none, answers: true, solutions: true });
});

Deno.test('subjects stay together and are numbered in one row', () => {
  const s = paperSections([q({ id: '1' }), q({ id: '2', section_name: 'Chemistry' }), q({ id: '3' }), q({ id: '4', section_name: null })]);
  assertEquals(s.map((x) => [x.name, x.from, x.to, x.marks]), [['Physics', 1, 2, 8], ['Chemistry', 3, 3, 4], ['Questions', 4, 4, 4]]);
  assertEquals(s[0].questions.map((x) => [x.id, x.no]), [['1', 1], ['3', 2]]);
});

Deno.test('the printed answer follows the marking rules', () => {
  assertEquals(printedAnswer(q({ correct_option: 'B' })), 'B');
  assertEquals(printedAnswer(q({ question_type: 'MULTI', correct_answer: 'c,a' })), 'A, C');
  assertEquals(printedAnswer(q({ question_type: 'NUMERICAL', correct_answer: '2.4 to 2.6', correct_option: 'A' })), '2.4 to 2.6');
  assertEquals(printedAnswer(q({ correct_option: ' ' })), null);
});

Deno.test('lines: lists stay, a line cut by the old page is joined, formulas are whole', () => {
  assertEquals(textLines('Consider:\r\n(A) one\n(B) two'), ['Consider:', '(A) one', '(B) two']);
  assertEquals(textLines('A block of mass two kilograms slides down a smooth inclined\nplane of angle 30 degrees'), ['A block of mass two kilograms slides down a smooth inclined plane of angle 30 degrees']);
  assertEquals(textLines('Find $a\n+b$ now'), ['Find $a +b$ now']);
  assertEquals(textLines('The value of $$x^2\n+1$$ is'), ['The value of', '$$x^2 +1$$', 'is']);
  const long = Array.from({ length: 40 }, (_, i) => `Sentence ${i} has $x_{${i}}. y$ and some more words in it.`).join(' ');
  const cut = textLines(long);
  assert(cut.length > 1 && cut.every((l) => (l.match(/\$/g) ?? []).length % 2 === 0));
  assertEquals(cut.join(' '), long);
});

Deno.test('two lists side by side', () => {
  const t = twoLists(['Match:', 'List-I', '(P) force', '(Q) work', 'List-II', '(1) joule', '(2) newton', 'Choose the correct one.'])!;
  assertEquals([t.before, t.left.length, t.right.length, t.after], [['Match:'], 3, 3, ['Choose the correct one.']]);
  assertEquals(twoLists(['A list of things', 'x']), null);
});

const sizes = (pages: string[][][], blocks: Block[]) => pages.map((p) => p.map((c) => c.reduce((n, id) => n + blocks.find((b) => b.id === id)!.h, 0)));

Deno.test('pages: nothing lost, nothing too tall, questions whole, headings with their question', () => {
  for (let seed = 1; seed < 300; seed++) {
    let r = seed; const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647;
    const blocks: Block[] = [];
    for (let i = 0; i < 40; i++) {
      if (rnd() < 0.15) blocks.push({ id: `h${i}`, h: 30, withNext: true });
      const parts = 1 + Math.floor(rnd() * 3);
      for (let k = 0; k < parts; k++) blocks.push({ id: `q${i}.${k}`, h: 10 + rnd() * 240, group: `q${i}` });
    }
    const columns = 1 + (seed % 2), first = 200 + rnd() * 700, pages = paginate(blocks, { columns, height: 900, first });
    assertEquals(pages.flat(2), blocks.map((b) => b.id));
    sizes(pages, blocks).forEach((p, i) => p.forEach((h) => assert(h <= (i ? 900 : first) + 0.5 , `seed ${seed} page ${i}: ${h}`)));
    const at = new Map(pages.flatMap((p, i) => p.flatMap((c, j) => c.map((id) => [id, `${i}.${j}`] as const))));
    blocks.forEach((b, i) => { if (blocks[i + 1] && (b.withNext || b.group === blocks[i + 1].group)) assertEquals(at.get(b.id), at.get(blocks[i + 1].id), `seed ${seed} ${b.id}`); });
  }
});

Deno.test('a question longer than a column goes on in the next one', () => {
  const blocks = Array.from({ length: 5 }, (_, i) => ({ id: `p${i}`, h: 300, group: 'q' }));
  const pages = paginate(blocks, { columns: 2, height: 700 });
  assertEquals(pages.flat(2).length, 5);
  assert(sizes(pages, blocks).flat().every((h) => h <= 700));
});

const many = Array.from({ length: 60 }, (_, i) => q({
  id: `q${i}`, section_name: ['Physics', 'Chemistry', 'Maths'][Math.floor(i / 20)], question_type: i % 20 > 14 ? 'NUMERICAL' : i % 20 > 11 ? 'MULTI' : 'MCQ',
  option_a: `right${i}`, option_b: 'w1', option_c: `also${i}`, option_d: 'w2', correct_option: i % 20 > 11 ? null : 'A', correct_answer: i % 20 > 14 ? '7' : i % 20 > 11 ? 'A,C' : null, pictures: { A: `pa${i}` },
}));

Deno.test('sets: every question once, the same kind at each number, all different, the same every time', () => {
  const sets = (['A', 'B', 'C', 'D'] as const).map((s) => paperSet(many, s, true, 'exam'));
  assertEquals(sets[0], many);
  assertEquals(new Set(sets.map((s) => s.map((x) => x.id).join())).size, 4);
  for (const s of sets) {
    assertEquals(s.map((x) => x.id).sort(), many.map((x) => x.id).sort());
    s.forEach((x, i) => assertEquals([x.section_name, x.question_type], [many[i].section_name, many[i].question_type]));
  }
  assertEquals(paperSet(many, 'C', true, 'exam'), sets[2]);
  const two = many.slice(0, 2);
  assert(paperSet(two, 'B', false, 'x')[0].id === 'q1', 'two questions change places in set B');
});

Deno.test('mixed options: the answer goes with its option, and so do pictures', () => {
  let moved = 0;
  for (const s of ['B', 'C', 'D'] as const) for (const x of paperSet(many, s, true, 'exam')) {
    if (x.question_type === 'NUMERICAL') { assertEquals(printedAnswer(x), '7'); continue; }
    const n = x.id.slice(1), at = (k: string) => (x as unknown as Record<string, string>)[`option_${k.toLowerCase()}`], key = printedAnswer(x)!.split(', ');
    assertEquals(key.map(at).sort(), x.question_type === 'MULTI' ? [`also${n}`, `right${n}`] : [`right${n}`]);
    const withPicture = Object.entries(x.pictures);
    assertEquals([withPicture.length, at(withPicture[0][0]), withPicture[0][1]], [1, `right${n}`, `pa${n}`]);
    if (key[0] !== 'A') moved++;
  }
  assert(moved > 60);
});

Deno.test('options that speak about other options stay where they are', () => {
  for (const d of ['None of these', 'Both A and B', 'All of the above', '(A) and (C)', 'A is true but R is false', 'Statement I is false']) {
    const x = q({ option_d: d, correct_option: 'D' });
    for (const s of ['1', '2', '3']) assertEquals(mixOptions(x, s), x, d);
  }
  const odd = q({ correct_option: 'first' });
  assertEquals(mixOptions(odd, '1'), odd);
});

Deno.test('OMR: one page for 160 and 200 questions, nothing lost, a title is never last', () => {
  for (const n of [1, 5, 75, 90, 160, 200, 430]) {
    const list = Array.from({ length: n }, (_, i) => q({ id: `${i}`, section_name: `S${Math.floor(i / (n / 3))}` })), plan = omrPlan(paperSections(list), 196);
    assertEquals(plan.pages.flat(2).filter((r) => r.no).map((r) => r.no), list.map((_, i) => i + 1));
    assert(plan.pages.every((p) => p.length <= plan.columns && p.every((c) => c.length * plan.row <= 196.01 && !c[c.length - 1].title)), `${n}`);
    if (n <= 180) assertEquals(plan.pages.length, 1, `${n}`);
  }
});
