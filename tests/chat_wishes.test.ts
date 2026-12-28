import { pagesNamed, wantsAnswers, wishFor } from "../src/lib/chatWishes.ts";
const eq = (a: unknown, b: unknown, m: string) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(m + ": got " + JSON.stringify(a)); };
Deno.test("a file with only 'read it' words, also misspelled, asks for nothing more", () => {
  for (const t of ["extract qustions", "read this", "pages 3 to 7", "give me all quetions from this pdf", ""]) eq(wishFor(t), "", t);
  eq(wishFor("pages 3 to 7, then write 5 similar").includes("write 5 similar"), true, "write");
  eq(wishFor("extract questions and fill answers") !== "", true, "answers");
  eq(wishFor("ఈ ప్రశ్నలు వివరించండి") !== "", true, "other languages");
  eq([pagesNamed("pages 3 to 5, 9"), pagesNamed("read")], [[3, 4, 5, 9], undefined], "pages");
});
Deno.test("asking for answers to the whole list", () => {
  for (const t of ["answer all questions", "Solve all", "fill the missing answers", "fill with answers", "please find answers for all the questions", "extract questions and fill answers", "give answers for remaining"]) eq(wantsAnswers(t), "all", t);
  eq(wantsAnswers("solve questions 5 to 8, 10"), [5, 6, 7, 8, 10], "range");
  eq(wantsAnswers("answer question 3"), [3], "one");
  for (const t of ["write 5 questions with answers", "explain the answer of question 2", "what is the answer to 3", "is the answer of 4 correct", "solve x^2 = 4", "make question 2 harder", "hello", "give me 5 questions with answers"]) eq(wantsAnswers(t), null, t);
});
