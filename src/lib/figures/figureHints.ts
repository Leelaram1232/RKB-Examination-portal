/**
 * Reads a question's "needs a diagram" note (and its text) to help the Draw-a-figure tool:
 *  - notDrawable: the figure is a circuit, ray diagram, apparatus, map or biology drawing, which the
 *    maths figure tool cannot make, so the teacher should add a picture instead.
 *  - guessFigure: the figure kind and the numbers to start from (sides 6, 8, 10; y = 2x + 1; ...).
 */
export { notDrawable } from "./diagramKind.ts";
import { compileExpr, triangleValid, type CircleSpec, type GraphSpec, type NumberLineSpec, type RectSpec, type TriangleSpec } from "./figures.ts";

export type FigureGuess =
  | { kind: "graph"; patch: Partial<GraphSpec> }
  | { kind: "triangle"; patch: Partial<TriangleSpec> }
  | { kind: "circle"; patch: Partial<CircleSpec> }
  | { kind: "rectangle"; patch: Partial<RectSpec> }
  | { kind: "numberline"; patch: Partial<NumberLineSpec> };

const NUM = String.raw`-?\d+(?:\.\d+)?`;
const UNIT = /\b(cm|mm|km|m|units?)\b/i;

/** Cleans maths written for the paper ($y = x^2$, \frac{1}{2}) into what the expression reader takes. */
function plain(text: string): string {
  return text
    .replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, "($1)/($2)")
    .replace(/\\(cdot|times)/g, "*")
    .replace(/\\sqrt\{([^{}]+)\}/g, "sqrt($1)")
    .replace(/[$\\{}]/g, " ")
    .replace(/[−–]/g, "-");
}

function guessGraph(s: string): FigureGuess | null {
  const fns: string[] = [];
  // One piece per "y =", so "y = x^2 - 4 and y = x + 2" gives two curves.
  for (const piece of s.split(/(?=\by\s*=)/i)) {
    if (fns.length >= 3) break;
    const m = piece.match(/^y\s*=\s*([^,;:\]\n]+)/i);
    if (!m) continue;
    // Stop at the first plain word that is not part of the maths ("and", "from", "for x = ...").
    let expr = m[1].split(/\s+(?:and|from|for|where|when|with|on|in|between|over|to|if|is|at)\b|\s+x\s*(?:from|=|in)\b/i)[0];
    expr = expr.replace(/[.\s]+$/, "").trim();
    if (!expr || !/x/i.test(expr)) continue;
    try {
      const f = compileExpr(expr);
      if (![-1, 0, 1, 2].some((x) => Number.isFinite(f(x)))) continue;
      fns.push(expr);
    } catch {
      // not an expression we can draw
    }
  }
  if (!fns.length) return null;
  const patch: Partial<GraphSpec> = { functions: [fns[0], fns[1] ?? "", fns[2] ?? ""], points: "" };
  const range = s.match(new RegExp(String.raw`x\s*(?:=|from|between)\s*(${NUM})\s*(?:to|and|–|-)\s*(${NUM})`, "i"));
  if (range) {
    const a = Number(range[1]);
    const b = Number(range[2]);
    if (b > a) Object.assign(patch, { xMin: a, xMax: b });
  } else {
    Object.assign(patch, { xMin: -5, xMax: 5 });
  }
  return { kind: "graph", patch };
}

function guessTriangle(s: string): FigureGuess | null {
  if (!/triangle|త్రిభుజ|त्रिभुज/i.test(s)) return null;
  const unit = s.match(UNIT)?.[1]?.toLowerCase().replace(/^units?$/, "") ?? "cm";
  // Named sides: AB = 10 cm, BC = 6 cm, CA = 8 cm.
  const named = [...s.matchAll(new RegExp(String.raw`\b([A-Z])([A-Z])\s*=\s*(${NUM})`, "g"))];
  const letters = [...new Set(named.flatMap((n) => [n[1], n[2]]))];
  if (named.length >= 3 && letters.length === 3) {
    const side = (p: string, q: string) => {
      const hit = named.find((n) => (n[1] === p && n[2] === q) || (n[1] === q && n[2] === p));
      return hit ? Number(hit[3]) : NaN;
    };
    const [l0, l1, l2] = letters;
    const a = side(l1, l2), b = side(l2, l0), c = side(l0, l1);
    if ([a, b, c].every((v) => v > 0) && triangleValid(a, b, c)) {
      return { kind: "triangle", patch: { a, b, c, labels: [l0, l1, l2], unit, showSides: true, markRight: isRight(a, b, c) } };
    }
  }
  // "sides 6, 8 and 10 cm" / "a 6 cm, 8 cm, 10 cm triangle".
  const nums = [...s.matchAll(new RegExp(String.raw`(?<![\w.])(\d+(?:\.\d+)?)\s*(?:cm|mm|m|units?)?(?=[\s,;)]|$)`, "g"))]
    .map((n) => Number(n[1]))
    .filter((n) => n > 0 && n < 1000);
  for (let i = 0; i + 2 < nums.length; i++) {
    const [a, b, c] = nums.slice(i, i + 3);
    if (triangleValid(a, b, c)) return { kind: "triangle", patch: { a, b, c, unit, showSides: true, markRight: isRight(a, b, c) } };
  }
  return null;
}

function isRight(a: number, b: number, c: number): boolean {
  const [x, y, z] = [a, b, c].sort((p, q) => p - q);
  return Math.abs(x * x + y * y - z * z) <= 0.01 * z * z;
}

function guessCircle(s: string): FigureGuess | null {
  if (!/circle|వృత్త|वृत्त/i.test(s)) return null;
  const patch: Partial<CircleSpec> = {};
  const centre = s.match(/cent(?:re|er)\s+(?:is\s+|at\s+)?([A-Z])\b/);
  if (centre) patch.center = centre[1];
  if (/tangent|స్పర్శ|स्पर्श/i.test(s)) patch.tangent = s.match(/tangent\s+(?:at|to the circle at)\s+(?:point\s+)?([A-Z])\b/i)?.[1] ?? "T";
  const chord = s.match(/chord\s+([A-Z]{2})\b/);
  if (chord) patch.chord = chord[1];
  else if (/chord/i.test(s)) patch.chord = "PQ";
  if (/diameter/i.test(s)) patch.showDiameter = true;
  const r = s.match(new RegExp(String.raw`radius\s*(?:of\s*|=\s*|is\s*)?(${NUM})\s*(cm|mm|m)?`, "i"));
  if (r) patch.radiusLabel = `${r[1]}${r[2] ? ` ${r[2]}` : ""}`;
  return { kind: "circle", patch };
}

function guessRectangle(s: string): FigureGuess | null {
  if (!/rectang|దీర్ఘచతురస్ర|आयत/i.test(s)) return null;
  const patch: Partial<RectSpec> = { showSides: true };
  const name = s.match(/rectangle\s+([A-Z]{4})\b/i);
  if (name) patch.labels = name[1].toUpperCase();
  const l = s.match(new RegExp(String.raw`length\s*(?:=|of|is)?\s*(${NUM})`, "i"));
  const b = s.match(new RegExp(String.raw`(?:breadth|width)\s*(?:=|of|is)?\s*(${NUM})`, "i"));
  const by = s.match(new RegExp(String.raw`(${NUM})\s*(?:cm|m|mm)?\s*(?:x|×|by)\s*(${NUM})`, "i"));
  const L = Number(l?.[1] ?? by?.[1]);
  const B = Number(b?.[1] ?? by?.[2]);
  if (L > 0) patch.length = L;
  if (B > 0) patch.breadth = B;
  const unit = s.match(UNIT)?.[1];
  if (unit) patch.unit = unit.toLowerCase();
  if (/diagonal/i.test(s)) patch.diagonal = true;
  return { kind: "rectangle", patch };
}

function guessNumberLine(s: string): FigureGuess | null {
  if (!/number line|సంఖ్యా రేఖ|संख्या रेखा/i.test(s)) return null;
  const vals = [...s.matchAll(new RegExp(String.raw`(?<![\w.])(${NUM})(?:\s*/\s*(\d+))?`, "g"))]
    .map((m) => (m[2] ? Number(m[1]) / Number(m[2]) : Number(m[1])))
    .filter((v) => Number.isFinite(v) && Math.abs(v) <= 100);
  if (!vals.length) return { kind: "numberline", patch: {} };
  const lo = Math.floor(Math.min(...vals)) - 1;
  const hi = Math.ceil(Math.max(...vals)) + 1;
  return {
    kind: "numberline",
    patch: { from: Math.min(lo, -1), to: Math.max(hi, 1), step: 1, marks: vals.map((v) => String(Math.round(v * 100) / 100)).join(", ") },
  };
}

/** The figure to start the Draw tool with, from the diagram note and question text; null when unsure. */
export function guessFigure(text: string | undefined): FigureGuess | null {
  const s = plain(text || "");
  if (!s.trim()) return null;
  return guessGraph(s) ?? guessTriangle(s) ?? guessCircle(s) ?? guessRectangle(s) ?? guessNumberLine(s);
}
