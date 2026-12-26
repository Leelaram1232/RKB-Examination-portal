/**
 * Maths figures drawn from a few numbers: graphs of y = f(x), triangles, circles, number lines and
 * rectangles. Each figure is an SVG string (black lines, exam style) that the app turns into a picture.
 * The expression reader is a small parser (no eval): numbers, x, + - * / ^, brackets, pi, e and
 * sin cos tan sqrt abs log ln exp; "2x" and "3(x+1)" mean multiplication.
 */

import { raySvg, type RaySpec } from "./rayDiagram.ts";
import { circuitSvg, type CircuitSpec } from "./circuitDiagram.ts";

export type { RaySpec, CircuitSpec };

// ------------------------------------------------------------------ expressions

type Node =
  | { k: "n"; v: number }
  | { k: "x" }
  | { k: "u"; op: "-"; a: Node }
  | { k: "b"; op: "+" | "-" | "*" | "/" | "^"; a: Node; b: Node }
  | { k: "f"; name: string; a: Node };

const FUNCS: Record<string, (v: number) => number> = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan, sqrt: Math.sqrt, abs: Math.abs,
  log: Math.log10, ln: Math.log, exp: Math.exp,
};

function tokenize(src: string): string[] {
  const s = src.replace(/\s+/g, "").replace(/\*\*/g, "^").replace(/[×·]/g, "*").replace(/÷/g, "/").replace(/π/g, "pi").replace(/−/g, "-").replace(/²/g, "^2").replace(/³/g, "^3");
  const out: string[] = [];
  let i = 0;
  while (i < s.length) {
    const rest = s.slice(i);
    const num = rest.match(/^(\d+\.?\d*|\.\d+)/);
    if (num) { out.push(num[1]); i += num[1].length; continue; }
    const word = rest.match(/^(sqrt|sin|cos|tan|abs|log|ln|exp|pi|e|x)/i);
    if (word) { out.push(word[1].toLowerCase()); i += word[1].length; continue; }
    if ("+-*/^()".includes(s[i])) { out.push(s[i]); i++; continue; }
    throw new Error(`Cannot read "${s[i]}"`);
  }
  return out;
}

/** Parses an expression in x; throws an Error with a plain message when it cannot. */
export function parseExpr(src: string): Node {
  const t = tokenize(src);
  if (!t.length) throw new Error("Type an expression, e.g. x^2 - 2x + 1");
  if (t.length > 200) throw new Error("Expression is too long");
  let p = 0;
  const peek = () => t[p];
  const startsAtom = (tok?: string) => !!tok && (/^[\d.]/.test(tok) || tok === "x" || tok === "(" || tok === "pi" || tok === "e" || tok in FUNCS);

  const expr = (): Node => {
    let a = term();
    while (peek() === "+" || peek() === "-") {
      const op = t[p++] as "+" | "-";
      a = { k: "b", op, a, b: term() };
    }
    return a;
  };
  const term = (): Node => {
    let a = unary();
    for (;;) {
      if (peek() === "*" || peek() === "/") {
        const op = t[p++] as "*" | "/";
        a = { k: "b", op, a, b: unary() };
      } else if (startsAtom(peek())) {
        a = { k: "b", op: "*", a, b: power() }; // 2x, 3(x+1), x sin x
      } else return a;
    }
  };
  const unary = (): Node => {
    if (peek() === "-") { p++; return { k: "u", op: "-", a: unary() }; }
    if (peek() === "+") { p++; return unary(); }
    return power();
  };
  const power = (): Node => {
    const base = atom();
    if (peek() === "^") { p++; return { k: "b", op: "^", a: base, b: unary() }; }
    return base;
  };
  const atom = (): Node => {
    const tok = t[p++];
    if (tok === undefined) throw new Error("The expression ends too early");
    if (/^[\d.]/.test(tok)) return { k: "n", v: Number(tok) };
    if (tok === "x") return { k: "x" };
    if (tok === "pi") return { k: "n", v: Math.PI };
    if (tok === "e") return { k: "n", v: Math.E };
    if (tok in FUNCS) {
      // sin x, sin(x), sqrt 2
      const a = peek() === "(" ? atom() : power();
      return { k: "f", name: tok, a };
    }
    if (tok === "(") {
      const inner = expr();
      if (t[p++] !== ")") throw new Error("A bracket is not closed");
      return inner;
    }
    throw new Error(`Unexpected "${tok}"`);
  };
  const tree = expr();
  if (p < t.length) throw new Error(`Unexpected "${t[p]}"`);
  return tree;
}

export function evalExpr(n: Node, x: number): number {
  switch (n.k) {
    case "n": return n.v;
    case "x": return x;
    case "u": return -evalExpr(n.a, x);
    case "f": return FUNCS[n.name](evalExpr(n.a, x));
    case "b": {
      const a = evalExpr(n.a, x);
      const b = evalExpr(n.b, x);
      return n.op === "+" ? a + b : n.op === "-" ? a - b : n.op === "*" ? a * b : n.op === "/" ? a / b : Math.pow(a, b);
    }
  }
}

export function compileExpr(src: string): (x: number) => number {
  const tree = parseExpr(src);
  return (x) => evalExpr(tree, x);
}

// ------------------------------------------------------------------ svg helpers

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const f2 = (n: number) => (Math.round(n * 100) / 100).toString();
const FONT = `font-family="Times New Roman, serif"`;

function svg(w: number, h: number, body: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="#fff"/>${body}</svg>`;
}
function text(x: number, y: number, s: string, opts: { size?: number; anchor?: "start" | "middle" | "end"; italic?: boolean } = {}): string {
  if (!s) return "";
  return `<text x="${f2(x)}" y="${f2(y)}" ${FONT} font-size="${opts.size ?? 16}" text-anchor="${opts.anchor ?? "middle"}" dominant-baseline="middle"${opts.italic ? ` font-style="italic"` : ""} fill="#000">${esc(s)}</text>`;
}
const line = (x1: number, y1: number, x2: number, y2: number, extra = "") =>
  `<line x1="${f2(x1)}" y1="${f2(y1)}" x2="${f2(x2)}" y2="${f2(y2)}" stroke="#000" stroke-width="1.6"${extra}/>`;

/** "Nice" tick step for a range (1, 2, 5 x 10^n). */
export function niceStep(range: number, target = 10): number {
  const raw = Math.abs(range) / target || 1;
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  const m = raw / pow;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * pow;
}

// ------------------------------------------------------------------ graph

export interface GraphSpec {
  kind: "graph";
  /** Up to 3 expressions in x; empty lines are skipped. */
  functions: string[];
  xMin: number;
  xMax: number;
  /** Empty = fit the curves. */
  yMin?: number;
  yMax?: number;
  grid: boolean;
  /** "A(1, 2)" style points, one per line. */
  points: string;
  xLabel: string;
  yLabel: string;
}

const DASH = ["", ` stroke-dasharray="7 4"`, ` stroke-dasharray="2 3"`];

export function parsePoints(src: string): { label: string; x: number; y: number }[] {
  const out: { label: string; x: number; y: number }[] = [];
  for (const m of src.matchAll(/([A-Za-z][A-Za-z0-9']{0,3})?\s*\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\)/g)) {
    out.push({ label: m[1] || "", x: Number(m[2]), y: Number(m[3]) });
    if (out.length >= 12) break;
  }
  return out;
}

export function graphSvg(spec: GraphSpec): string {
  const W = 520;
  const H = 420;
  const pad = 36;
  const xMin = Math.min(spec.xMin, spec.xMax - 0.1);
  const xMax = Math.max(spec.xMax, xMin + 0.1);
  const fns = spec.functions.map((s) => s.trim()).filter(Boolean).slice(0, 3).map(compileExpr);
  const pts = parsePoints(spec.points);
  const N = 400;
  const samples = fns.map((fn) => Array.from({ length: N + 1 }, (_, i) => {
    const x = xMin + ((xMax - xMin) * i) / N;
    const y = fn(x);
    return { x, y: Number.isFinite(y) ? y : NaN };
  }));
  let yMin = spec.yMin;
  let yMax = spec.yMax;
  if (yMin === undefined || yMax === undefined || !(yMax > yMin)) {
    const ys = [...samples.flat().map((s) => s.y).filter((y) => Number.isFinite(y) && Math.abs(y) < 1e6), ...pts.map((p) => p.y), 0];
    let lo = Math.min(...ys);
    let hi = Math.max(...ys);
    if (hi - lo < 1e-9) { lo -= 1; hi += 1; }
    const extra = (hi - lo) * 0.1;
    yMin = lo - extra;
    yMax = hi + extra;
  }
  const sx = (x: number) => pad + ((x - xMin) / (xMax - xMin)) * (W - 2 * pad);
  const sy = (y: number) => H - pad - ((y - yMin!) / (yMax! - yMin!)) * (H - 2 * pad);
  const parts: string[] = [];
  const xs = niceStep(xMax - xMin);
  const ysStep = niceStep(yMax - yMin);
  if (spec.grid) {
    for (let x = Math.ceil(xMin / xs) * xs; x <= xMax + 1e-9; x += xs) parts.push(`<line x1="${f2(sx(x))}" y1="${pad}" x2="${f2(sx(x))}" y2="${H - pad}" stroke="#ccc" stroke-width="0.8"/>`);
    for (let y = Math.ceil(yMin / ysStep) * ysStep; y <= yMax + 1e-9; y += ysStep) parts.push(`<line x1="${pad}" y1="${f2(sy(y))}" x2="${W - pad}" y2="${f2(sy(y))}" stroke="#ccc" stroke-width="0.8"/>`);
  }
  // Axes through 0 when 0 is in range, else along the edge.
  const ax = yMin <= 0 && yMax >= 0 ? sy(0) : H - pad;
  const ay = xMin <= 0 && xMax >= 0 ? sx(0) : pad;
  parts.push(`<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#000"/></marker></defs>`);
  parts.push(line(pad - 10, ax, W - pad + 14, ax, ` marker-end="url(#ar)"`));
  parts.push(line(ay, H - pad + 10, ay, pad - 14, ` marker-end="url(#ar)"`));
  for (let x = Math.ceil(xMin / xs) * xs; x <= xMax + 1e-9; x += xs) {
    if (Math.abs(x) < xs / 1000) continue;
    parts.push(line(sx(x), ax - 3, sx(x), ax + 3));
    parts.push(text(sx(x), ax + 14, f2(x), { size: 12 }));
  }
  for (let y = Math.ceil(yMin / ysStep) * ysStep; y <= yMax + 1e-9; y += ysStep) {
    if (Math.abs(y) < ysStep / 1000) continue;
    parts.push(line(ay - 3, sy(y), ay + 3, sy(y)));
    parts.push(text(ay - 6, sy(y), f2(y), { size: 12, anchor: "end" }));
  }
  if (xMin <= 0 && xMax >= 0 && yMin <= 0 && yMax >= 0) parts.push(text(ay - 8, ax + 12, "O", { size: 13, italic: true }));
  parts.push(text(W - pad + 16, ax - 12, spec.xLabel || "x", { italic: true }));
  parts.push(text(ay + 14, pad - 16, spec.yLabel || "y", { italic: true, anchor: "start" }));
  // Curves: break the path where the value is missing or jumps off the page (tan x, 1/x).
  samples.forEach((s, i) => {
    let d = "";
    let pen = false;
    const span = yMax! - yMin!;
    for (let j = 0; j < s.length; j++) {
      const { x, y } = s[j];
      const ok = Number.isFinite(y) && y > yMin! - span && y < yMax! + span;
      const jump = j > 0 && Number.isFinite(s[j - 1].y) && Math.abs(y - s[j - 1].y) > span;
      if (!ok || jump) { pen = false; if (!ok) continue; }
      d += `${pen ? "L" : "M"}${f2(sx(x))},${f2(sy(y))}`;
      pen = true;
    }
    if (d) parts.push(`<path d="${d}" fill="none" stroke="#000" stroke-width="2"${DASH[i]} clip-path="url(#plot)"/>`);
  });
  parts.unshift(`<clipPath id="plot"><rect x="${pad}" y="${pad - 6}" width="${W - 2 * pad}" height="${H - 2 * pad + 12}"/></clipPath>`);
  for (const pt of pts) {
    parts.push(`<circle cx="${f2(sx(pt.x))}" cy="${f2(sy(pt.y))}" r="3.5" fill="#000"/>`);
    parts.push(text(sx(pt.x) + 8, sy(pt.y) - 10, `${pt.label}(${f2(pt.x)}, ${f2(pt.y)})`, { size: 13, anchor: "start" }));
  }
  return svg(W, H, parts.join(""));
}

// ------------------------------------------------------------------ triangle

export interface TriangleSpec {
  kind: "triangle";
  /** Side lengths: a = BC, b = CA, c = AB. */
  a: number;
  b: number;
  c: number;
  labels: [string, string, string];
  /** Print the side lengths, e.g. "5 cm". */
  showSides: boolean;
  unit: string;
  /** Mark the right angle if there is one. */
  markRight: boolean;
}

export function triangleValid(a: number, b: number, c: number): boolean {
  return a > 0 && b > 0 && c > 0 && a + b > c && b + c > a && a + c > b;
}

export function triangleSvg(spec: TriangleSpec): string {
  const { a, b, c } = spec;
  if (!triangleValid(a, b, c)) throw new Error("These sides cannot make a triangle (each side must be shorter than the other two together)");
  // B at origin, C on the x axis, A above.
  const Bx = 0, By = 0, Cx = a, Cy = 0;
  const Ax = (c * c - b * b + a * a) / (2 * a);
  const Ay = Math.sqrt(Math.max(0, c * c - Ax * Ax));
  const xs = [Ax, Bx, Cx];
  const ys = [Ay, By, Cy];
  const W = 460, H = 380, pad = 50;
  const minX = Math.min(...xs), maxX = Math.max(...xs), maxY = Math.max(...ys);
  const k = Math.min((W - 2 * pad) / (maxX - minX || 1), (H - 2 * pad) / (maxY || 1));
  const ox = (W - (maxX - minX) * k) / 2 - minX * k;
  const oy = H - (H - maxY * k) / 2;
  const P = (x: number, y: number) => [ox + x * k, oy - y * k] as const;
  const [A, B, C] = [P(Ax, Ay), P(Bx, By), P(Cx, Cy)];
  const cx = (A[0] + B[0] + C[0]) / 3, cy = (A[1] + B[1] + C[1]) / 3;
  const away = (p: readonly [number, number], d = 18) => {
    const dx = p[0] - cx, dy = p[1] - cy, len = Math.hypot(dx, dy) || 1;
    return [p[0] + (dx / len) * d, p[1] + (dy / len) * d] as const;
  };
  const parts = [`<polygon points="${[A, B, C].map((p) => `${f2(p[0])},${f2(p[1])}`).join(" ")}" fill="none" stroke="#000" stroke-width="2"/>`];
  [A, B, C].forEach((p, i) => {
    const [lx, ly] = away(p);
    parts.push(text(lx, ly, spec.labels[i] || "", { size: 18, italic: true }));
  });
  if (spec.showSides) {
    const side = (p: readonly [number, number], q: readonly [number, number], v: number) => {
      const m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2] as const;
      // Outward normal of the side, so the label sits clear of the line.
      let nx = -(q[1] - p[1]), ny = q[0] - p[0];
      const len = Math.hypot(nx, ny) || 1;
      nx /= len;
      ny /= len;
      if (nx * (m[0] - cx) + ny * (m[1] - cy) < 0) { nx = -nx; ny = -ny; }
      const anchor = nx > 0.35 ? "start" : nx < -0.35 ? "end" : "middle";
      parts.push(text(m[0] + nx * 12, m[1] + ny * 14, `${f2(v)}${spec.unit ? ` ${spec.unit}` : ""}`, { size: 14, anchor }));
    };
    side(B, C, a);
    side(C, A, b);
    side(A, B, c);
  }
  if (spec.markRight) {
    // The vertex opposite the longest side, if a² + b² = c² (within 1%).
    const sides = [a, b, c];
    const L = Math.max(...sides);
    const i = sides.indexOf(L);
    const others = sides.filter((_, j) => j !== i);
    if (Math.abs(others[0] ** 2 + others[1] ** 2 - L ** 2) <= L * L * 0.01) {
      const V = [A, B, C][i];
      const [U1, U2] = [A, B, C].filter((_, j) => j !== i);
      const s = 14;
      const u = (q: readonly [number, number]) => {
        const dx = q[0] - V[0], dy = q[1] - V[1], len = Math.hypot(dx, dy) || 1;
        return [(dx / len) * s, (dy / len) * s] as const;
      };
      const [d1, d2] = [u(U1), u(U2)];
      parts.push(`<path d="M${f2(V[0] + d1[0])},${f2(V[1] + d1[1])} L${f2(V[0] + d1[0] + d2[0])},${f2(V[1] + d1[1] + d2[1])} L${f2(V[0] + d2[0])},${f2(V[1] + d2[1])}" fill="none" stroke="#000" stroke-width="1.4"/>`);
    }
  }
  return svg(W, H, parts.join(""));
}

// ------------------------------------------------------------------ circle

export interface CircleSpec {
  kind: "circle";
  center: string;
  radiusLabel: string;
  showRadius: boolean;
  showDiameter: boolean;
  /** A chord PQ (labels), or empty. */
  chord: string;
  /** A tangent at a point T (label), or empty. */
  tangent: string;
}

export function circleSvg(spec: CircleSpec): string {
  const W = 420, H = 380, cx = 210, cy = 190, r = 130;
  const parts = [`<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#000" stroke-width="2"/>`, `<circle cx="${cx}" cy="${cy}" r="3" fill="#000"/>`];
  parts.push(text(cx - 12, cy + 14, spec.center || "O", { size: 17, italic: true }));
  const at = (deg: number) => [cx + r * Math.cos((deg * Math.PI) / 180), cy - r * Math.sin((deg * Math.PI) / 180)] as const;
  if (spec.showRadius) {
    const p = at(30);
    parts.push(line(cx, cy, p[0], p[1]));
    parts.push(text((cx + p[0]) / 2 + 4, (cy + p[1]) / 2 - 12, spec.radiusLabel || "r", { size: 15, italic: true }));
  }
  if (spec.showDiameter) {
    const p = at(180), q = at(0);
    parts.push(line(p[0], p[1], q[0], q[1]));
  }
  const two = spec.chord.replace(/[^A-Za-z']/g, "");
  if (two.length >= 2) {
    const p = at(215), q = at(-35);
    parts.push(line(p[0], p[1], q[0], q[1]));
    parts.push(text(p[0] - 14, p[1] + 10, two[0], { size: 17, italic: true }));
    parts.push(text(q[0] + 14, q[1] + 10, two[1], { size: 17, italic: true }));
  }
  const t = spec.tangent.trim();
  if (t) {
    const p = at(110);
    // Perpendicular to the radius at 110° (screen y points down).
    const th = (110 * Math.PI) / 180;
    const dir = [Math.sin(th), Math.cos(th)];
    const L = 120;
    parts.push(line(p[0] - dir[0] * L, p[1] - dir[1] * L, p[0] + dir[0] * L, p[1] + dir[1] * L));
    parts.push(`<circle cx="${f2(p[0])}" cy="${f2(p[1])}" r="3" fill="#000"/>`);
    parts.push(text(p[0] - 6, p[1] - 16, t.slice(0, 3), { size: 17, italic: true }));
  }
  return svg(W, H, parts.join(""));
}

// ------------------------------------------------------------------ number line

export interface NumberLineSpec {
  kind: "numberline";
  from: number;
  to: number;
  step: number;
  /** Values to mark with a dot, e.g. "-1.5, 2, 3". */
  marks: string;
}

export function numberLineSvg(spec: NumberLineSpec): string {
  const from = Math.min(spec.from, spec.to - 1e-6);
  const to = Math.max(spec.to, from + 1);
  let step = spec.step > 0 ? spec.step : 1;
  if ((to - from) / step > 40) step = niceStep(to - from, 20);
  const W = 620, H = 110, pad = 34, y = 50;
  const sx = (v: number) => pad + ((v - from) / (to - from)) * (W - 2 * pad);
  const parts = [
    `<defs><marker id="nl" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#000"/></marker></defs>`,
    line(pad - 20, y, W - pad + 20, y, ` marker-start="url(#nl)" marker-end="url(#nl)"`),
  ];
  for (let v = from; v <= to + step / 1000; v += step) {
    parts.push(line(sx(v), y - 7, sx(v), y + 7));
    parts.push(text(sx(v), y + 24, f2(v), { size: 14 }));
  }
  for (const m of spec.marks.split(/[,;\s]+/).map(Number).filter((n) => Number.isFinite(n) && n >= from && n <= to).slice(0, 12)) {
    parts.push(`<circle cx="${f2(sx(m))}" cy="${y}" r="5" fill="#000"/>`);
  }
  return svg(W, H, parts.join(""));
}

// ------------------------------------------------------------------ rectangle

export interface RectSpec {
  kind: "rectangle";
  length: number;
  breadth: number;
  labels: string;
  unit: string;
  showSides: boolean;
  diagonal: boolean;
}

export function rectangleSvg(spec: RectSpec): string {
  const L = spec.length > 0 ? spec.length : 1, B = spec.breadth > 0 ? spec.breadth : 1;
  const W = 460, H = 340, pad = 60;
  const k = Math.min((W - 2 * pad) / L, (H - 2 * pad) / B);
  const w = L * k, h = B * k, x0 = (W - w) / 2, y0 = (H - h) / 2;
  const parts = [`<rect x="${f2(x0)}" y="${f2(y0)}" width="${f2(w)}" height="${f2(h)}" fill="none" stroke="#000" stroke-width="2"/>`];
  const names = spec.labels.replace(/[^A-Za-z]/g, "").slice(0, 4).split("");
  const corners: Array<[number, number, number, number]> = [[x0, y0 + h, -12, 14], [x0 + w, y0 + h, 12, 14], [x0 + w, y0, 12, -12], [x0, y0, -12, -12]];
  names.forEach((n, i) => parts.push(text(corners[i][0] + corners[i][2], corners[i][1] + corners[i][3], n, { size: 17, italic: true })));
  const u = spec.unit ? ` ${spec.unit}` : "";
  if (spec.showSides) {
    parts.push(text(x0 + w / 2, y0 + h + 22, `${f2(L)}${u}`, { size: 14 }));
    parts.push(text(x0 + w + 16, y0 + h / 2, `${f2(B)}${u}`, { size: 14, anchor: "start" }));
  }
  if (spec.diagonal) parts.push(line(x0, y0 + h, x0 + w, y0));
  return svg(W, H, parts.join(""));
}

export type FigureSpec = GraphSpec | TriangleSpec | CircleSpec | NumberLineSpec | RectSpec | RaySpec | CircuitSpec;

export function figureSvg(spec: FigureSpec): string {
  switch (spec.kind) {
    case "graph": return graphSvg(spec);
    case "triangle": return triangleSvg(spec);
    case "circle": return circleSvg(spec);
    case "numberline": return numberLineSvg(spec);
    case "rectangle": return rectangleSvg(spec);
    case "ray": return raySvg(spec);
    case "circuit": return circuitSvg(spec);
  }
}

/** Draws the SVG on a white canvas (2x for sharp printing) and returns a JPEG. Browser only. */
export async function svgToJpeg(svgText: string, scale = 2): Promise<{ blob: Blob; width: number; height: number }> {
  const m = svgText.match(/width="(\d+)" height="(\d+)"/);
  const w = Number(m?.[1] || 500), h = Number(m?.[2] || 400);
  const url = URL.createObjectURL(new Blob([svgText], { type: "image/svg+xml" }));
  try {
    const img = new Image();
    await new Promise<void>((res, rej) => {
      img.onload = () => res();
      img.onerror = () => rej(new Error("Could not draw the figure"));
      img.src = url;
    });
    const c = document.createElement("canvas");
    c.width = w * scale;
    c.height = h * scale;
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("Could not save the figure"))), "image/jpeg", 0.92));
    return { blob, width: c.width, height: c.height };
  } finally {
    URL.revokeObjectURL(url);
  }
}
