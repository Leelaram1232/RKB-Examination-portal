import { FRAME, omrCircles, type OmrLayout } from './omr.ts';

/**
 * Reads a scanned OMR sheet. Works on grey pixels only, so it can be tested without a browser.
 * 1. finds the four black corner squares and checks them with the bar and the marks along the sides
 * 2. from these, knows where every printed circle is, even when the paper went in crooked, upside down or a little stretched
 * 3. measures how dark each circle is, compared with the empty circles of the same page
 */
export interface Grey { data: Uint8Array | Uint8ClampedArray; w: number; h: number }
/** Where the sheet lies in the picture, as parts of its width and height. Saved with the scan, to show the circles later. */
export interface Frame { /** The corner squares: top left, top right, bottom left, bottom right. */ corners: [number, number][]; /** How much lower the marks on the left and right are than expected. */ left: number[]; right: number[] }
export interface Marks { filled: string[]; unsure: string[]; /** Darkness from 0 to 1 of the marks, to check the limits with real scans. */ stats: { empty: number; filled: number; darkest_empty: number } }

/** Darker than this (0 = like an empty circle, 1 = black) is filled; between the two a person looks at it. */
export const FILLED = 0.3, EMPTY = 0.13;
/** Much lighter than another circle of the same question: perhaps rubbed out. */
const FAINTER = 0.55;

export function rotated(g: Grey, quarter: 1 | 2 | 3): Grey {
  const { data, w, h } = g, out = new Uint8Array(data.length);
  if (quarter === 2) { for (let i = 0, n = data.length; i < n; i++) out[n - 1 - i] = data[i]; return { data: out, w, h }; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out[quarter === 1 ? x * h + (h - 1 - y) : (w - 1 - x) * h + y] = data[y * w + x];
  return { data: out, w: h, h: w };
}

/** The brightness of the paper: most of a sheet is empty. */
function paperLevel(g: Grey): number {
  const count = new Uint32Array(256);
  let n = 0;
  for (let i = 0; i < g.data.length; i += 7) { count[g.data[i]]++; n++; }
  let seen = 0;
  for (let v = 255; v > 0; v--) { seen += count[v]; if (seen > n * 0.3) return v; }
  return 1;
}

/** An empty back side of the paper. */
export function isBlank(g: Grey): boolean {
  const limit = paperLevel(g) * 0.6, mx = Math.round(g.w * 0.05), my = Math.round(g.h * 0.05);
  let dark = 0, n = 0;
  for (let y = my; y < g.h - my; y += 2) for (let x = mx; x < g.w - mx; x += 2) { n++; if (g.data[y * g.w + x] < limit) dark++; }
  return dark < n * 0.002;
}

function project(from: [number, number][], to: [number, number][]): (x: number, y: number) => [number, number] {
  const m: number[][] = [];
  from.forEach(([x, y], i) => { const [u, v] = to[i]; m.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u], [0, 0, 0, x, y, 1, -v * x, -v * y, v]); });
  for (let c = 0; c < 8; c++) {
    let p = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r;
    [m[c], m[p]] = [m[p], m[c]];
    for (let r = 0; r < 8; r++) if (r !== c) { const f = m[r][c] / m[c][c]; if (f) for (let k = c; k < 9; k++) m[r][k] -= f * m[c][k]; }
  }
  const h = m.map((row, i) => row[8] / row[i]);
  return (x, y) => { const d = h[6] * x + h[7] * y + 1; return [(h[0] * x + h[1] * y + h[2]) / d, (h[3] * x + h[4] * y + h[5]) / d]; };
}

const SIDE_Y = [...new Set(FRAME.sides.map((s) => s[1]))];

/** From mm on the printed sheet to the picture (parts of its width and height, or pixels when w and h are given). */
export function placeOf(f: Frame, w = 1, h = 1): (x: number, y: number) => [number, number] {
  const at = project(FRAME.corners, f.corners), top = FRAME.corners[0][1], bottom = FRAME.corners[2][1], ys = [top, ...SIDE_Y, bottom];
  const shift = (list: number[], y: number) => {
    const v = [0, ...list, 0];
    if (y <= top || y >= bottom) return 0;
    const i = ys.findIndex((q) => q >= y);
    return v[i - 1] + ((v[i] - v[i - 1]) * (y - ys[i - 1])) / (ys[i] - ys[i - 1]);
  };
  return (x, y) => {
    const [u, v] = at(x, y), l = shift(f.left, y), r = shift(f.right, y);
    return [u * w, (v + l + ((r - l) * (x - FRAME.corners[0][0])) / (FRAME.corners[1][0] - FRAME.corners[0][0])) * h];
  };
}

/** The sheet the right way up, and where it lies. Null when the black corner marks are not there. */
export function findSheet(scan: Grey): { grey: Grey; frame: Frame; quarter: 0 | 1 | 2 | 3 } | null {
  let grey = scan, quarter: 0 | 1 | 2 | 3 = 0;
  if (scan.w > scan.h) { grey = rotated(scan, 1); quarter = 1; }
  const { w, h } = grey, limit = paperLevel(grey) * 0.5, sum = new Uint32Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) { if (grey.data[y * w + x] < limit) row++; sum[(y + 1) * (w + 1) + x + 1] = sum[y * (w + 1) + x + 1] + row; }
  }
  const box = (x0: number, y0: number, x1: number, y1: number) => sum[y1 * (w + 1) + x1] - sum[y0 * (w + 1) + x1] - sum[y1 * (w + 1) + x0] + sum[y0 * (w + 1) + x0];

  /** The black rectangle of this size nearest to being full, with white around it. */
  const find = (cx: number, cy: number, mw: number, mh: number, reach: number, s: number, step = 1): { full: number; score: number; x: number; y: number } | null => {
    const bw = Math.round(mw * s), bh = Math.round(mh * s), m = Math.max(2, Math.round(s * 0.35));
    const x0 = Math.max(m, Math.round(cx - reach - bw / 2)), x1 = Math.min(w - bw - m, Math.round(cx + reach - bw / 2)), y0 = Math.max(m, Math.round(cy - reach - bh / 2)), y1 = Math.min(h - bh - m, Math.round(cy + reach - bh / 2));
    let best = -1, full = 0, n = 0, sx = 0, sy = 0;
    const ring = (bw + 2 * m) * (bh + 2 * m) - bw * bh;
    for (let y = y0; y <= y1; y += step) for (let x = x0; x <= x1; x += step) {
      const inner = box(x, y, x + bw, y + bh);
      if (inner < bw * bh * 0.5) continue;
      const score = inner / (bw * bh) - (box(x - m, y - m, x + bw + m, y + bh + m) - inner) / ring;
      if (score > best + 1e-6) { best = score; full = inner / (bw * bh); n = 1; sx = x; sy = y; }
      else if (score > best - 1e-6) { n++; sx += x; sy += y; }
    }
    if (!n) return null;
    const x = sx / n + bw / 2, y = sy / n + bh / 2;
    return step > 1 ? find(x, y, mw, mh, step * 2, s) : { full, score: best, x, y };
  };

  const [bx, by, bw, bh] = FRAME.bar;
  const attempt = (s: number, wide: boolean): { frame: Frame; turned: boolean } | null => {
    const at = FRAME.corners.map(([x, y], i) => {
      const cx = wide ? (i % 2 ? w - 38 * s : 38 * s) : (x / 210) * w, cy = wide ? (i > 1 ? h - 45 * s : 45 * s) : (y / 297) * h;
      return find(cx, cy, FRAME.corner, FRAME.corner, (wide ? 45 : 16) * s, s, wide ? 3 : 1);
    });
    if (at.some((c) => !c || c.score < 0.55)) return null;
    const corners = at.map((c): [number, number] => [c!.x / w, c!.y / h]);
    const width = Math.hypot(at[1]!.x - at[0]!.x, at[1]!.y - at[0]!.y), height = Math.hypot(at[2]!.x - at[0]!.x, at[2]!.y - at[0]!.y), ratio = height / width / (271 / 184);
    if (ratio < 0.93 || ratio > 1.07) return null;
    const real = width / 184, place = placeOf({ corners, left: [0, 0, 0, 0, 0], right: [0, 0, 0, 0, 0] }, w, h);
    const seen = FRAME.sides.map(([x, y]) => { const [u, v] = place(x, y), m = find(u, v, ...FRAME.side, 3.5 * real, real); return m && m.score > 0.5 ? (m.y - v) / h : null; });
    if (seen.filter((x) => x != null).length < 7) return null;
    // A mark that is hidden (a stamp, a staple) takes the shift of its neighbours.
    const fill = (list: (number | null)[]) => list.map((v, i) => { if (v != null) return v; const near = [list[i - 1], list[i + 1]].filter((x): x is number => x != null); return near.length ? near.reduce((a, b) => a + b, 0) / near.length : 0; });
    const frame: Frame = { corners, left: fill(seen.filter((_, i) => i % 2 === 0)), right: fill(seen.filter((_, i) => i % 2 === 1)) };
    const bar = (x: number, y: number) => { const [u, v] = placeOf(frame, w, h)(x, y), a = Math.round(3 * real), b = Math.max(1, Math.round(0.8 * real)); return box(Math.max(0, Math.round(u - a)), Math.max(0, Math.round(v - b)), Math.min(w, Math.round(u + a)), Math.min(h, Math.round(v + b))) / (4 * a * b); };
    const up = bar(bx + bw / 2, by + bh / 2), down = bar(210 - bx - bw / 2, 297 - by - bh / 2);
    return Math.max(up, down) > 0.7 && Math.min(up, down) < 0.4 ? { frame, turned: down > up } : null;
  };

  let got = attempt(w / 210, false);
  // The scanner made the page larger or smaller than A4, or the sheet lies somewhere else on it.
  for (const s of [w / 210, h / 297, w / 216, (w / 210) * 0.92, (w / 210) * 0.85, (w / 210) * 1.06]) { if (got) break; got = attempt(s, true); }
  if (!got) return null;
  if (!got.turned) return { grey, frame: got.frame, quarter };
  const c = got.frame.corners, turn = ([x, y]: [number, number]): [number, number] => [1 - x, 1 - y];
  // Upside down: the last corner is the first one, and what was lower is higher.
  return {
    grey: rotated(grey, 2), quarter: ((quarter + 2) % 4) as 0 | 1 | 2 | 3,
    frame: { corners: [turn(c[3]), turn(c[2]), turn(c[1]), turn(c[0])], left: got.frame.right.map((x) => -x).reverse(), right: got.frame.left.map((x) => -x).reverse() },
  };
}

/** The place of the QR code with a little white around it, in pixels. */
export function qrPlace(g: Grey, frame: Frame, margin = 3): { x: number; y: number; w: number; h: number } {
  const at = placeOf(frame, g.w, g.h), [x, y, size] = FRAME.qr;
  const c = [at(x - margin, y - margin), at(x + size + margin, y - margin), at(x - margin, y + size + margin), at(x + size + margin, y + size + margin)];
  const x0 = Math.max(0, Math.floor(Math.min(...c.map((p) => p[0])))), y0 = Math.max(0, Math.floor(Math.min(...c.map((p) => p[1]))));
  return { x: x0, y: y0, w: Math.min(g.w, Math.ceil(Math.max(...c.map((p) => p[0])))) - x0, h: Math.min(g.h, Math.ceil(Math.max(...c.map((p) => p[1])))) - y0 };
}

const middle = (list: number[], part = 0.5) => [...list].sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor(list.length * part))] ?? 0;

/** The filled circles of a page. `grey` is the right way up, as findSheet gives it. */
export function readCircles(grey: Grey, frame: Frame, layout: OmrLayout, page: number): Marks {
  const { data, w, h } = grey, at = placeOf(frame, w, h), scale = (Math.hypot((frame.corners[1][0] - frame.corners[0][0]) * w, (frame.corners[1][1] - frame.corners[0][1]) * h)) / 184;
  const mean = (cx: number, cy: number, r: number) => {
    let sum = 0, n = 0;
    for (let y = Math.max(0, Math.ceil(cy - r)); y <= Math.min(h - 1, cy + r); y++) for (let x = Math.max(0, Math.ceil(cx - r)); x <= Math.min(w - 1, cx + r); x++) if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) { sum += data[y * w + x]; n++; }
    return n ? sum / n : 255;
  };
  const paper = paperLevel(grey), black = Math.min(paper - 60, middle(frame.corners.map(([x, y]) => mean(x * w, y * h, 2 * scale))));
  const circles = omrCircles(layout, page).map((c) => { const [x, y] = at(c.x, c.y); return { ...c, dark: (paper - mean(x, y, c.r * 0.8 * scale)) / (paper - black) }; });

  // An 8 is darker than a 1, and copies differ. Compared with the lighter part of the circles with the same sign.
  const all = middle(circles.map((c) => c.dark)), base = new Map<string, number>();
  for (const text of new Set(circles.map((c) => c.text))) base.set(text, Math.min(middle(circles.filter((c) => c.text === text).map((c) => c.dark), 0.25), all + 0.12));

  const groups = new Map<string, { id: string; v: number }[]>();
  for (const c of circles) { const key = c.id.slice(0, c.id.lastIndexOf(':')); groups.set(key, [...(groups.get(key) ?? []), { id: c.id, v: c.dark - base.get(c.text)! }]); }
  const filled: string[] = [], unsure: string[] = [], dark: number[] = [];
  let lightest = 0;
  for (const list of groups.values()) {
    const top = Math.max(...list.map((c) => c.v));
    for (const { id, v } of list) {
      if (v >= FILLED && v >= top * FAINTER) { filled.push(id); dark.push(v); }
      else if (v >= FILLED) unsure.push(id); // much lighter than the other one: rubbed out, or a second answer?
      else if (v >= EMPTY) { if (top === v) filled.push(id); unsure.push(id); }
      else lightest = Math.max(lightest, v);
    }
  }
  const round = (x: number) => Math.round(x * 100) / 100;
  return { filled, unsure, stats: { empty: round(all), filled: round(middle(dark)), darkest_empty: round(lightest) } };
}

/** "RKB1.K7Q2MXB.1.0042" -> the print, the page (from 0) and the number. */
export function qrParts(text: string | null | undefined): { code: string; page: number; number: string } | null {
  const m = /^RKB1\.([0-9A-Z]{7})\.(\d{1,2})\.(\d{4})$/.exec(text?.trim() ?? '');
  return m && +m[2] > 0 ? { code: m[1], page: +m[2] - 1, number: m[3] } : null;
}
