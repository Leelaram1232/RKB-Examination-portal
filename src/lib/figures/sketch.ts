/**
 * Free-form line diagrams (inclined planes, P-V graphs, forces, optics, structures) made of a few simple shapes.
 * The AI only sends numbers and labels; the drawing is done here, so no markup from the AI ever reaches the page.
 * Coordinates: x 0 to 100 (left to right), y 0 to 70 (top to bottom).
 */
export type SketchItem =
  | { t: 'line' | 'arrow'; x1: number; y1: number; x2: number; y2: number; dash?: boolean }
  | { t: 'circle'; x: number; y: number; r: number; fill?: boolean }
  | { t: 'rect'; x: number; y: number; w: number; h: number }
  | { t: 'poly' | 'curve'; points: [number, number][]; closed?: boolean; dash?: boolean }
  | { t: 'text'; x: number; y: number; s: string };
export interface SketchSpec { kind: 'sketch'; items: SketchItem[] }

const K = 6; // pixels per unit
const MAX_ITEMS = 60;
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Accepts only known shapes with real numbers inside the drawing area; null when nothing usable is left. */
export function cleanSketch(raw: unknown): SketchSpec | null {
  const items = (raw as { items?: unknown })?.items;
  if (!Array.isArray(items)) return null;
  const out: SketchItem[] = [];
  const num = (v: unknown, max: number) => {
    const n = typeof v === 'string' && v.trim() === '' ? NaN : Number(v);
    if (v == null || !Number.isFinite(n) || n < -5 || n > max + 5) throw new Error('outside the drawing');
    return Math.min(max, Math.max(0, n));
  };
  try {
    for (const i of items.slice(0, MAX_ITEMS) as Record<string, unknown>[]) {
      const t = i?.t;
      if (t === 'line' || t === 'arrow') out.push({ t, x1: num(i.x1, 100), y1: num(i.y1, 70), x2: num(i.x2, 100), y2: num(i.y2, 70), dash: i.dash === true });
      else if (t === 'circle') out.push({ t, x: num(i.x, 100), y: num(i.y, 70), r: num(i.r, 50), fill: i.fill === true });
      else if (t === 'rect') out.push({ t, x: num(i.x, 100), y: num(i.y, 70), w: num(i.w, 100), h: num(i.h, 70) });
      else if (t === 'text') out.push({ t, x: num(i.x, 100), y: num(i.y, 70), s: String(i.s ?? '').replace(/\$/g, '').slice(0, 30) });
      else if ((t === 'poly' || t === 'curve') && Array.isArray(i.points) && i.points.length > 1) {
        out.push({ t, points: i.points.slice(0, 40).map((p) => [num(p?.[0], 100), num(p?.[1], 70)] as [number, number]), closed: i.closed === true, dash: i.dash === true });
      } else return null; // a missing shape would make the diagram wrong
    }
  } catch {
    return null;
  }
  return out.some((i) => i.t !== 'text') ? { kind: 'sketch', items: out } : null;
}

export function sketchSvg(spec: SketchSpec): string {
  const f = (n: number) => String(Math.round(n * K * 10) / 10);
  const pen = (dash?: boolean) => `fill="none" stroke="#000" stroke-width="2"${dash ? ' stroke-dasharray="7 5"' : ''}`;
  const body = spec.items.map((i) => {
    switch (i.t) {
      case 'line':
      case 'arrow':
        return `<line x1="${f(i.x1)}" y1="${f(i.y1)}" x2="${f(i.x2)}" y2="${f(i.y2)}" ${pen(i.dash)}${i.t === 'arrow' ? ' marker-end="url(#ah)"' : ''}/>`;
      case 'circle':
        return `<circle cx="${f(i.x)}" cy="${f(i.y)}" r="${f(i.r)}" ${i.fill ? 'fill="#000"' : pen()}/>`;
      case 'rect':
        return `<rect x="${f(i.x)}" y="${f(i.y)}" width="${f(i.w)}" height="${f(i.h)}" ${pen()}/>`;
      case 'text':
        return `<text x="${f(i.x)}" y="${f(i.y)}" font-family="Times New Roman, serif" font-size="26" text-anchor="middle" dominant-baseline="middle" fill="#000">${esc(i.s)}</text>`;
      case 'poly':
        return `<${i.closed ? 'polygon' : 'polyline'} points="${i.points.map(([x, y]) => `${f(x)},${f(y)}`).join(' ')}" ${pen(i.dash)}/>`;
      case 'curve':
        return `<path d="${smooth(i.points, f)}" ${pen(i.dash)}/>`;
    }
  });
  const W = 100 * K + 40, H = 70 * K + 40;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="-20 -20 ${W} ${H}"><defs><marker id="ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="#000"/></marker></defs><rect x="-20" y="-20" width="${W}" height="${H}" fill="#fff"/>${body.join('')}</svg>`;
}

/** A smooth curve through every point (Catmull-Rom as Bezier pieces). */
function smooth(p: [number, number][], f: (n: number) => string): string {
  let d = `M${f(p[0][0])},${f(p[0][1])}`;
  for (let i = 0; i < p.length - 1; i++) {
    const [a, b, c, e] = [p[i - 1] ?? p[i], p[i], p[i + 1], p[i + 2] ?? p[i + 1]];
    d += ` C${f(b[0] + (c[0] - a[0]) / 6)},${f(b[1] + (c[1] - a[1]) / 6)} ${f(c[0] - (e[0] - b[0]) / 6)},${f(c[1] - (e[1] - b[1]) / 6)} ${f(c[0])},${f(c[1])}`;
  }
  return d;
}
