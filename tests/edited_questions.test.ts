// deno-lint-ignore-file no-explicit-any
import { changed, copies, isEdit, likeness, placesFor } from "../src/lib/editedQuestions.ts";
const eq = (a: unknown, b: unknown, m: string) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(m + ": got " + JSON.stringify(a)); };
const q = (text: string, o = ["1", "2", "3", "4"], more = {}): any => ({ questionText: text, optionA: o[0], optionB: o[1], optionC: o[2], optionD: o[3], said: null, correctOption: "", isValid: false, ...more });
const list = [q("Let the circles $|z|=r$ and $|z-3-4i|=5$ touch. The maximum distance is"), q("If the system of equations has infinitely many solutions the point lies on the line"), q("A block of mass 5 kg slides down a rough plane of angle 30 degrees")];
Deno.test("edits without a number from the AI go to the right place", () => {
  eq(placesFor([q("If the system of equations has infinitely many solutions, then the point lies on which line?")], list, "make question 2 clearer"), [1], "alike");
  eq(placesFor([q("A cart is pulled by a horse with a constant force")], list, "change question 3 completely"), [2], "by the number named");
  eq(placesFor([q("Something else")], list, "correct it"), ["unclear"], "no copy is added");
  eq(placesFor([q("x", undefined, { said: 1 }), q("y")], list, "change question 1 and 3"), [0, 2], "the rest of the numbers");
});
Deno.test("new questions are still added", () => {
  for (const t of ["write 5 similar questions", "5 questions on optics", "give me 3 more", "make 2 mcqs like question 3"]) eq(placesFor([q("A block of mass 8 kg slides down a rough plane of angle 60 degrees")], list, t), ["new"], t);
  eq([isEdit("make question 2 harder"), isEdit("solve them"), isEdit("add 3 questions"), isEdit("5th question is wrong")], [true, true, false, true], "isEdit");
  eq(likeness("", "a"), 0, "empty");
});
Deno.test("a change keeps the pictures and the order of the options", () => {
  const old = q("t", ["1", "2", "3", "4"], { from: "a.pdf", imageUrl: "pic", optionAImage: "pa", questionNumber: 7 });
  const c = changed(old, q("t2", ["4", "3", "2", "1"], { correctOption: "A", imageUrl: null, figureFailed: true }));
  eq([c.optionA, c.correctOption, c.imageUrl, c.optionAImage, c.from, c.figureFailed, c.questionText], ["1", "D", "pic", "pa", "a.pdf", false, "t2"], "kept");
  eq(changed(old, q("t", ["4", "3", "2", "1"], { questionType: "MULTI", correctAnswer: "A,B" })).correctAnswer, "C,D", "several");
  eq(changed(old, q("t", ["9", "3", "2", "1"], { correctOption: "A" })).optionA, "9", "new options stay as sent");
});
Deno.test("copies in the list are found, different ones are not", () => {
  const twin = q(list[1].questionText, undefined, { isValid: true });
  eq(copies([...list, twin, q("A block of mass 8 kg slides down a rough plane of angle 60 degrees")]), [{ keep: 1, copy: 3, all: [3] }], "one pair");
  eq(copies([q("Match the columns", ["a", "b", "c", "d"]), q("Match the columns", ["e", "f", "g", "h"])]), [], "same words, other options");
});
