/**
 * Ray diagrams for a thin lens or a spherical mirror (Class 10 style), drawn exactly from the lens / mirror
 * formula so the rays always meet at the right image:
 *   ray 1: parallel to the principal axis, then through (or as if from) the focus;
 *   ray 2: through the optical centre O (lens) or to the pole P (mirror, reflected symmetrically).
 * (The ray through C or F is not used: with the object at C or F it would never meet the mirror.)
 * Mirrors reflect at the flat plane through P, as textbook diagrams do. Virtual rays and images are dashed.
 * World units: focal length = 1, object height = 1. Object on the left, lens / mirror at x = 0.
 */

import type { RayDevice, RayPosition } from "./diagramKind.ts";

export type { RayDevice, RayPosition };
export { guessRay } from "./diagramKind.ts";
export type RayShow = "object" | "incident" | "full";

export interface RaySpec {
  kind: "ray";
  device: RayDevice;
  position: RayPosition;
  /** object only (student draws), incident rays (student completes), or the full diagram with the image. */
  show: RayShow;
  labels: boolean;
}

/** Object distance (in focal lengths) for each position. */
const DISTANCE: Record<RayPosition, number> = { beyond2F: 2.6, at2F: 2, between: 1.5, atF: 1, inside: 0.55 };

/** Positions that make sense for each device, with their textbook names. */
export function rayPositions(device: RayDevice): { value: RayPosition; label: string }[] {
  const lens = device.endsWith("lens");
  const twoF = lens ? "2F₁" : "C";
  const centre = lens ? "O" : "P";
  if (device === "concave_lens" || device === "convex_mirror") {
    // The image is always virtual, upright and smaller: two distances are enough.
    return [
      { value: "beyond2F", label: `Far from the ${lens ? "lens" : "mirror"}` },
      { value: "inside", label: lens ? "Between F₁ and O" : "Close to the mirror" },
    ];
  }
  return [
    { value: "beyond2F", label: `Beyond ${twoF}` },
    { value: "at2F", label: `At ${twoF}` },
    { value: "between", label: `Between ${lens ? "F₁" : "F"} and ${twoF}` },
    { value: "atF", label: `At ${lens ? "F₁" : "F"}` },
    { value: "inside", label: `Between ${lens ? "F₁" : "F"} and ${centre}` },
  ];
}

export const RAY_DEVICE_LABEL: Record<RayDevice, string> = {
  convex_lens: "Convex lens",
  concave_lens: "Concave lens",
  concave_mirror: "Concave mirror",
  convex_mirror: "Convex mirror",
};

type Pt = { x: number; y: number };
/** A straight piece of a ray; `virtual` pieces are dashed (extensions behind a lens / mirror). */
export interface RaySegment {
  a: Pt;
  b: Pt;
  virtual?: boolean;
  /** Draw a direction arrow on this piece. */
  arrow?: boolean;
}

export interface RayGeometry {
  objectX: number;
  /** null when the image is at infinity (object at F). */
  image: { x: number; h: number; real: boolean } | null;
  /** Incident pieces (object to lens / mirror). */
  incident: RaySegment[];
  /** Pieces after the lens / mirror, ending at `reach` (they are extended to the picture edge when drawn). */
  outgoing: { from: Pt; dir: Pt }[];
  /** Dashed extensions behind the lens / mirror to a virtual image (or back to the focus). */
  virtual: RaySegment[];
}

/** Where the image forms and which rays to draw, in world units (f = 1, object height = 1). */
export function rayGeometry(device: RayDevice, position: RayPosition): RayGeometry {
  let d = DISTANCE[position];
  // The "at F / at 2F" style positions are only offered for converging devices; diverging ones use far / near.
  if ((device === "concave_lens" || device === "convex_mirror") && position !== "inside") d = 2.5;
  const h = 1;
  const tip: Pt = { x: -d, y: h };
  const hit1: Pt = { x: 0, y: h }; // ray 1 meets the lens / mirror
  const hit2: Pt = { x: 0, y: 0 }; // ray 2 through O / to P
  const incident: RaySegment[] = [
    { a: tip, b: hit1, arrow: true },
    { a: tip, b: hit2, arrow: true },
  ];
  const outgoing: RayGeometry["outgoing"] = [];
  const virtual: RaySegment[] = [];
  let image: RayGeometry["image"] = null;

  if (device === "convex_lens") {
    // Ray 1 through F₂ (1, 0); ray 2 straight on.
    outgoing.push({ from: hit1, dir: { x: 1, y: -h } }, { from: hit2, dir: { x: d, y: -h } });
    if (Math.abs(d - 1) > 1e-9) {
      const v = d / (d - 1); // real image on the right when d > 1, virtual on the left when d < 1
      image = { x: v, h: (-h * v) / d, real: d > 1 };
      if (!image.real) virtual.push({ a: hit1, b: { x: image.x, y: image.h }, virtual: true }, { a: hit2, b: { x: image.x, y: image.h }, virtual: true });
    }
  } else if (device === "concave_lens") {
    // Ray 1 bends away as if it came from F₁ (-1, 0); ray 2 straight on. Image always virtual.
    outgoing.push({ from: hit1, dir: { x: 1, y: h } }, { from: hit2, dir: { x: d, y: -h } });
    const v = -d / (d + 1);
    image = { x: v, h: (-h * v) / d, real: false };
    virtual.push({ a: hit1, b: { x: -1, y: 0 }, virtual: true });
  } else if (device === "concave_mirror") {
    // Ray 1 reflects through F (-1, 0); ray 2 reflects at P symmetrically about the axis.
    outgoing.push({ from: hit1, dir: { x: -1, y: -h } }, { from: hit2, dir: { x: -d, y: -h } });
    if (Math.abs(d - 1) > 1e-9) {
      const v = d / (d - 1);
      image = { x: -v, h: (-h * v) / d, real: d > 1 };
      if (!image.real) virtual.push({ a: hit1, b: { x: image.x, y: image.h }, virtual: true }, { a: hit2, b: { x: image.x, y: image.h }, virtual: true });
    }
  } else {
    // Convex mirror: ray 1 reflects as if from F behind the mirror (1, 0); ray 2 symmetric at P.
    outgoing.push({ from: hit1, dir: { x: -1, y: h } }, { from: hit2, dir: { x: -d, y: -h } });
    const v = d / (d + 1);
    image = { x: v, h: (h * v) / d, real: false };
    virtual.push({ a: hit1, b: { x: 1, y: 0 }, virtual: true }, { a: hit2, b: { x: image.x, y: image.h }, virtual: true });
  }
  return { objectX: -d, image, incident, outgoing, virtual };
}

// ------------------------------------------------------------------ drawing

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const r2 = (n: number) => (Math.round(n * 100) / 100).toString();
const FONT = `font-family="Times New Roman, Times, serif"`;

export function raySvg(spec: RaySpec): string {
  const W = 680, H = 380, padX = 28, padTop = 34, padBottom = 34;
  const lens = spec.device.endsWith("lens");
  const g = rayGeometry(spec.device, spec.position);
  const full = spec.show === "full";

  // Horizontal extent: object, both foci / centre of curvature, the image, and room behind a mirror.
  const xs = [g.objectX, -2, lens ? 2 : 0.6];
  if (g.image && full) xs.push(g.image.x);
  if (spec.device === "convex_mirror") xs.push(2);
  const xMin = Math.min(...xs) - 0.45, xMax = Math.max(...xs) + 0.45;
  const hMax = Math.max(1, g.image && full ? Math.abs(g.image.h) : 1) * 1.25;
  const X = (x: number) => padX + ((x - xMin) / (xMax - xMin)) * (W - 2 * padX);
  const axisY = padTop + (H - padTop - padBottom) / 2;
  const sy = (H / 2 - padTop) / hMax;
  const Y = (y: number) => axisY - y * sy;

  const parts: string[] = [];
  const line = (a: Pt, b: Pt, dashed = false, width = 1.6) =>
    `<line x1="${r2(X(a.x))}" y1="${r2(Y(a.y))}" x2="${r2(X(b.x))}" y2="${r2(Y(b.y))}" stroke="#000" stroke-width="${width}"${dashed ? ` stroke-dasharray="6 5"` : ""}/>`;
  /** Labels follow the "labels" switch; `always` is for notes that are part of the figure. */
  const text = (x: number, y: number, s: string, opts: { size?: number; italic?: boolean; always?: boolean } = {}) =>
    spec.labels || opts.always
      ? `<text x="${r2(x)}" y="${r2(y)}" ${FONT} font-size="${opts.size ?? 15}" text-anchor="middle" dominant-baseline="middle"${opts.italic ? ` font-style="italic"` : ""} fill="#000">${esc(s)}</text>`
      : "";
  /** A small filled arrowhead in the middle of a ray piece, pointing along it. */
  const arrow = (a: Pt, b: Pt) => {
    const ax = X(a.x), ay = Y(a.y), bx = X(b.x), by = Y(b.y);
    const len = Math.hypot(bx - ax, by - ay);
    if (len < 24) return "";
    const ux = (bx - ax) / len, uy = (by - ay) / len;
    const mx = ax + (bx - ax) * 0.55, my = ay + (by - ay) * 0.55;
    const s = 7;
    const p1 = `${r2(mx + ux * s)},${r2(my + uy * s)}`;
    const p2 = `${r2(mx - ux * s - uy * s * 0.6)},${r2(my - uy * s + ux * s * 0.6)}`;
    const p3 = `${r2(mx - ux * s + uy * s * 0.6)},${r2(my - uy * s - ux * s * 0.6)}`;
    return `<polygon points="${p1} ${p2} ${p3}" fill="#000"/>`;
  };
  /** The point where a ray from `from` along `dir` leaves the picture (left or right edge). */
  const toEdge = (from: Pt, dir: Pt): Pt => {
    const tx = dir.x > 0 ? (xMax - from.x) / dir.x : dir.x < 0 ? (xMin - from.x) / dir.x : Infinity;
    // Stop rays at the top / bottom of the picture so their arrows stay visible.
    const yLimit = hMax * 1.08;
    const ty = dir.y > 0 ? (yLimit - from.y) / dir.y : dir.y < 0 ? (-yLimit - from.y) / dir.y : Infinity;
    const t = Math.min(tx, ty);
    return { x: from.x + dir.x * t, y: from.y + dir.y * t };
  };

  parts.push(`<defs><clipPath id="rd"><rect x="0" y="${padTop - 22}" width="${W}" height="${H - padTop - padBottom + 44}"/></clipPath></defs>`);
  // Principal axis.
  parts.push(`<line x1="${padX - 10}" y1="${r2(axisY)}" x2="${W - padX + 10}" y2="${r2(axisY)}" stroke="#000" stroke-width="1.2"/>`);

  // Lens or mirror at x = 0.
  const x0 = X(0);
  const apTop = Y(hMax * 0.92), apBottom = Y(-hMax * 0.92);
  if (spec.device === "convex_lens") {
    parts.push(`<path d="M${r2(x0)},${r2(apTop)} Q${r2(x0 + 16)},${r2(axisY)} ${r2(x0)},${r2(apBottom)} Q${r2(x0 - 16)},${r2(axisY)} ${r2(x0)},${r2(apTop)} Z" fill="#eef4fb" stroke="#000" stroke-width="1.6"/>`);
  } else if (spec.device === "concave_lens") {
    parts.push(`<path d="M${r2(x0 - 11)},${r2(apTop)} L${r2(x0 + 11)},${r2(apTop)} Q${r2(x0 + 2)},${r2(axisY)} ${r2(x0 + 11)},${r2(apBottom)} L${r2(x0 - 11)},${r2(apBottom)} Q${r2(x0 - 2)},${r2(axisY)} ${r2(x0 - 11)},${r2(apTop)} Z" fill="#eef4fb" stroke="#000" stroke-width="1.6"/>`);
  } else {
    // Mirror: a shallow arc through P (concave curves towards the object), hatched on the back.
    // A shallow curve: the rays reflect at the plane through P, so a deep curve would leave a visible gap.
    const bend = spec.device === "concave_mirror" ? -5 : 5;
    parts.push(`<path d="M${r2(x0 + bend)},${r2(apTop)} Q${r2(x0 - bend)},${r2(axisY)} ${r2(x0 + bend)},${r2(apBottom)}" fill="none" stroke="#000" stroke-width="2.4"/>`);
    for (let y = apTop + 6; y < apBottom - 2; y += 11) {
      // On the curve: y is linear in the Bézier parameter t because P sits halfway between the ends.
      const t = (y - apTop) / (apBottom - apTop);
      const xs2 = (1 - t) * (1 - t) * (x0 + bend) + 2 * (1 - t) * t * (x0 - bend) + t * t * (x0 + bend);
      parts.push(`<line x1="${r2(xs2)}" y1="${r2(y)}" x2="${r2(xs2 + 9)}" y2="${r2(y - 7)}" stroke="#000" stroke-width="1"/>`);
    }
  }

  // Points on the axis. Where the object or image stands on a point (at 2F, at C, at F), the point's name moves
  // to the side, clear of "B" and of the image arrow.
  const feet = [g.objectX, ...(full && g.image ? [g.image.x] : [])].map(X);
  const footBelow = (x: number) => feet.some((f) => Math.abs(f - X(x)) < 18);
  const mark = (x: number, label: string) => {
    parts.push(`<line x1="${r2(X(x))}" y1="${r2(axisY - 4)}" x2="${r2(X(x))}" y2="${r2(axisY + 4)}" stroke="#000" stroke-width="1.4"/>`);
    parts.push(text(X(x) + (footBelow(x) ? 24 : 0), axisY + 17, label, { size: 14, italic: true }));
  };
  if (lens) {
    mark(-2, "2F₁");
    mark(-1, "F₁");
    mark(1, "F₂");
    mark(2, "2F₂");
    parts.push(text(x0 + 10, axisY + 17, "O", { size: 14, italic: true }));
  } else if (spec.device === "concave_mirror") {
    mark(-2, "C");
    mark(-1, "F");
    parts.push(text(x0 + 12, axisY + 17, "P", { size: 14, italic: true }));
  } else {
    mark(1, "F");
    mark(2, "C");
    parts.push(text(x0 - 12, axisY + 17, "P", { size: 14, italic: true }));
  }

  // Object AB (B on the axis, A at the tip).
  const obj = (x: number, h: number, labelTop: string, labelFoot: string, dashed: boolean) => {
    const sx = X(x), top = Y(h);
    const dir = h >= 0 ? 1 : -1;
    parts.push(`<line x1="${r2(sx)}" y1="${r2(axisY)}" x2="${r2(sx)}" y2="${r2(top)}" stroke="#000" stroke-width="2.6"${dashed ? ` stroke-dasharray="5 4"` : ""}/>`);
    parts.push(`<polygon points="${r2(sx)},${r2(top - dir * 2)} ${r2(sx - 6)},${r2(top + dir * 10)} ${r2(sx + 6)},${r2(top + dir * 10)}" fill="#000"/>`);
    parts.push(text(sx, top - dir * 13, labelTop, { size: 15, italic: true }));
    parts.push(text(sx, axisY + (h >= 0 ? 17 : -15), labelFoot, { size: 15, italic: true }));
  };
  obj(g.objectX, 1, "A", "B", false);

  // Rays.
  const rays: string[] = [];
  if (spec.show !== "object") {
    for (const s of g.incident) {
      rays.push(line(s.a, s.b));
      if (s.arrow) rays.push(arrow(s.a, s.b));
    }
  }
  if (full) {
    for (const o of g.outgoing) {
      const end = toEdge(o.from, o.dir);
      rays.push(line(o.from, end));
      rays.push(arrow(o.from, end));
    }
    for (const v of g.virtual) rays.push(line(v.a, v.b, true, 1.3));
  }
  parts.push(`<g clip-path="url(#rd)">${rays.join("")}</g>`);

  if (full) {
    if (g.image) obj(g.image.x, g.image.h, "A′", "B′", !g.image.real);
    else parts.push(text(W / 2, H - 12, "Image at infinity (the refracted / reflected rays are parallel)", { size: 13, always: true }));
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="#fff"/>${parts.join("")}</svg>`;
}
