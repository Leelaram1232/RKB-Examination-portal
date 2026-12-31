/**
 * Draws a question's diagram from its own words when the AI sent none: a lens or mirror, a simple circuit, a triangle, a
 * rectangle, a graph or a number line whose numbers the question gives. Same idea as autoFigure.ts in the RKB app.
 * Anything less certain gives null, and the teacher adds a picture.
 */
import { guessFigure } from './figureHints.ts';
import { guessCircuitFrom, guessRay, notDrawable } from './diagramKind.ts';
import { cleanFigure, type AnyFigure } from './index.ts';

const GIVEN = /\b(shown|given (?:graph|figure|number line|diagram)|the graph (?:shows|given)|observe|(?:from|in) the (?:graph|figure|adjoining)|adjoining)\b/i;
/** The question asks for a side that the drawing would print. */
const FINDS_SIDE = /\b(find|calculate|determine|what is|how long)\b[^.?]*\b(hypotenuse|third side|length|breadth|width|side [A-Za-z]{2}\b|diagonal)/i;

export function autoFigure(text: string, note = ''): AnyFigure | null {
  const hint = [note, text].filter(Boolean).join('. '), what = notDrawable(hint), ray = guessRay(hint);
  if (ray) return ray.sure ? cleanFigure({ kind: 'ray', device: ray.device, position: ray.position }) : null;
  if (what === 'circuit diagram') {
    const c = guessCircuitFrom(note, text);
    if (!c?.sure) return null;
    const volts = parseFloat(c.voltage);
    return cleanFigure({ kind: 'circuit', ...c, cells: volts > 0 ? Math.min(4, Math.max(1, Math.round(volts / 1.5))) : 1 });
  }
  if (what) return null;
  const g = guessFigure(text);
  if (g?.kind === 'triangle' && !FINDS_SIDE.test(text)) return cleanFigure({ kind: 'triangle', ...g.patch });
  if (g?.kind === 'rectangle' && g.patch.length && g.patch.breadth && !FINDS_SIDE.test(text)) return cleanFigure({ kind: 'rectangle', ...g.patch });
  if (g?.kind === 'graph' && GIVEN.test(text)) return cleanFigure({ kind: 'graph', ...g.patch });
  if (g?.kind === 'numberline' && g.patch.marks && GIVEN.test(text)) return cleanFigure({ kind: 'numberline', ...g.patch });
  return null;
}
