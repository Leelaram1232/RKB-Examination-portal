import { mergePages } from "../src/lib/pdfOcr.ts";
const eq = (a: unknown, b: unknown, m: string) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(m + ": got " + JSON.stringify(a)); console.log("PASS", m); };
const q = (o: any) => ({ question_text: "", question_type: "MCQ", options: {}, correct_option: null, correct_answer: null, section_name: null, diagram_box: null, option_boxes: {}, confidence: 0.9, continues_from_previous_page: false, image_url: null, option_images: {}, ...o });
const out = mergePages([
  { page: 2, model: "m", answer_key: [], questions: [
    q({ question_number: 0, question_text: "continued text", continues_from_previous_page: true, options: { C: "c", D: "d" } }),
    q({ question_number: 3, question_text: "Find x", question_type: "NUMERICAL" }) ] },
  { page: 1, model: "m", answer_key: [], questions: [
    q({ question_number: 1, question_text: "Q1", options: { A: "a", B: "b", C: "c", D: "d" }, image_url: "u1" }),
    q({ question_number: 2, question_text: "Q2 start", options: { A: "a", B: "b" } }) ] },
  { page: 3, model: "m", questions: [], answer_key: [ { question_number: 1, answer: "(2)" }, { question_number: 2, answer: "c" }, { question_number: 3, answer: "4.5" } ] },
]);
eq(out.map(x => x.question_number), [1, 2, 3], "ordered, orphan merged not duplicated");
eq(out[1].question_text, "Q2 start\ncontinued text", "continuation appended across pages");
eq([out[1].option_c, out[1].option_d], ["c", "d"], "options completed from next page");
eq(out[0].correct_option, "B", "answer key (2) -> B");
eq(out[1].correct_option, "C", "answer key c -> C");
eq(out[2].correct_answer, "4.5", "numerical answer from key");
eq([out[0].has_image, out[0].confidence_score], [true, 0.9], "image flag + confidence");
const noAns = mergePages([{ page: 1, model: "m", answer_key: [], questions: [q({ question_number: 5, question_text: "x", options: { A: "a" }, correct_option: "A" })] }]);
eq(noAns[0].confidence_score, 0.54, "missing options lower confidence (0.9*0.6)");
