import { assert, assertEquals } from 'jsr:@std/assert@1';
import { forTeachers, paginate, paperSections, printedAnswer, readOptions, textLines, twoLists, writeOptions, type Block } from '../src/lib/paper.ts';

const q = (x: object) => ({ id: 'q', question_text: 't', section_name: 'Physics', marks: 4, option_a: 'a', option_b: 'b', option_c: 'c', option_d: 'd', ...x });

Deno.test('answers are off unless they were asked for', () => {
  const none = readOptions(new URLSearchParams(''));
  assert(!forTeachers(none) && none.columns === 2);
  const all = { key: true, answers: false, columns: 1 as const, large: true, rough: true, notes: false, second: true };
  assertEquals(readOptions(new URLSearchParams(writeOptions(all))), all);
  assertEquals(readOptions(new URLSearchParams(writeOptions(none))), none);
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
