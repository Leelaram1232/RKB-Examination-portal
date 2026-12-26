import { chatPrompt, cleanChat, MAX_PER_REPLY, numbersNamed, shownWhole } from '../supabase/functions/_shared/chat.ts';

const eq = (a: unknown, b: unknown, m = '') => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m} expected ${JSON.stringify(b)} got ${JSON.stringify(a)}`);
};
const q = (over = {}) => ({ replaces: null, question_type: 'MCQ', question_text: 'What is the value of $1+1$?', options: ['1', '2', '3', '4'], answer: 'B', solution: 'Add', section: 'Maths', ...over });
const draft = Array.from({ length: 12 }, (_, i) => ({ n: i + 1, type: 'MCQ', text: `Waiting question ${i + 1} ${'x'.repeat(200)} END${i + 1}`, options: ['a', 'b', 'c', 'd'], answer: 'A' }));

Deno.test('question numbers in a message are understood', () => {
  eq(numbersNamed('Make question 5 harder'), [5]);
  eq(numbersNamed('change Q2, 4 and 6 please'), [2, 4, 6]);
  eq(numbersNamed('explain questions 3 to 5'), [3, 4, 5]);
  eq(numbersNamed('write 10 questions on 2 topics'), []);
});

Deno.test('a normal message gets an answer and no questions', () => {
  eq(cleanChat({ reply: 'Hello', questions: [], still_to_write: 7 }, {}), { reply: 'Hello', questions: [], dropped: 0, left: 0 });
  eq(cleanChat(null, {}).questions, []);
});

Deno.test('a long request is counted down, and incomplete questions are written again', () => {
  const first = cleanChat({ reply: 'Ok', questions: [q(), q({ answer: '' }), q()], still_to_write: 17 }, {});
  eq([first.questions.length, first.dropped, first.left], [2, 1, 18]);
  const next = cleanChat({ reply: '', questions: [q(), q()], still_to_write: 0 }, { left: 3 });
  eq([next.questions.length, next.left], [2, 1]);
  eq(cleanChat({ questions: [q(), q()] }, { left: 2 }).left, 0);
});

Deno.test('a change replaces the right question and keeps its option order', () => {
  for (let i = 0; i < 20; i++) {
    const r = cleanChat({ questions: [q({ replaces: 3 })] }, { draft, messages: [{ role: 'user', content: 'put question 3 right' }] });
    eq([r.questions[0].replaces, r.questions[0].options, r.questions[0].answer, r.left], [3, ['1', '2', '3', '4'], 'B', 0]);
  }
});

Deno.test('a question the AI saw only shortened is never overwritten', () => {
  const messages = [{ role: 'user' as const, content: 'make them all harder' }];
  const r = cleanChat({ reply: 'Done.', questions: [q({ replaces: 2 }), q({ replaces: 12 }), q({ replaces: 99 })] }, { draft, messages });
  eq([r.questions.map((x) => x.replaces), /Question 2, 99: not changed/.test(r.reply), r.left], [[12], true, 0]);
  eq(chatPrompt({ messages, draft }).user.includes('may change only these: 7, 8, 9, 10, 11, 12.'), true);
  eq(shownWhole(draft, 'questions 1 to 10'), [1, 2, 3, 4, 5, 6]);
  eq(shownWhole(draft.map((d) => (d.n === 4 ? { ...d, answer: '' } : d)), 'fill in the missing answers'), [4]);
  eq(shownWhole(draft.slice(0, 5), 'make them harder').length, 5);
});

Deno.test('the named question is sent whole, the others shortened, and pasted text is not cut', () => {
  const paste = `Change question 7. ${'y'.repeat(5000)} LASTWORD`;
  const { user, system } = chatPrompt({ messages: [{ role: 'user', content: paste }], draft });
  eq([/END7\n/.test(user), /END8/.test(user), user.includes('LASTWORD')], [true, false, true]);
  eq([system.includes('"kind":"circuit"'), system.includes(`At most ${MAX_PER_REPLY}`)], [false, true]);
  eq(chatPrompt({ messages: [{ role: 'user', content: 'with a diagram' }] }).system.includes('"kind":"circuit"'), true);
});
