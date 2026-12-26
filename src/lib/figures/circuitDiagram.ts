/**
 * Circuit diagrams in Class 10 textbook style: a cell or battery, a key, resistors or bulbs in series or in
 * parallel, an ammeter in series and a voltmeter across the loads, the first load or the battery, and an
 * optional rheostat. Standard symbols, straight wires meeting at right angles, junction dots, + / - marks.
 *
 * Layout: the battery and key sit on the bottom wire, the ammeter on the left wire, the loads on the top
 * wire (parallel branches stack upwards), the voltmeter above the loads or below the battery. The cell's
 * long plate (+) is on the left, so conventional current flows left along the bottom wire, up the left,
 * right along the top and down the right; the meters' + terminals face the current.
 */
import type { CircuitLoad } from "./diagramKind.ts";

export type { CircuitLoad };

export interface CircuitSpec {
  kind: "circuit";
  /** Number of cells in the battery (1 to 4). */
  cells: number;
  /** Printed under the battery, e.g. "6 V" (empty = nothing). */
  voltage: string;
  arrangement: "series" | "parallel";
  load: CircuitLoad;
  /** How many resistors / bulbs (1 to 4). */
  count: number;
  /** Labels of the loads, comma separated: "2 Ω, 3 Ω" or "R1, R2" (a bare number gets Ω). Empty = R₁, R₂ … */
  labels: string;
  ammeter: boolean;
  voltmeter: "none" | "loads" | "first" | "battery";
  key: "none" | "open" | "closed";
  rheostat: boolean;
  /** Arrows for the direction of (conventional) current. */
  arrows: boolean;
}

const SUB = "₀₁₂₃₄₅₆₇₈₉";
const sub = (n: number) => String(n).split("").map((d) => SUB[Number(d)]).join("");
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const r2 = (n: number) => (Math.round(n * 100) / 100).toString();
const FONT = `font-family="Times New Roman, Times, serif"`;

/** The printed label of load i. */
export function loadLabel(spec: Pick<CircuitSpec, "labels" | "load">, i: number): string {
  const typed = (spec.labels || "").split(/[,;]/).map((s) => s.trim())[i] || "";
  if (!typed) return spec.load === "bulb" ? `B${sub(i + 1)}` : `R${sub(i + 1)}`;
  // "3" -> "3 Ω"; "R1" -> "R₁"; "R1 = 3" -> "R₁ = 3 Ω".
  let s = typed.replace(/\b([RB])(\d)\b/g, (_, l: string, d: string) => `${l}${sub(Number(d))}`).replace(/\bohms?\b/gi, "Ω");
  if (spec.load === "resistor" && /(^|=\s*)\d+(\.\d+)?$/.test(s)) s = `${s} Ω`;
  return s.slice(0, 16);
}

export function circuitSvg(input: CircuitSpec): string {
  const spec: CircuitSpec = {
    ...input,
    cells: Math.min(4, Math.max(1, Math.round(input.cells) || 1)),
    count: Math.min(4, Math.max(1, Math.round(input.count) || 1)),
    // "Across the first load" means nothing different in parallel: every branch has the same voltage.
    voltmeter: input.arrangement === "parallel" && input.voltmeter === "first" ? "loads" : input.voltmeter,
  };
  const n = spec.count;
  const parallel = spec.arrangement === "parallel" && n > 1;
  const W = 680;
  const XL = 90, XR = 590;
  const ROW = 64; // between parallel branches
  const VM = 66; // from the top wire up to a voltmeter
  const branches = parallel ? n : 1;
  const vmAbove = spec.voltmeter === "loads" || spec.voltmeter === "first";
  const Y0 = 54 + (branches - 1) * ROW + (vmAbove ? VM : 0); // the loop's top wire
  const YB = Y0 + 176; // bottom wire
  const H = YB + (spec.voltmeter === "battery" ? VM + 46 : 50);

  const parts: string[] = [];
  const wires: string[] = [];
  const line = (x1: number, y1: number, x2: number, y2: number, w = 2) =>
    `<line x1="${r2(x1)}" y1="${r2(y1)}" x2="${r2(x2)}" y2="${r2(y2)}" stroke="#000" stroke-width="${w}" stroke-linecap="round"/>`;
  const text = (x: number, y: number, s: string, size = 15, italic = false) =>
    s ? `<text x="${r2(x)}" y="${r2(y)}" ${FONT} font-size="${size}" text-anchor="middle" dominant-baseline="middle"${italic ? ` font-style="italic"` : ""} fill="#000">${esc(s)}</text>` : "";
  const dot = (x: number, y: number) => `<circle cx="${r2(x)}" cy="${r2(y)}" r="3.6" fill="#000"/>`;
  /** Filled arrowhead at (x, y) pointing along (dx, dy). */
  const arrow = (x: number, y: number, dx: number, dy: number) => {
    const s = 7;
    return `<polygon points="${r2(x + dx * s)},${r2(y + dy * s)} ${r2(x - dx * s - dy * s * 0.7)},${r2(y - dy * s + dx * s * 0.7)} ${r2(x - dx * s + dy * s * 0.7)},${r2(y - dy * s - dx * s * 0.7)}" fill="#000"/>`;
  };

  // ---- symbols (horizontal, centred at cx, cy; each returns its drawing and its half width)
  type Sym = { half: number; svg: string };
  const resistor = (cx: number, cy: number): Sym => {
    const half = 30, peaks = 6, amp = 8;
    const pts = [`${r2(cx - half)},${r2(cy)}`];
    for (let i = 0; i < peaks; i++) {
      const x = cx - half + ((i + 0.5) * 2 * half) / peaks;
      pts.push(`${r2(x)},${r2(cy + (i % 2 ? amp : -amp))}`);
    }
    pts.push(`${r2(cx + half)},${r2(cy)}`);
    return { half, svg: `<polyline points="${pts.join(" ")}" fill="none" stroke="#000" stroke-width="2" stroke-linejoin="round"/>` };
  };
  const bulb = (cx: number, cy: number): Sym => {
    const r = 14, d = r * 0.7;
    return {
      half: r,
      svg: `<circle cx="${r2(cx)}" cy="${r2(cy)}" r="${r}" fill="#fff" stroke="#000" stroke-width="2"/>` + line(cx - d, cy - d, cx + d, cy + d) + line(cx - d, cy + d, cx + d, cy - d),
    };
  };
  const meter = (cx: number, cy: number, letter: string, plus: "left" | "bottom"): Sym => {
    const r = 15;
    const p = plus === "left" ? text(cx - r - 7, cy - 12, "+", 14) : text(cx - 13, cy + r + 4, "+", 14);
    return { half: r, svg: `<circle cx="${r2(cx)}" cy="${r2(cy)}" r="${r}" fill="#fff" stroke="#000" stroke-width="2"/>` + text(cx, cy + 1, letter, 17) + p };
  };
  const battery = (cx: number, cy: number): Sym => {
    const k = spec.cells, gap = 9, step = 20;
    const half = (k * step - (step - gap)) / 2 + 2;
    let s = "";
    for (let i = 0; i < k; i++) {
      const x = cx - half + 2 + i * step;
      s += line(x, cy - 18, x, cy + 18, 2); // long plate (+)
      s += line(x + gap, cy - 9, x + gap, cy + 9, 4.5); // short plate (-)
      if (i < k - 1) s += line(x + gap, cy, x + step, cy, 2);
    }
    s += text(cx - half - 2, cy - 26, "+", 15) + text(cx + half + 2, cy - 26, "−", 15);
    if (spec.voltage.trim()) s += text(cx, cy + 32, spec.voltage.trim().slice(0, 12), 15);
    return { half, svg: s };
  };
  const keySym = (cx: number, cy: number, closed: boolean): Sym => {
    const half = 20;
    const a = cx - 14, b = cx + 14;
    const lever = closed ? line(a, cy, b - 4, cy - 1) : line(a, cy, b - 2, cy - 15);
    return {
      half,
      svg:
        line(cx - half, cy, a - 3.5, cy) + line(b + 3.5, cy, cx + half, cy) +
        `<circle cx="${r2(a)}" cy="${r2(cy)}" r="3.5" fill="#fff" stroke="#000" stroke-width="1.8"/><circle cx="${r2(b)}" cy="${r2(cy)}" r="3.5" fill="#fff" stroke="#000" stroke-width="1.8"/>` +
        lever + text(cx, cy - 26, "K", 15, true),
    };
  };
  const rheostat = (cx: number, cy: number): Sym => {
    const r = resistor(cx, cy);
    return { half: r.half, svg: r.svg + line(cx - 22, cy + 16, cx + 20, cy - 16, 1.6) + arrow(cx + 21, cy - 17, 0.8, -0.6) + text(cx, cy + 26, "Rh", 14, true) };
  };
  const loadSym = (cx: number, cy: number) => (spec.load === "bulb" ? bulb(cx, cy) : resistor(cx, cy));

  /** A horizontal wire from xa to xb (xa < xb) with symbols on it: wire pieces between them. */
  const hWire = (xa: number, xb: number, y: number, syms: { cx: number; sym: Sym }[]) => {
    let x = xa;
    for (const { cx, sym } of [...syms].sort((p, q) => p.cx - q.cx)) {
      if (cx - sym.half > x) wires.push(line(x, y, cx - sym.half, y));
      parts.push(sym.svg);
      x = cx + sym.half;
    }
    if (xb > x) wires.push(line(x, y, xb, y));
  };

  // ---- bottom wire: battery, key, rheostat
  const bottom: { cx: number; sym: Sym }[] = [];
  const batteryX = XL + 140;
  bottom.push({ cx: batteryX, sym: battery(batteryX, YB) });
  if (spec.key !== "none") bottom.push({ cx: XL + 300, sym: keySym(XL + 300, YB, spec.key === "closed") });
  if (spec.rheostat) bottom.push({ cx: XL + 410, sym: rheostat(XL + 410, YB) });
  hWire(XL, XR, YB, bottom);

  // ---- left wire: ammeter (its + faces the battery's + side, at the bottom)
  const ym = (Y0 + YB) / 2;
  if (spec.ammeter) {
    const m = meter(XL, ym, "A", "bottom");
    wires.push(line(XL, Y0, XL, ym - m.half), line(XL, ym + m.half, XL, YB));
    parts.push(m.svg);
  } else {
    wires.push(line(XL, Y0, XL, YB));
  }
  // ---- right wire
  wires.push(line(XR, Y0, XR, YB));

  // ---- loads on the top wire
  const labels: string[] = [];
  let loadsLeft: number, loadsRight: number;
  let firstLeft = 0, firstRight = 0;
  if (!parallel) {
    const span = XR - XL - 120;
    const syms = Array.from({ length: n }, (_, i) => {
      const cx = XL + 60 + ((i + 0.5) * span) / n + (n === 1 ? 0 : 0);
      return { cx, sym: loadSym(cx, Y0) };
    });
    hWire(XL, XR, Y0, syms);
    syms.forEach((s, i) => labels.push(text(s.cx, Y0 + (spec.load === "bulb" ? 28 : 24), loadLabel(spec, i), 15, true)));
    loadsLeft = syms[0].cx - syms[0].sym.half - 14;
    loadsRight = syms[n - 1].cx + syms[n - 1].sym.half + 14;
    firstLeft = syms[0].cx - syms[0].sym.half - 8;
    firstRight = syms[0].cx + syms[0].sym.half + 8;
  } else {
    const PL = XL + 150, PR = XR - 150, mid = (PL + PR) / 2;
    wires.push(line(XL, Y0, PL, Y0), line(PR, Y0, XR, Y0));
    const topBranch = Y0 - (n - 1) * ROW;
    wires.push(line(PL, Y0, PL, topBranch), line(PR, Y0, PR, topBranch));
    for (let i = 0; i < n; i++) {
      const y = Y0 - i * ROW;
      hWire(PL, PR, y, [{ cx: mid, sym: loadSym(mid, y) }]);
      labels.push(text(mid, y + (spec.load === "bulb" ? 27 : 23), loadLabel(spec, i), 15, true));
    }
    parts.push(dot(PL, Y0), dot(PR, Y0));
    loadsLeft = PL - 34;
    loadsRight = PR + 34;
  }

  // ---- voltmeter
  if (spec.voltmeter !== "none") {
    let a: number, b: number, yWire: number, yMeter: number;
    if (spec.voltmeter === "battery") {
      const bat = bottom[0];
      a = bat.cx - bat.sym.half - 22;
      b = bat.cx + bat.sym.half + 22;
      yWire = YB;
      yMeter = YB + VM;
    } else {
      const top = parallel ? Y0 - (n - 1) * ROW : Y0;
      [a, b] = spec.voltmeter === "first" && !parallel ? [firstLeft, firstRight] : [loadsLeft, loadsRight];
      yWire = Y0;
      yMeter = top - VM + (spec.voltmeter === "first" && !parallel ? 14 : 0);
    }
    const m = meter((a + b) / 2, yMeter, "V", "left");
    wires.push(line(a, yWire, a, yMeter), line(b, yWire, b, yMeter), line(a, yMeter, (a + b) / 2 - m.half, yMeter), line((a + b) / 2 + m.half, yMeter, b, yMeter));
    parts.push(m.svg, dot(a, yWire), dot(b, yWire));
  }

  // ---- current direction (conventional: out of +, left along the bottom, up, right along the top, down)
  const arrows: string[] = [];
  if (spec.arrows) {
    arrows.push(arrow(XL + 34, Y0, 1, 0)); // top, going right
    arrows.push(arrow(XR, (Y0 + YB) / 2, 0, 1)); // right, going down
    arrows.push(arrow(XR - 34, YB, -1, 0)); // bottom, going left
    arrows.push(arrow(XL, YB - 26, 0, -1)); // left, going up
    arrows.push(text(XL + 34, Y0 - 16, "I", 15, true));
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="#fff"/>${wires.join("")}${parts.join("")}${labels.join("")}${arrows.join("")}</svg>`;
}
