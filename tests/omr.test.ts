import { assert, assertEquals, assertNotEquals } from 'jsr:@std/assert@1';
import { keyCircles, numberCircles, numberEntry, numbersIn, omrCircles, omrLayout, omrPrint, omrSvg, savedLetters, sheetNumber, typedNames } from '../src/lib/omr.ts';
import { paperSections, paperSet, SETS, type PaperQuestion } from '../src/lib/paper.ts';
import { EXAM_FORMATS, getFormat } from '../supabase/functions/_shared/examFormats.ts';
import { scoreExam } from '../supabase/functions/_shared/scoring.ts';

/** A full paper of an exam format. `turn` gives every question another answer. */
const paper = (format: string, turn = 0): PaperQuestion[] => {
  let i = 0;
  return getFormat(format)!.subjects.flatMap((s) => s.parts.flatMap((p) => Array.from({ length: p.count }, () => {
    const k = i++ + turn, one = 'ABCD'[k % 4], number = p.type === 'NUMERICAL';
    return {
      id: `q${i}`, question_text: `Question ${i}`, section_name: s.name, question_type: p.type, marks: p.marks, negative_marks: p.negative,
      option_a: number ? null : `a${i}`, option_b: number ? null : `b${i}`, option_c: number ? null : `c${i}`, option_d: number ? null : `d${i}`,
      correct_option: number || p.type === 'MULTI' ? null : one, correct_answer: number ? String(k * 7) : p.type === 'MULTI' ? ['A,C', 'B', 'A,B,D', 'C,D'][k % 4] : null,
    };
  })));
};

Deno.test('every circle is on the paper, none touches another', () => {
  const pages: Record<string, number> = {};
  for (const f of EXAM_FORMATS) {
    const list = paper(f.id), { layout: l } = omrPrint({ id: 'e', exam_format: f.id }, list, true, true);
    pages[f.id] = l.pages.length;
    const nos = l.pages.flatMap((p) => [...p.choice, ...p.digits].map((x) => x[0])).sort((a, b) => a - b);
    assertEquals(nos, list.map((_, i) => i + 1), f.id);
    l.pages.forEach((_, page) => {
      const all = omrCircles(l, page);
      assertEquals(new Set(all.map((c) => c.id)).size, all.length);
      for (const [i, a] of all.entries()) {
        assert(a.x - a.r > 18 && a.x + a.r < 192 && a.y - a.r > 36 && a.y + a.r < 285, `${f.id} ${a.id} ${a.x} ${a.y}`);
        for (const b of all.slice(i + 1)) assert(Math.hypot(a.x - b.x, a.y - b.y) > a.r + b.r + 0.5, `${f.id} ${a.id} ${b.id}`);
      }
    });
  }
  assertEquals([pages.neet, pages.jee_main, pages.ap_eapcet_eng, pages.jee_advanced_1], [1, 1, 1, 1]);
});

Deno.test('the sheet and its code say nothing about the answers', () => {
  for (const id of ['neet', 'jee_main', 'jee_advanced_2']) {
    const exam = { id: 'e', exam_format: id }, a = omrPrint(exam, paper(id), true, true), b = omrPrint(exam, paper(id, 1001), true, true);
    assertEquals([a.code, a.layout], [b.code, b.layout]);
    assertEquals(omrSvg(a.layout, 0), omrSvg(b.layout, 0));
    assertNotEquals(a.questions, b.questions);
  }
});

Deno.test('another question, order or mixing is another code; the same paper keeps it', () => {
  const exam = { id: 'e', exam_format: 'neet' }, list = paper('neet'), code = omrPrint(exam, list, true, true).code, other = (change: (l: PaperQuestion[]) => void) => { const l = structuredClone(list); change(l); return omrPrint(exam, l, true, true).code; };
  assert(/^[0-9A-HJKMNP-TV-Z]{7}$/.test(code), code);
  assertEquals(other(() => {}), code);
  const codes = [other((l) => { l[3].question_text += '?'; }), other((l) => { l[3].option_b = 'new'; }), other((l) => { [l[3], l[4]] = [l[4], l[3]]; }), other((l) => { l.pop(); }), other((l) => { l[0].marks = 3; }), omrPrint(exam, list, false, true).code, omrPrint(exam, list, false, false).code, omrPrint({ ...exam, id: 'f' }, list, true, true).code, code];
  assertEquals(new Set(codes).size, codes.length);
});

Deno.test('the same student gets the same marks with every set, from the letters on the sheet', () => {
  const list = paper('jee_advanced_1'), print = omrPrint({ id: 'e', exam_format: 'jee_advanced_1' }, list, true, true), byId = new Map(print.questions.map((q) => [q.id, q]));
  let moved = 0;
  for (const set of SETS) {
    const printed = paperSections(paperSet(list, set, true, 'e')).flatMap((s) => s.questions), full = keyCircles(print.layout, printed, set);
    assertEquals(printed.map((q) => q.id), print.sets[set].map(([id]) => id));
    const answers = print.sets[set].map(([id, order], i) => {
      const no = i + 1, q = byId.get(id)!;
      if (q.type === 'NUMERICAL') return { question_id: id, text_answer: [0, 1, 2, 3, 4].map((c) => '-.0123456789'.split('').find((d) => full.has(`${no}:${c}:${d}`)) ?? '').join('') };
      const filled = SETS.filter((s) => full.has(`${no}:${s}`)).join(''), saved = savedLetters(order, filled);
      if (saved !== filled) moved++;
      return q.type === 'MULTI' ? { question_id: id, text_answer: saved.split('').join(',') } : { question_id: id, selected_option: saved };
    });
    assertEquals(scoreExam({ negative_marking: true }, list, answers).correct_count, list.length, set);
  }
  assert(moved > 40, `${moved}`);
});

Deno.test('number answers that fit into the circles', () => {
  assertEquals([['5', 4], ['1250', 4], ['-12', 4], ['2.49 to 2.51', 4], ['0.25', 4], ['0.125', 4], ['12.35', 4], ['12.35', 5], ['12345', 4], ['$42$', 4], ['2 or 3', 4], [null, 4], ['abc', 4]].map(([a, d]) => numberEntry(a as string | null, d as number)),
    ['5', '1250', '-12', '2.5', '0.25', null, null, '12.35', null, '42', '2', null, null]);
  assert(omrLayout(paper('jee_main'), 4).pages[0].digits.length === 15);
});

Deno.test('every number answer uses circles that are on the sheet', () => {
  for (const digits of [4, 5]) {
    const l = omrLayout(paper('jee_main'), digits), no = l.pages[0].digits[0][0], there = new Set(omrCircles(l, 0).map((c) => c.id));
    for (const a of ['0', '7', '-3', '-0.25', '0.5', '.5', '0.125', '-0.5 to -0.4', '3.14', '10.75', '-12.5', '999', '1000', '99999', '0.001']) {
      const text = numberEntry(a, digits);
      if (text) assert(text.length <= digits && numberCircles(no, text).every((id) => there.has(id)), `${a} ${text}`);
    }
  }
  assertEquals([numberEntry('-0.25', 4), numberEntry('.5', 4)], ['-.25', '0.5']);
});

Deno.test('sheets with and without set circles are never the same print', () => {
  const exam = { id: 'e', exam_format: 'neet' }, on = omrPrint(exam, paper('neet'), false, true), off = omrPrint(exam, paper('neet'), false, false);
  assertNotEquals(on.code, off.code);
  assertEquals([on, off].map((p) => omrCircles(p.layout, 0).filter((c) => c.id.startsWith('s:')).length), [4, 0]);
  assert(/Paper set/.test(omrSvg(on.layout, 0)) && !/Paper set/.test(omrSvg(off.layout, 0)));
});

Deno.test('numbers of the students', () => {
  assertEquals(['NEET-050127-KQ-0042', 'RKB7', 'X-12345', 'ABC', null].map(sheetNumber), ['0042', '0007', null, null, null]);
  const few = numbersIn('3, 10-12; 20 - 21')!;
  assertEquals([1, 3, 9, 10, 12, 13, 20, 21, 22].filter(few), [3, 10, 12, 20, 21]);
  assert(numbersIn('')!(5) && numbersIn('5 to 9') === null && numbersIn('ravi') === null);
});

Deno.test('typed names', () => {
  assertEquals(typedNames('Ravi Teja, 0101\r\n\n  Sai Kiran \nRao, K. V.\nLakshmi,NEET-1-0007\nరవి; 12\nAnil,'), [
    { name: 'Ravi Teja', number: '0101' }, { name: 'Sai Kiran', number: '' }, { name: 'Rao, K. V.', number: '' }, { name: 'Lakshmi', number: 'NEET-1-0007' }, { name: 'రవి', number: '12' }, { name: 'Anil', number: '' },
  ]);
});
