import type { Observation } from './proctorRules';

/**
 * Playing instead of writing: hand signs, making faces or laughing, moving around, eyes closed.
 * Only for the record, with a picture and a video. It never counts as a warning, because a camera cannot know what a gesture means.
 * Pure rules, no browser parts, so they can be tested. All of them need several looks: thinking with a hand on the
 * chin, one yawn, one smile or sitting down differently is normal.
 */
export type PlayType = 'Hand Signs' | 'Making Faces' | 'Moving Around' | 'Eyes Closed';
export interface Play { type: PlayType; details: string }

/** What the hand model calls them. A closed fist is not here: people rest their head on it. */
export const SIGNS: Record<string, string> = {
  Victory: 'Two fingers up', Thumb_Up: 'Thumb up', Thumb_Down: 'Thumb down', Pointing_Up: 'One finger up', ILoveYou: 'Thumb, first and little finger up', Open_Palm: 'Open hand held up',
};

const AGAIN_MS = 2 * 60_000;
const START_MS = 10_000; // sitting down
const HAND_LOOKS = 4, HAND_HITS = 2;
const FACES_MS = 20_000, FACES = 5, LAUGH_HITS = 4;
const MOVE_LOOKS = 10, MOVE_SUM = 5, MOVE_STEP = 0.3, MOVE_STEPS = 6;
const CLOSED_MS = 15_000;

export function createPlayRules() {
  let start: number | null = null;
  const told: Partial<Record<PlayType, number>> = {};
  let hands: (string | null)[] = [];
  let was: Record<string, boolean> = {}, faces: number[] = [], laughs: number[] = [];
  let place: { x: number; y: number } | null = null, steps: number[] = [];
  let closedSince: number | null = null;

  return {
    update(o: Observation): Play[] {
      start ??= o.t;
      const out: Play[] = [];
      const tell = (type: PlayType, details: string) => {
        if (o.t - start! < START_MS || o.t - (told[type] ?? -Infinity) < AGAIN_MS) return;
        told[type] = o.t;
        out.push({ type, details });
      };

      if (o.hand !== undefined) {
        hands = [...hands, o.hand].slice(-HAND_LOOKS);
        const sign = o.hand && SIGNS[o.hand] ? o.hand : null;
        if (sign && hands.filter((h) => h === sign).length >= HAND_HITS) { tell('Hand Signs', SIGNS[sign]); hands = []; }
      }

      const f = o.expression;
      if (o.faces === 1 && f) {
        // Each time a strong expression begins
        const now: Record<string, boolean> = { open: f.open > (was.open ? 0.35 : 0.55), kiss: f.kiss > (was.kiss ? 0.6 : 0.85), side: f.side > (was.side ? 0.35 : 0.55), smile: f.smile > (was.smile ? 0.45 : 0.7) };
        for (const k of Object.keys(now)) if (now[k] && !was[k]) faces.push(o.t);
        was = now;
        if (f.smile > 0.6 && f.open > 0.3) laughs.push(o.t);
        faces = faces.filter((t) => o.t - t < FACES_MS);
        laughs = laughs.filter((t) => o.t - t < FACES_MS / 2);
        if (laughs.length >= LAUGH_HITS) { tell('Making Faces', 'Laughing'); laughs = []; }
        if (faces.length >= FACES) { tell('Making Faces', `${faces.length} strong expressions in ${FACES_MS / 1000} seconds`); faces = []; }

        // Looking down half closes the eyes, so only with the head up.
        const closed = f.closed > 0.65 && (o.pitch === undefined || o.pitch < 0.62);
        if (!closed) closedSince = null;
        else if (o.t - (closedSince ??= o.t) >= CLOSED_MS) tell('Eyes Closed', `For ${CLOSED_MS / 1000} seconds or longer`);
      } else { closedSince = null; was = {}; }

      if (o.faces === 1 && o.place) {
        // In widths of the face, so it is the same near and far from the camera.
        if (place) steps = [...steps, Math.hypot(o.place.x - place.x, o.place.y - place.y) / Math.max(o.place.width, 0.05)].slice(-MOVE_LOOKS);
        place = o.place;
        if (steps.filter((s) => s > MOVE_STEP).length >= MOVE_STEPS && steps.reduce((a, b) => a + b, 0) >= MOVE_SUM) { tell('Moving Around', 'The head moved to and fro for several seconds'); steps = []; }
      } else { place = null; steps = steps.slice(-MOVE_LOOKS + 1); }
      return out;
    },
  };
}
