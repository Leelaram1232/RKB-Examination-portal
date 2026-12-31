/**
 * Diagrams drawn by code from a few numbers. figures.ts, figureHints.ts, circuitDiagram.ts, rayDiagram.ts and diagramKind.ts are
 * the same files as in the RKB app (src/lib/questionPaper); fix a drawing in both places.
 */
import { compileExpr, figureSvg, svgToJpeg, triangleValid, type FigureSpec } from './figures.ts';
import { cleanSketch, sketchSvg, type SketchSpec } from './sketch.ts';
import { chartSvg, cleanChart, type ChartSpec } from './charts.ts';

export type AnyFigure = FigureSpec | SketchSpec | ChartSpec;
export { svgToJpeg };

const oneOf = <T extends string>(v: unknown, list: readonly T[], otherwise: T): T => (list.includes(v as T) ? (v as T) : otherwise);

/** Turns the AI's figure into one that can be drawn, or null. Missing settings get plain defaults. */
export function cleanFigure(raw: unknown): AnyFigure | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const n = (v: unknown, d: number) => (v != null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : d);
  const s = (v: unknown, d = '') => (typeof v === 'string' || typeof v === 'number' ? String(v).replace(/\$/g, '').slice(0, 80) : d);
  let spec: AnyFigure | null = null;
  switch (r.kind) {
    case 'sketch': spec = cleanSketch(r); break;
    case 'plot': case 'bar': case 'pie': case 'incline': case 'pulley': spec = cleanChart(r); break;
    case 'graph': {
      const functions = (Array.isArray(r.functions) ? r.functions : []).map((x) => s(x)).filter(Boolean).slice(0, 3);
      const xMin = n(r.xMin, -5), xMax = n(r.xMax, 5);
      if (!functions.length || xMin >= xMax) return null;
      try { functions.forEach(compileExpr); } catch { return null; }
      spec = { kind: 'graph', functions, xMin, xMax, grid: r.grid === true, points: s(r.points), xLabel: s(r.xLabel), yLabel: s(r.yLabel) };
      if (r.yMin != null && r.yMax != null && n(r.yMin, 0) < n(r.yMax, 0)) Object.assign(spec, { yMin: n(r.yMin, 0), yMax: n(r.yMax, 0) });
      break;
    }
    case 'triangle': {
      const [a, b, c] = [n(r.a, 0), n(r.b, 0), n(r.c, 0)];
      if (!triangleValid(a, b, c)) return null;
      const l = Array.isArray(r.labels) && r.labels.length === 3 ? r.labels.map((x) => s(x)) : ['A', 'B', 'C'];
      spec = { kind: 'triangle', a, b, c, labels: l as [string, string, string], showSides: r.showSides === true, unit: s(r.unit), markRight: r.markRight === true };
      break;
    }
    case 'circle':
      spec = { kind: 'circle', center: s(r.center, 'O'), radiusLabel: s(r.radiusLabel), showRadius: r.showRadius !== false, showDiameter: r.showDiameter === true, chord: s(r.chord), tangent: s(r.tangent) };
      break;
    case 'numberline':
      if (n(r.from, 0) >= n(r.to, 0)) return null;
      spec = { kind: 'numberline', from: n(r.from, 0), to: n(r.to, 10), step: n(r.step, 1), marks: s(r.marks) };
      break;
    case 'rectangle':
      if (n(r.length, 0) <= 0 || n(r.breadth, 0) <= 0) return null;
      spec = { kind: 'rectangle', length: n(r.length, 1), breadth: n(r.breadth, 1), labels: s(r.labels, 'ABCD'), unit: s(r.unit), showSides: r.showSides === true, diagonal: r.diagonal === true };
      break;
    case 'ray':
      if (!['convex_lens', 'concave_lens', 'concave_mirror', 'convex_mirror'].includes(String(r.device))) return null;
      spec = {
        kind: 'ray', device: r.device as 'convex_lens', labels: true,
        position: oneOf(r.position, ['beyond2F', 'at2F', 'between', 'atF', 'inside'] as const, 'between'),
        show: 'object', // the full diagram would give the answer away
      };
      break;
    case 'circuit': {
      const count = n(r.count, 0);
      if (count < 1 || count > 4) return null;
      spec = {
        kind: 'circuit', cells: n(r.cells, 1), voltage: s(r.voltage), count, labels: s(r.labels),
        arrangement: oneOf(r.arrangement, ['series', 'parallel'] as const, 'series'),
        load: oneOf(r.load, ['resistor', 'bulb'] as const, 'resistor'),
        ammeter: r.ammeter === true, voltmeter: oneOf(r.voltmeter, ['none', 'loads', 'first', 'battery'] as const, 'none'),
        key: oneOf(r.key, ['none', 'open', 'closed'] as const, 'none'), rheostat: r.rheostat === true, arrows: r.arrows === true,
      };
      break;
    }
  }
  if (!spec) return null;
  try { drawFigure(spec); } catch { return null; }
  return spec;
}

export function drawFigure(spec: AnyFigure): string {
  switch (spec.kind) {
    case 'sketch': return sketchSvg(spec);
    case 'plot': case 'bar': case 'pie': case 'incline': case 'pulley': return chartSvg(spec);
    default: return figureSvg(spec);
  }
}
