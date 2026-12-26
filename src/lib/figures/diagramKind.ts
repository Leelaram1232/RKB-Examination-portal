/**
 * Says when a question's figure is a circuit, ray diagram, apparatus, map or biology drawing: the
 * maths Draw tool cannot make those, so the teacher adds a picture. Kept apart from figures.ts so the
 * question card can use it without loading the drawing code.
 */

/** What the figure is, in a few words, when it is not a maths figure; "" when Draw it can make it. */
export function notDrawable(text: string | undefined): string {
  const s = (text || "").toLowerCase();
  if (!s.trim()) return "";
  const kinds: [RegExp, string][] = [
    [/\bcircuit|ammeter|voltmeter|resistor|rheostat|galvanometer|battery|bulbs?\b|\bkey\b.*\bcircuit|వలయ|परिपथ/, "circuit diagram"],
    [/ray diagram|\brays?\s+of\s+light|incident ray|refracted ray|reflected ray|light ray|\blens\b|\blenses\b|\bmirror|\bprism|image formed|focal point|principal axis/, "ray diagram"],
    [/magnetic field|field lines|solenoid|\bmagnet\b|electric motor|generator|dynamo/, "physics diagram"],
    [/apparatus|experiment(al)? set ?-?up|test tube|beaker|flask|burner|thermometer|pulley|spring balance/, "apparatus diagram"],
    [/\bmap\b|outline map|పటం|मानचित्र|नक्शा/, "map"],
    [/heart|kidney|nephron|neuron|brain|\beye\b|\bear\b|digestive|respiratory|alimentary|skeleton|flower|stomata|\bleaf\b|root hair|plant cell|animal cell|cell (?:wall|membrane)|chloroplast|mitochondri|\borgans?\b/, "biology diagram"],
    [/molecule|electron dot|atom(ic)? structure|bohr|orbit/, "chemistry diagram"],
  ];
  for (const [re, what] of kinds) if (re.test(s)) return what;
  return "";
}

export type RayDevice = "convex_lens" | "concave_lens" | "concave_mirror" | "convex_mirror";
export type RayPosition = "beyond2F" | "at2F" | "between" | "atF" | "inside";

/** Where the object is, from "object 15 cm from ... focal length 10 cm" (or radius of curvature 20 cm). */
function positionFromDistances(s: string): RayPosition | null {
  const focal = s.match(/focal length[^.\d]{0,20}(\d+(?:\.\d+)?)\s*cm/);
  const radius = s.match(/radius of curvature[^.\d]{0,20}(\d+(?:\.\d+)?)\s*cm/);
  const f = focal ? Number(focal[1]) : radius ? Number(radius[1]) / 2 : NaN;
  if (!(f > 0)) return null;
  // Look for the object's distance with the focal length / radius taken out, so it is not read twice.
  const rest = s.replace(/(?:focal length|radius of curvature)[^.\d]{0,20}\d+(?:\.\d+)?\s*cm/g, " ");
  const obj = rest.match(/object[^.]{0,60}?(\d+(?:\.\d+)?)\s*cm|(\d+(?:\.\d+)?)\s*cm (?:in front of|away from|from) (?:the |a |an )?(?:convex|concave|lens|mirror)/);
  const u = obj ? Number(obj[1] ?? obj[2]) : NaN;
  if (!(u > 0)) return null;
  const near = (a: number, b: number) => Math.abs(a - b) <= 0.02 * b;
  if (near(u, f)) return "atF";
  if (near(u, 2 * f)) return "at2F";
  return u < f ? "inside" : u < 2 * f ? "between" : "beyond2F";
}

export interface RayGuess {
  device: RayDevice;
  position: RayPosition;
  /** The position was read from the question (not the beyond-2F default): safe to draw without asking. */
  sure: boolean;
}

/** A single lens or mirror ray diagram this tool can draw (not a prism, glass slab, eye or combination). */
export function guessRay(text: string | undefined): RayGuess | null {
  const s = (text || "").toLowerCase();
  if (!s.trim() || /prism|slab|\beye\b|retina|combination|two lenses|telescope|microscope|periscope/.test(s)) return null;
  const device: RayDevice | null = /convex lens|converging lens/.test(s)
    ? "convex_lens"
    : /concave lens|diverging lens/.test(s)
      ? "concave_lens"
      : /concave mirror/.test(s)
        ? "concave_mirror"
        : /convex mirror/.test(s)
          ? "convex_mirror"
          : null;
  if (!device) return null;
  let position: RayPosition = "beyond2F";
  let sure = true;
  const measured = positionFromDistances(s);
  if (measured) position = measured;
  else if (/between\s+(?:f1?|f₁|focus)\s+and\s+(?:o|p|the (?:optical )?cent(?:re|er)|pole|lens|mirror)|between (?:the )?(?:pole|optical cent(?:re|er)) and (?:the )?f|less than (?:the )?focal length/.test(s)) position = "inside";
  else if (/between\s+(?:f1?|f₁|focus)\s+and\s+(?:2f1?|2f₁|c\b|cent(?:re|er) of curvature)/.test(s)) position = "between";
  else if (/\bat\s+(?:2f1?|2f₁|c\b|the cent(?:re|er) of curvature)/.test(s)) position = "at2F";
  else if (/\bat\s+(?:the\s+)?(?:f1?\b|f₁|focus|principal focus)/.test(s)) position = "atF";
  else if (/beyond\s+(?:2f1?|2f₁|c\b|cent(?:re|er) of curvature)|(?:very )?far (?:away )?from|at infinity/.test(s)) position = "beyond2F";
  else sure = false;
  // A concave lens or convex mirror always gives the same kind of image, so its position is never in doubt.
  if (device === "concave_lens" || device === "convex_mirror") {
    if (position !== "inside") position = "beyond2F";
    sure = true;
  }
  return { device, position, sure };
}

export type CircuitLoad = "resistor" | "bulb";

export interface CircuitGuess {
  arrangement: "series" | "parallel";
  load: CircuitLoad;
  count: number;
  labels: string;
  voltage: string;
  ammeter: boolean;
  voltmeter: "none" | "loads" | "first" | "battery";
  key: "none" | "open" | "closed";
  rheostat: boolean;
  /** The loads (how many, how joined, their values) were read from the question, not defaulted. */
  sure: boolean;
}

const WORD_NUM: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
const NUM = String.raw`\d+(?:\.\d+)?`;

/** Question text as plain lower-case words: TeX ($2\,\Omega$, \text{V}) undone, "ohm" written Ω, lists given units. */
function circuitText(text: string): string {
  let s = text
    .replace(/\\(?:text|mathrm|rm|mathit)\s*\{([^{}]*)\}/g, "$1")
    .replace(/\\Omega\b/g, "Ω")
    .replace(/\\[,;:! ]|~/g, " ")
    .replace(/[$\\{}]/g, " ")
    .toLowerCase()
    .replace(/ω/g, "Ω") // toLowerCase turns Ω into ω
    .replace(new RegExp(String.raw`(\d)\s*ohms?\b`, "g"), "$1 Ω")
    .replace(/\s+/g, " ");
  // "2, 3 and 6 Ω" -> "2 Ω, 3 Ω and 6 Ω" (the unit written once for a list).
  const list = new RegExp(String.raw`(${NUM})(\s*(?:,\s*and|,|and|&)\s*)(?=${NUM}\s*Ω)`, "g");
  for (let i = 0; i < 4; i++) {
    const next = s.replace(list, "$1 Ω$2");
    if (next === s) break;
    s = next;
  }
  return s;
}

/**
 * A simple battery - key - resistors / bulbs - meters circuit this tool can draw, read from the question
 * (null for motors, generators, galvanometers, diodes, mixed series-parallel, V-I graphs ...).
 */
export function guessCircuit(text: string | undefined): CircuitGuess | null {
  const s = circuitText(text || "");
  if (!s.trim()) return null;
  if (!/circuit|resistor|resistance|bulb|ammeter|voltmeter|rheostat|ohm'?s law|\bcell\b|battery/.test(s)) return null;
  if (/motor|generator|dynamo|galvanometer|diode|transistor|capacitor|solenoid|magnet|transformer|potentiometer|wheatstone|series[- ]parallel|\bgraph\b|\bplot\b/.test(s)) return null;
  // "in series with the battery / ammeter" says nothing about how the loads are joined.
  const joins = s.replace(/\bin series with (?:a |an |the )?(?:\d+(?:\.\d+)? v )?(?:battery|cells?|ammeter|key|plug key|switch)\b/g, "");
  const parallel = /\bparallel\b/.test(joins);
  // With nothing in parallel, "in series with the battery" puts every load in series too.
  const series = /\bseries\b/.test(joins) || (!parallel && /\bin series with\b/.test(s));
  if (series && parallel) return null; // mixed series-parallel, or a comparison of the two
  const load: CircuitLoad = /bulb|lamp/.test(s) && !/resistor/.test(s) ? "bulb" : "resistor";
  const arrangement = parallel ? "parallel" : "series";

  // (Not "across the 3 Ω resistor" / "through the 3 Ω": those name a load already counted.)
  const named = s.replace(new RegExp(String.raw`\b(?:across|through|in) (?:the )?${NUM}\s*Ω`, "g"), "");
  const values = [...named.matchAll(new RegExp(String.raw`(${NUM})\s*Ω`, "g"))].map((m) => `${m[1]} Ω`);
  // "three resistors", "two identical 6 Ω resistors": the stated number wins over the values found.
  const said = s.match(new RegExp(String.raw`\b(\d|one|two|three|four|five|six)\s+(?:identical\s+|equal\s+|similar\s+)?(?:${NUM}\s*Ω\s+)?(?:resistors|resistances|bulbs|lamps)\b`));
  const stated = said ? Number(said[1]) || WORD_NUM[said[1]] || 0 : 0;
  let count: number;
  let labels: string[] = [];
  if (stated) {
    count = stated;
    if (values.length === stated) labels = values;
    else if (values.length === 1) labels = Array(stated).fill(values[0]); // "three resistors of 6 Ω each"
  } else if (values.length) {
    count = values.length;
    labels = values;
  } else count = arrangement === "parallel" ? 2 : 1;
  const countSure = stated ? stated <= 4 && (values.length <= 1 || values.length === stated) : values.length > 0 && values.length <= 4;
  if (count > 4) labels = [];
  count = Math.min(4, Math.max(1, count));
  const sure = countSure && (count === 1 || series || parallel);

  const volt = s.match(new RegExp(String.raw`(${NUM})\s*(?:v|volts?)\b`));
  let voltmeter: CircuitGuess["voltmeter"] = "loads";
  if (!/voltmeter/.test(s)) voltmeter = "none";
  else if (/voltmeter[^.]*\b(?:across|between) (?:the )?(?:(?:two )?(?:terminals|ends) of (?:the )?)?(?:\d+(?:\.\d+)? v )?(?:battery|cells?)\b|voltmeter[^.]*\bterminals of (?:the )?(?:battery|cells?)\b/.test(s)) voltmeter = "battery";
  else if (arrangement === "series" && count > 1) {
    // "voltmeter across the 3 Ω resistor": put that one first and measure across it.
    const across = s.match(new RegExp(String.raw`voltmeter[^.]*\bacross (?:the )?(?:(${NUM}) Ω|(first|one of|r1|r₁)\b)`));
    if (across?.[2]) voltmeter = "first";
    else if (across?.[1]) {
      const at = labels.indexOf(`${across[1]} Ω`);
      if (at >= 0) {
        labels = [labels[at], ...labels.slice(0, at), ...labels.slice(at + 1)];
        voltmeter = "first";
      }
    }
  }
  return {
    arrangement,
    load,
    count,
    labels: labels.slice(0, count).join(", "),
    voltage: volt ? `${volt[1]} V` : "",
    ammeter: /ammeter|current (?:through|in|flowing)|measure (?:the )?current/.test(s),
    voltmeter,
    key: /\b(key|switch)\b/.test(s) ? (/\b(open|off)\b/.test(s) ? "open" : "closed") : "none",
    rheostat: /rheostat|variable resist/.test(s),
    sure,
  };
}

/**
 * The circuit from a question's diagram note and its text. A note usually repeats the question's values, so
 * the loads come from one of them (the note first), never both added up; meters, key and voltage from either.
 */
export function guessCircuitFrom(note: string | undefined, text: string | undefined): CircuitGuess | null {
  const both = guessCircuit([note, text].filter((x) => x?.trim()).join(". "));
  if (!both) return null; // a motor, a graph, mixed series-parallel ... anywhere in either
  const n = guessCircuit(note), q = guessCircuit(text);
  if (n?.sure && q?.sure && (n.count !== q.count || n.arrangement !== q.arrangement || n.load !== q.load)) return { ...n, sure: false };
  const main = n?.sure ? n : q?.sure ? q : null;
  if (!main) return { ...(n ?? q ?? both), sure: false };
  const other = main === n ? q : n;
  let labels = main.labels;
  let voltmeter = main.voltmeter;
  if (voltmeter === "none" && other && other.voltmeter !== "none") {
    voltmeter = other.voltmeter;
    if (voltmeter === "first") {
      // The other one named the load the voltmeter is across: find it among these labels.
      const target = other.labels.split(", ")[0];
      const list = labels ? labels.split(", ") : [];
      const at = target ? list.indexOf(target) : -1;
      if (at > 0) labels = [list[at], ...list.slice(0, at), ...list.slice(at + 1)].join(", ");
      else if (at < 0 && list.length) voltmeter = "loads";
      if (main.arrangement !== "series" || main.count < 2) voltmeter = "loads";
    }
  }
  return {
    ...main,
    labels,
    voltmeter,
    voltage: main.voltage || other?.voltage || "",
    ammeter: main.ammeter || !!other?.ammeter,
    key: main.key !== "none" ? main.key : other?.key ?? "none",
    rheostat: main.rheostat || !!other?.rheostat,
    sure: true,
  };
}

/**
 * notDrawable's answer, except "" for the kinds Draw it makes: a single lens / mirror ray diagram and a
 * simple cell - key - resistors / bulbs - meters circuit. text is the question's note and text together.
 */
export function drawItBlocks(what: string, text: string | undefined): string {
  if (what === "ray diagram" && guessRay(text)) return "";
  if (what === "circuit diagram" && guessCircuit(text)) return "";
  return what;
}

/** The question asks the student to draw the circuit, so a drawn circuit on the paper gives the answer away. */
export function asksToDrawCircuit(text: string | undefined): boolean {
  return /\b(draw|sketch)\b[^.?]*\bcircuit|\bcircuit diagram\b[^.?]*\b(draw|sketch)\b/i.test(text || "");
}
