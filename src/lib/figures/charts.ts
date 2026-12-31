/**
 * More diagrams made from a few numbers: line charts (v-t, P-V), bar and pie charts, inclined planes and pulleys.
 * The AI sends the numbers and labels only. Anything it gets wrong here is refused, not drawn half.
 */
import { niceStep } from './figures.ts';

interface Line { points: [number, number][]; names: string[]; curved: boolean; label: string; dash: boolean }
export interface PlotSpec { kind: 'plot'; lines: Line[]; xLabel: string; yLabel: string; closed: boolean; arrows: boolean; guides: boolean; numbers: boolean }
export interface BarSpec { kind: 'bar'; labels: string[]; values: number[]; xLabel: string; yLabel: string; showValues: boolean }
export interface PieSpec { kind: 'pie'; labels: string[]; values: number[]; show: 'percent' | 'value' | 'degrees' | 'none' }
export interface InclineSpec { kind: 'incline'; angle: number; angleLabel: string; mass: string; force: 'none' | 'up' | 'down' | 'horizontal'; forceLabel: string; hanging: string; rough: boolean }
export interface PulleySpec { kind: 'pulley'; type: 'hanging' | 'table'; left: string; right: string; rough: boolean }
export type ChartSpec = PlotSpec | BarSpec | PieSpec | InclineSpec | PulleySpec;

type Raw = Record<string, unknown>;
const say = (v: unknown, max = 40) => (typeof v === 'string' || typeof v === 'number' ? String(v).replace(/\$/g, '').replace(/\\(?:text|mathrm)\{([^}]*)\}/g, '$1').trim().slice(0, max) : '');
const num = (v: unknown) => (v == null || v === '' || typeof v === 'boolean' ? NaN : Number(v));
const pick = <T extends string>(v: unknown, list: readonly T[], or: T): T => (list.includes(v as T) ? (v as T) : or);
const words = (v: unknown, n: number) => { const l = Array.isArray(v) ? v : []; return Array.from({ length: n }, (_, i) => say(l[i])); };

export function cleanChart(r: Raw): ChartSpec | null {
  switch (r.kind) {
    case 'plot': {
      const lines: Line[] = [];
      for (const l of (Array.isArray(r.lines) ? r.lines : [r]).slice(0, 3) as Raw[]) {
        const points = (Array.isArray(l?.points) ? l.points : []).slice(0, 25).map((p: unknown) => (Array.isArray(p) ? [num(p[0]), num(p[1])] : [NaN, NaN]) as [number, number]);
        if (points.length < 2 || points.flat().some((n) => !Number.isFinite(n) || Math.abs(n) > 1e9)) return null;
        lines.push({ points, names: words(l.names, points.length), curved: l.curved === true, label: say(l.label), dash: l.dash === true });
      }
      const all = lines.flatMap((l) => l.points);
      if (!lines.length || new Set(all.map((p) => p[0])).size < 2) return null;
      return { kind: 'plot', lines, xLabel: say(r.xLabel) || 'x', yLabel: say(r.yLabel) || 'y', closed: r.closed === true, arrows: r.arrows === true, guides: r.guides === true, numbers: r.numbers !== false };
    }
    case 'bar': case 'pie': {
      const values = (Array.isArray(r.values) ? r.values : []).map(num), labels = words(r.labels, values.length);
      if (values.length < 2 || values.length > (r.kind === 'bar' ? 12 : 8) || values.some((v) => !Number.isFinite(v) || v < 0) || labels.some((l) => !l) || !values.some(Boolean)) return null;
      return r.kind === 'bar'
        ? { kind: 'bar', labels, values, xLabel: say(r.xLabel), yLabel: say(r.yLabel), showValues: r.showValues === true }
        : { kind: 'pie', labels, values, show: pick(r.show, ['percent', 'value', 'degrees', 'none'] as const, 'value') };
    }
    case 'incline': {
      const angle = num(r.angle);
      if (!(angle >= 5 && angle <= 75)) return null;
      return { kind: 'incline', angle, angleLabel: say(r.angleLabel) || `${angle}°`, mass: say(r.mass) || 'm', force: pick(r.force, ['none', 'up', 'down', 'horizontal'] as const, 'none'), forceLabel: say(r.forceLabel) || 'F', hanging: say(r.hanging), rough: r.rough === true };
    }
    case 'pulley':
      if (!say(r.left) || !say(r.right)) return null;
      return { kind: 'pulley', type: pick(r.type, ['hanging', 'table'] as const, 'hanging'), left: say(r.left), right: say(r.right), rough: r.rough === true };
  }
  return null;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const f = (n: number) => String(Math.round(n * 10) / 10);
const shown = (n: number) => String(Math.round(n * 1e4) / 1e4);
const FONT = 'font-family="Times New Roman, serif" fill="#000"';
const text = (x: number, y: number, s: string, size = 18, anchor = 'middle', more = '') => `<text x="${f(x)}" y="${f(y)}" ${FONT} font-size="${size}" text-anchor="${anchor}" dominant-baseline="middle"${more}>${esc(s)}</text>`;
const line = (x1: number, y1: number, x2: number, y2: number, more = '') => `<line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}" stroke="#000" stroke-width="2"${more}/>`;
const HEAD = ' marker-end="url(#ch)"';
const page = (w: number, h: number, body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs><marker id="ch" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="#000"/></marker><pattern id="hatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="8" stroke="#000" stroke-width="1.2"/></pattern></defs><rect width="${w}" height="${h}" fill="#fff"/>${body}</svg>`;
/** How wide a label is, about. */
const wide = (s: string, size: number) => s.length * size * 0.5;

function plotSvg(s: PlotSpec): string {
  const W = 560, H = 400, L = 78, R = 40, T = 46, B = 62;
  const all = s.lines.flatMap((l) => l.points), xs = all.map((p) => p[0]), ys = all.map((p) => p[1]);
  // The axes meet at 0 unless the numbers are far from it.
  const range = (v: number[]) => {
    let lo = Math.min(...v), hi = Math.max(...v);
    if (lo > 0 && lo < hi * 0.6) lo = 0;
    if (hi < 0 && hi > lo * 0.6) hi = 0;
    if (hi === lo) { lo -= 1; hi += 1; }
    const step = niceStep(hi - lo, 6);
    return { lo: Math.floor(lo / step + 1e-9) * step, hi: Math.ceil(hi / step - 1e-9) * step, step };
  };
  const x = range(xs), y = range(ys);
  const px = (v: number) => L + ((v - x.lo) / (x.hi - x.lo)) * (W - L - R), py = (v: number) => H - B - ((v - y.lo) / (y.hi - y.lo)) * (H - T - B);
  const ax = y.lo <= 0 && y.hi >= 0 ? py(0) : H - B, ay = x.lo <= 0 && x.hi >= 0 ? px(0) : L, out: string[] = [];
  out.push(line(L, ax, W - R + 22, ax, HEAD), line(ay, H - B, ay, T - 24, HEAD));
  if (s.numbers) {
    for (let v = x.lo; v <= x.hi + x.step / 1e3; v += x.step) {
      if (Math.abs(v) < x.step / 1e3 && ay === px(0) && y.lo < 0) continue;
      out.push(line(px(v), ax - 4, px(v), ax + 4), text(px(v), ax + 17, shown(v), 15));
    }
    for (let v = y.lo; v <= y.hi + y.step / 1e3; v += y.step) {
      if (Math.abs(v) < y.step / 1e3 && ax === py(0)) continue;
      out.push(line(ay - 4, py(v), ay + 4, py(v)), text(ay - 9, py(v), shown(v), 15, 'end'));
    }
  }
  out.push(text((L + W - R) / 2, H - 14, s.xLabel, 18), text(18, (T + H - B) / 2, s.yLabel, 18, 'middle', ` transform="rotate(-90 18 ${f((T + H - B) / 2)})"`));
  const middle = [px(xs.reduce((a, b) => a + b, 0) / xs.length), py(ys.reduce((a, b) => a + b, 0) / ys.length)];
  for (const l of s.lines) {
    const p = l.points.map(([a, b]) => [px(a), py(b)] as [number, number]);
    if (s.guides) for (const [a, b] of p) out.push(`<path d="M${f(a)},${f(ax)} L${f(a)},${f(b)} L${f(ay)},${f(b)}" fill="none" stroke="#000" stroke-width="1" stroke-dasharray="4 4"/>`);
    const route = s.closed ? [...p, p[0]] : p;
    let d = `M${f(p[0][0])},${f(p[0][1])}`;
    for (let i = 0; i < route.length - 1; i++) {
      const [a, b, c, e] = [route[i - 1] ?? route[i], route[i], route[i + 1], route[i + 2] ?? route[i + 1]];
      d += l.curved ? ` C${f(b[0] + (c[0] - a[0]) / 6)},${f(b[1] + (c[1] - a[1]) / 6)} ${f(c[0] - (e[0] - b[0]) / 6)},${f(c[1] - (e[1] - b[1]) / 6)} ${f(c[0])},${f(c[1])}` : ` L${f(c[0])},${f(c[1])}`;
      if (s.arrows) { const m = [(b[0] + c[0]) / 2, (b[1] + c[1]) / 2], n = Math.hypot(c[0] - b[0], c[1] - b[1]) || 1; if (!l.curved || p.length === 2) out.push(line(m[0], m[1], m[0] + ((c[0] - b[0]) / n) * 7, m[1] + ((c[1] - b[1]) / n) * 7, HEAD)); }
    }
    out.push(`<path d="${d}" fill="none" stroke="#000" stroke-width="2.4"${l.dash ? ' stroke-dasharray="8 5"' : ''}/>`);
    l.names.forEach((name, i) => {
      if (!name) return;
      const dx = p[i][0] - middle[0], dy = p[i][1] - middle[1], n = Math.hypot(dx, dy) || 1, onX = Math.abs(p[i][1] - ax) < 1, onY = Math.abs(p[i][0] - ay) < 1;
      // The numbers stand left of one axis and below the other, so names there go to the free side.
      const [x, y] = onX && onY ? [-14, 14] : onY ? [16, -12] : onX ? [12, -14] : [(dx / n) * 17, ((dy / n) || -1) * 17];
      out.push(`<circle cx="${f(p[i][0])}" cy="${f(p[i][1])}" r="4" fill="#000"/>`, text(p[i][0] + x, p[i][1] + y, name, 18));
    });
    if (l.label) { const end = p[p.length - 1]; out.push(text(Math.min(W - 8, end[0] + 6), end[1] - 14, l.label, 16, end[0] + wide(l.label, 16) > W - 14 ? 'end' : 'start')); }
  }
  return page(W, H, out.join(''));
}

function barSvg(s: BarSpec): string {
  const long = Math.max(...s.labels.map((l) => wide(l, 15))), n = s.values.length, slot = Math.max(46, Math.min(90, 460 / n));
  const turn = long > slot - 4, L = 76, T = 34, B = (turn ? Math.min(120, long * 0.75 + 22) : 32) + (s.xLabel ? 26 : 6), W = L + slot * n + 34, H = 270 + T + B;
  const step = niceStep(Math.max(...s.values), 6), top = Math.ceil(Math.max(...s.values) / step - 1e-9) * step, base = H - B, y = (v: number) => base - (v / top) * 270, out: string[] = [];
  for (let v = step; v <= top + step / 1e3; v += step) out.push(`<line x1="${L}" y1="${f(y(v))}" x2="${W - 20}" y2="${f(y(v))}" stroke="#bbb" stroke-width="1"/>`, text(L - 8, y(v), shown(v), 15, 'end'));
  out.push(text(L - 8, base, '0', 15, 'end'));
  s.values.forEach((v, i) => {
    const x = L + slot * i + slot * 0.2, mid = L + slot * (i + 0.5);
    out.push(`<rect x="${f(x)}" y="${f(y(v))}" width="${f(slot * 0.6)}" height="${f(base - y(v))}" fill="url(#hatch)" stroke="#000" stroke-width="1.8"/>`);
    if (s.showValues) out.push(text(mid, y(v) - 11, shown(v), 15));
    out.push(turn ? text(mid + 4, base + 14, s.labels[i], 15, 'end', ` transform="rotate(-40 ${f(mid + 4)} ${f(base + 14)})"`) : text(mid, base + 17, s.labels[i], 15));
  });
  out.push(line(L, base, W - 14, base), line(L, base, L, T - 12));
  if (s.xLabel) out.push(text((L + W) / 2, H - 14, s.xLabel, 17));
  if (s.yLabel) out.push(text(18, base - 135, s.yLabel, 17, 'middle', ` transform="rotate(-90 18 ${f(base - 135)})"`));
  return page(Math.round(W), Math.round(H), out.join(''));
}

function pieSvg(s: PieSpec): string {
  const sum = s.values.reduce((a, b) => a + b, 0), R = 125, W = 560, H = 340, cx = W / 2, cy = H / 2, out: string[] = [];
  let at = -Math.PI / 2;
  const what = (v: number) => (s.show === 'none' ? '' : s.show === 'value' ? shown(v) : s.show === 'degrees' ? `${shown(Math.round((v / sum) * 3600) / 10)}°` : `${shown(Math.round((v / sum) * 1000) / 10)}%`);
  s.values.forEach((v, i) => {
    const turn = (v / sum) * Math.PI * 2, mid = at + turn / 2;
    if (v < sum) out.push(line(cx, cy, cx + R * Math.cos(at), cy + R * Math.sin(at)));
    const right = Math.cos(mid) >= 0, x = cx + (R + 14) * Math.cos(mid), y = cy + (R + 14) * Math.sin(mid), inside = turn > 0.45;
    out.push(text(x, y, inside || !what(v) ? s.labels[i] : `${s.labels[i]} (${what(v)})`, 16, Math.abs(Math.cos(mid)) < 0.15 ? 'middle' : right ? 'start' : 'end'));
    if (inside && what(v)) out.push(text(cx + R * 0.62 * Math.cos(mid), cy + R * 0.62 * Math.sin(mid), what(v), 16));
    at += turn;
  });
  out.unshift(`<circle cx="${cx}" cy="${cy}" r="${R}" fill="none" stroke="#000" stroke-width="2"/>`);
  return page(W, H, out.join(''));
}

const ground = (x1: number, x2: number, y: number) => {
  let d = '';
  for (let x = x1 + 8; x <= x2; x += 12) d += `M${f(x)},${f(y)} l-8,8 `;
  return `<path d="${d}" stroke="#000" stroke-width="1.2"/>`;
};
const load = (x: number, y: number, name: string) => {
  const w = Math.max(44, wide(name, 17) + 14);
  return `<rect x="${f(x - w / 2)}" y="${f(y)}" width="${f(w)}" height="38" fill="#fff" stroke="#000" stroke-width="2"/>${text(x, y + 19, name, 17)}`;
};

function inclineSvg(s: InclineSpec): string {
  const a = (s.angle * Math.PI) / 180, long = Math.min(360, 250 / Math.sin(a)), base = long * Math.cos(a), high = long * Math.sin(a);
  // The mass on the rope hangs clear of the wedge.
  const box = Math.max(44, wide(s.hanging, 17) + 14), away = Math.max(12, (box / 2 - 8 + 6 * Math.sin(a)) / Math.cos(a));
  const top = s.hanging ? 46 + away * Math.sin(a) : 40, over = s.hanging ? away * Math.cos(a) + box + 30 : 30, X = 46, W = Math.max(300, base + X + over), H = top + high + 44, y0 = top + high;
  // Along the slope (u) and away from it (v).
  const at = (u: number, v: number) => [X + u * Math.cos(a) - v * Math.sin(a), y0 - u * Math.sin(a) - v * Math.cos(a)] as [number, number];
  const poly = (p: [number, number][]) => `<polygon points="${p.map((q) => q.map(f).join(',')).join(' ')}" fill="#fff" stroke="#000" stroke-width="2"/>`;
  const w = Math.max(54, wide(s.mass, 17) + 16), h = 40, m = long * 0.5, out: string[] = [];
  out.push(poly([[X, y0], [X + base, y0], [X + base, y0 - high]]), line(X - 26, y0, W - 14, y0), ground(X - 26, W - 14, y0));
  const r = Math.max(Math.min(56, base * 0.3), Math.min(base * 0.5, 22 / Math.tan(a))), e = [X + r * Math.cos(a), y0 - r * Math.sin(a)];
  out.push(`<path d="M${f(X + r)},${f(y0)} A${f(r)},${f(r)} 0 0 0 ${f(e[0])},${f(e[1])}" fill="none" stroke="#000" stroke-width="1.6"/>`);
  out.push(text(X + (r + 12) * Math.cos(a / 2), y0 - (r + 12) * Math.sin(a / 2), s.angleLabel, 17, 'start'));
  if (s.rough) for (let u = 14; u < long - 6; u += 13) { const [p, q] = [at(u, 0), at(u - 5, -7)]; out.push(line(p[0], p[1], q[0], q[1], ' stroke-opacity=".7"')); }
  out.push(poly([at(m - w / 2, 0), at(m + w / 2, 0), at(m + w / 2, h), at(m - w / 2, h)]));
  const c = at(m, h / 2);
  out.push(text(c[0], c[1], s.mass, 17, 'middle', ` transform="rotate(${f(-s.angle)} ${f(c[0])} ${f(c[1])})"`));
  if (s.hanging) {
    const p = at(long + away, h / 2 - 14), R = 14, on = at(long + away, h / 2), from = at(m + w / 2, h / 2);
    out.push(line(X + base, y0 - high, p[0], p[1]), `<circle cx="${f(p[0])}" cy="${f(p[1])}" r="${R}" fill="#fff" stroke="#000" stroke-width="2"/><circle cx="${f(p[0])}" cy="${f(p[1])}" r="2.5"/>`);
    out.push(line(from[0], from[1], on[0], on[1]), line(p[0] + R, p[1], p[0] + R, p[1] + high * 0.45), load(p[0] + R, p[1] + high * 0.45, s.hanging));
  }
  if (s.force !== 'none') {
    const [p, q] = s.force === 'up' ? [at(m + w / 2, h / 2), at(m + w / 2 + 62, h / 2)] : s.force === 'down' ? [at(m - w / 2, h / 2), at(m - w / 2 - 56, h / 2)] : [[at(m - w / 2, h / 2)[0] - 72, at(m - w / 2, h / 2)[1]] as [number, number], at(m - w / 2, h / 2)];
    const name = s.force === 'horizontal' ? [p[0] + 14, p[1] - 15] : [q[0] - 14 * Math.sin(a), q[1] - 16];
    out.push(line(p[0], p[1], q[0], q[1], HEAD), text(name[0], name[1], s.forceLabel, 18));
  }
  return page(Math.round(W), Math.round(H), out.join(''));
}

function pulleySvg(s: PulleySpec): string {
  const wheel = (x: number, y: number, r: number) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff" stroke="#000" stroke-width="2"/><circle cx="${x}" cy="${y}" r="3"/>`;
  if (s.type === 'hanging') {
    const x = 170, y = 92, R = Math.max(34, (Math.max(44, wide(s.left, 17) + 14) + Math.max(44, wide(s.right, 17) + 14)) / 4 + 8);
    let hang = '';
    for (let i = 0; i < 12; i++) hang += `M${90 + i * 14},26 l8,-8 `;
    return page(340, 330, `<path d="${hang}" stroke="#000" stroke-width="1.2"/>${line(84, 26, 256, 26)}${line(x, 26, x, y)}${wheel(x, y, R)}${line(x - R, y, x - R, 230)}${line(x + R, y, x + R, 190)}${load(x - R, 230, s.left)}${load(x + R, 190, s.right)}`);
  }
  const w = Math.max(60, wide(s.left, 17) + 18), top = 120, edge = 330;
  let rough = '';
  if (s.rough) for (let x = 44; x < edge; x += 12) rough += `M${x},${top} l-7,8 `;
  return page(460, 330, `${line(30, top, edge, top)}${line(edge, top, edge, 290)}${line(60, top, 60, 290)}${rough ? `<path d="${rough}" stroke="#000" stroke-width="1.2"/>` : ''}${line(edge, top, edge + 22, top - 4)}`
    + `<rect x="110" y="${top - 42}" width="${f(w)}" height="42" fill="#fff" stroke="#000" stroke-width="2"/>${text(110 + w / 2, top - 21, s.left, 17)}`
    + `${wheel(edge + 22, top - 4, 17)}${line(110 + w, top - 21, edge + 22, top - 21)}${line(edge + 39, top - 4, edge + 39, 200)}${load(edge + 39, 200, s.right)}${line(20, 290, 440, 290)}${ground(20, 440, 290)}`);
}

export function chartSvg(s: ChartSpec): string {
  switch (s.kind) {
    case 'plot': return plotSvg(s);
    case 'bar': return barSvg(s);
    case 'pie': return pieSvg(s);
    case 'incline': return inclineSvg(s);
    case 'pulley': return pulleySvg(s);
  }
}
