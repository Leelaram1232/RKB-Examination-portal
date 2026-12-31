/**
 * A prompt to paste into an outside image maker (ChatGPT, Gemini, Copilot) for a diagram that cannot be drawn here.
 * Made on this computer, without AI. Same idea as imagePrompt.ts in the RKB app, for entrance exams.
 */
import { withoutTables } from '../../../supabase/functions/_shared/tables.ts';
import { notDrawable } from './diagramKind.ts';

const STYLE: Record<string, string> = {
  'circuit diagram': 'Use the standard textbook circuit symbols (cell or battery, resistor as a zigzag, capacitor as two parallel lines, ammeter as a circle with A, voltmeter as a circle with V, key). Wires are straight lines that meet at right angles. Write the values next to the parts.',
  'ray diagram': 'Draw the principal axis as a straight horizontal line and the lens, mirror or prism with its standard symbol. Rays are thin straight lines with small arrowheads. The object is an upright arrow standing on the axis.',
  'physics diagram': 'Use the standard textbook style for physics figures: thin straight lines, arrowheads for field lines and currents, N and S marked on magnets.',
  'apparatus diagram': 'Draw the set-up as simple 2D side-view line art like an NCERT textbook figure, with clean outlines.',
  map: 'Draw a clean outline map with thin borders only. Marked places are small dots with a letter.',
  'biology diagram': 'Draw it as a clean NCERT style line drawing: simple outlines, light stippling only where needed, every part clearly separated.',
  'chemistry diagram': 'Draw it in the standard textbook style for chemistry figures, with correct bonds, charges and element symbols.',
};
const IDENTIFY = /\b(label|identify|name the|name of the|which part|what is (?:marked|labelled)|parts? (?:marked|labelled))\b/i;
const SIGNS: Record<string, string> = {
  Omega: 'Ω', omega: 'ω', mu: 'μ', theta: 'θ', alpha: 'α', beta: 'β', gamma: 'γ', lambda: 'λ', pi: 'π', Delta: 'Δ', rho: 'ρ', phi: 'φ', sigma: 'σ', epsilon: 'ε', varepsilon: 'ε',
  times: '×', cdot: '·', div: '÷', degree: '°', circ: '°', rightarrow: '→', to: '→', infty: '∞', approx: '≈', le: '≤', leq: '≤', ge: '≥', geq: '≥', pm: '±', sin: 'sin', cos: 'cos', tan: 'tan',
};

/** LaTeX as plain words, for a tool that does not read it. */
export const plainMaths = (s: string) => withoutTables(s)
  .replace(/\^\{?\\circ\}?/g, '°').replace(/\\[dt]?frac\{([^{}]+)\}\{([^{}]+)\}/g, '($1)/($2)').replace(/\\sqrt\{([^{}]+)\}/g, '√($1)')
  .replace(/\\(?:text|mathrm|mathbf|vec|hat|bar|overline)\{([^{}]*)\}/g, '$1').replace(/\\[,;:! ]/g, ' ')
  .replace(/\\([a-zA-Z]+)/g, (_, w: string) => SIGNS[w] ?? '').replace(/[${}_]/g, '').replace(/\s+/g, ' ').trim();

export function imagePrompt(questionText: string, note = '', options: string[] = []): string {
  const question = plainMaths(questionText), what = plainMaths(note) || question, both = `${note} ${questionText}`, kind = notDrawable(both) || 'diagram';
  const choices = options.map(plainMaths).filter(Boolean);
  return [
    `Create a ${kind} for a printed entrance exam question paper (JEE Main, JEE Advanced, NEET or EAPCET style).`,
    '',
    `What to show: ${what}`,
    question !== what ? `The question it goes with (for context only, do not write it in the picture): "${question}"` : null,
    choices.length ? `The answer options (never show which one is right): ${choices.map((o, i) => `(${'ABCD'[i]}) ${o}`).join('; ')}` : null,
    '',
    'Style:',
    '- Black line drawing on a plain white background, like a figure in a printed textbook. No colour, no shading, no 3D, no shadows, no photo look.',
    '- Thin, even, clean lines, drawn as if with a ruler and compass.',
    STYLE[kind] ? `- ${STYLE[kind]}` : null,
    IDENTIFY.test(both)
      ? '- The student has to name the parts: point to each part with a thin straight line that ends in a letter (A, B, C, D). Do NOT write the names of the parts.'
      : '- Labels in a simple clear font, in English, readable when printed. Only the labels and values given above, spelled exactly the same.',
    '- Show only what the question gives. Do not show the answer or a result the student must work out.',
    '- No title, no caption, no question text, no border, no watermark, no logo.',
    '- Scientifically correct and to a sensible scale. Landscape, about 1200 x 800 pixels, with a small white margin.',
  ].filter((l) => l !== null).join('\n');
}
