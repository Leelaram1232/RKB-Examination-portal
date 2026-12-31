/**
 * Automatic proctoring rules (pure logic, no browser APIs — unit-testable).
 *
 * Turns per-frame observations from the on-device detector into escalating actions:
 *   nudge     -> reminder on the screen (NOT counted)
 *   accept    -> the student has to accept a warning (NOT counted, the first time it goes on)
 *   violation -> counted violation (existing max-violations policy applies)
 *   clear     -> condition resolved, hide the nudge
 *
 * A condition must PERSIST for a sensitivity-dependent time before anything happens,
 * so blinks, quick glances and single bad frames never trigger warnings.
 */

export type Sensitivity = 'strict' | 'moderate' | 'relaxed';
/** Things that are there or not there at one moment. */
type Held = 'no_face' | 'looking_away' | 'multiple_people' | 'phone';
export type Category = Held | 'looking_down_often';
/** Seen from the student's chair. */
export type Direction = 'left' | 'right' | 'up' | 'down';

export interface Observation {
  /** ms timestamp (monotonic) */
  t: number;
  faces: number;
  /** 0.5 = facing camera; from landmarks (only when faces === 1) */
  yaw?: number;
  /** ~0.5 = level; from landmarks (only when faces === 1) */
  pitch?: number;
  /** where the eyes look between the corners of the eyes, 0.5 = middle, more = to the right in the picture */
  gaze?: number;
  /** 0 black, 255 white */
  light?: number;
  /** people detected by the object detector (undefined when not run this frame) */
  persons?: number;
  /** phone detected by the object detector (undefined when not run this frame) */
  phone?: boolean;
  /** something that could be a phone, not sure enough: worth a look by the AI on the server */
  hint?: boolean;
  /** how clearly a phone or a second person is in this picture, 0 to 1 */
  sure?: number;
  /** middle of the face and its width, as shares of the picture */
  place?: { x: number; y: number; width: number };
  /** 0 to 1 each, for playRules.ts */
  expression?: { open: number; kiss: number; side: number; smile: number; closed: number };
  /** the sign a hand makes, null for none (undefined when not looked at in this picture) */
  hand?: string | null;
}

export interface ProctorAction {
  kind: 'nudge' | 'accept' | 'violation' | 'clear';
  category: Category;
  type: string;
  message: string;
  /** where the student looks instead of at the screen */
  where?: Direction;
  /** Seen by the AI on the server, so this computer cannot tell when it is over. */
  cloud?: boolean;
  /** clear: how long it lasted */
  lastedMs?: number;
}

/** For the reminder on the screen while it is open. */
export interface LiveState {
  /** what is wrong at this moment */
  now: Category[];
  /** 0 to 1: how near the open reminder is to a warning, by category */
  near: Partial<Record<Category, number>>;
  where?: Direction;
}

interface Profile {
  persistMs: Record<Held, number>;
  yawDev: number;
  pitchDev: number;
  phoneHits: number;
  /** so many looks down within DOWN_WINDOW_MS */
  downs: number;
}

export const PROFILES: Record<Sensitivity, Profile> = {
  strict: { persistMs: { no_face: 3000, looking_away: 3000, multiple_people: 1500, phone: 0 }, yawDev: 0.14, pitchDev: 0.11, phoneHits: 3, downs: 4 },
  moderate: { persistMs: { no_face: 5000, looking_away: 5000, multiple_people: 2000, phone: 0 }, yawDev: 0.18, pitchDev: 0.14, phoneHits: 3, downs: 6 },
  relaxed: { persistMs: { no_face: 8000, looking_away: 8000, multiple_people: 3000, phone: 0 }, yawDev: 0.22, pitchDev: 0.17, phoneHits: 4, downs: 9 },
};

const TEXT: Record<Category, { type: string; nudge: string; accept?: string; violation: string }> = {
  no_face: {
    type: 'Face Not Visible',
    nudge: "We can't see your face. Please sit in front of the camera.",
    accept: 'Your face was not visible for some time. Stay in front of the camera.',
    violation: 'Your face was not visible for too long. This has been recorded as a violation.',
  },
  looking_away: {
    type: 'Looking Away Detected',
    nudge: 'Please look at your screen.',
    accept: 'You looked away from the screen for some time. Keep looking at your screen.',
    violation: 'You kept looking away from the screen. This has been recorded as a violation.',
  },
  multiple_people: {
    type: 'Multiple People Detected',
    nudge: 'Only you may be visible in the camera.',
    violation: 'Another person was detected in the camera view. This has been recorded as a violation.',
  },
  looking_down_often: {
    type: 'Looking Down Often',
    nudge: 'You look down again and again. Keep your eyes on the screen.',
    accept: 'You looked down again and again. Keep your eyes on the screen.',
    violation: 'You went on looking down again and again. This has been recorded as a violation.',
  },
  phone: {
    type: 'Phone Detected',
    nudge: 'A phone is visible. Put it away now.',
    violation: 'A mobile phone was detected. This has been recorded as a violation.',
  },
};

/** Critical categories skip the soft nudge and count immediately once persistent. */
const CRITICAL: Held[] = ['multiple_people', 'phone'];
const CALIBRATION_FRAMES = 15;
const START_GRACE_MS = 8000;
const NUDGE_WINDOW_MS = 3 * 60_000;
const NUDGES_BEFORE_DIRECT_VIOLATION = 2;
const VIOLATION_COOLDOWN_MS = 20_000;
/** A nudged condition that persists this many times longer than persistMs becomes a violation. */
const ESCALATE_FACTOR = 2.5;
/** After an accepted warning, the same thing within this time is counted. */
const ACCEPTED_FOR_MS = 10 * 60_000;
/** A phone or a second person must be there in most of the last looks, not in one. */
const LOOKS = 5;
/** People slowly sit differently in three hours. */
const DRIFT = 0.01, MAX_DRIFT = 0.12;
/** Facing the camera is never looking away, also when the student sat badly while the position was learned. */
const FRONT = { yaw: 0.5, pitch: 0.55 };
const DARK = 45, COVERED = 12, DARK_FACTOR = 4;
/** One look down: longer than reading the last line of the page. */
const DOWN_MS = 1200, DOWN_WINDOW_MS = 2 * 60_000;
/** Looking at the screen for this long closes the reminder about looking down often. */
const DOWN_OVER_MS = 5000;
const WHERE_NUDGE: Record<Direction, string> = {
  left: 'You are looking to the left. Look at your screen.',
  right: 'You are looking to the right. Look at your screen.',
  up: 'You are looking up. Look at your screen.',
  down: 'You are looking down. Look at your screen.',
};
const HEAD_DOWN_NUDGE = "We can't see your face. Lift your head and look at the screen.";
const DARK_NUDGE = 'It is too dark to see your face. Turn on a light.';
const COVERED_NUDGE = 'The camera is covered. Uncover it.';

export function normalizeSensitivity(v: unknown): Sensitivity {
  return v === 'strict' || v === 'relaxed' ? v : 'moderate';
}

function median(a: number[]) {
  const s = [...a].sort((x, y) => x - y);
  return s[Math.floor(s.length / 2)];
}

/** Seen in enough of the last looks, and still there in one of the last two. */
const often = (looks: boolean[], hits: number) => looks.filter(Boolean).length >= hits && looks.slice(-2).some(Boolean);

export function createProctorRules(sensitivity: Sensitivity = 'moderate') {
  const p = PROFILES[sensitivity];
  let startT: number | null = null;
  const calib: { yaw: number[]; pitch: number[] } = { yaw: [], pitch: [] };
  let baseline: { yaw: number; pitch: number } | null = null;

  const since: Partial<Record<Held, number>> = {};
  const began: Partial<Record<Held, number>> = {}; // stays when a warning was accepted and it goes on
  const nudged: Partial<Record<Held, boolean>> = {};
  const escalated: Partial<Record<Held, boolean>> = {};
  const nudgeTimes: Record<Held, number[]> = { no_face: [], looking_away: [], multiple_people: [], phone: [] };
  const lastViolation: Partial<Record<Category, number>> = {};
  const lastAccept: Partial<Record<Category, number>> = {};
  let phoneLooks: boolean[] = [];
  let personLooks: boolean[] = [];
  let learned: { yaw: number; pitch: number } | null = null;
  let where: Direction | undefined;
  let live: LiveState = { now: [], near: {} };
  let downSince: number | null = null, downCounted = false, downReminder = false, lastDown = 0;
  let downs: number[] = [];

  function active(o: Observation): Record<Held, boolean> {
    if (o.phone !== undefined) phoneLooks = [...phoneLooks, o.phone].slice(-LOOKS);
    if (o.persons !== undefined) personLooks = [...personLooks, o.persons >= 2].slice(-LOOKS);

    let away = false;
    if (o.faces !== 0) where = undefined; // without a face: where the head went
    if (o.faces === 1 && o.yaw !== undefined && o.pitch !== undefined) {
      if (!baseline) {
        calib.yaw.push(o.yaw);
        calib.pitch.push(o.pitch);
        if (calib.yaw.length >= CALIBRATION_FRAMES) learned = baseline = { yaw: median(calib.yaw), pitch: median(calib.pitch) };
      } else {
        const side = o.yaw - baseline.yaw, up = o.pitch - baseline.pitch;
        const turned = Math.abs(side) > p.yawDev && Math.abs(o.yaw - FRONT.yaw) > p.yawDev * 0.8;
        const tilted = Math.abs(up) > p.pitchDev && Math.abs(o.pitch - FRONT.pitch) > p.pitchDev * 0.8;
        const eyes = o.gaze === undefined ? 0 : (o.gaze - 0.5) * Math.sign(side); // more than 0: the same way as the head
        // The head a little to the side with the eyes back on the screen is not looking away.
        const eyesBack = eyes < -0.07 && Math.abs(side) < p.yawDev * 1.6;
        away = (turned && !eyesBack) || tilted || (Math.abs(side) > p.yawDev * 0.7 && Math.abs(o.yaw - FRONT.yaw) > p.yawDev * 0.7 && eyes > 0.16);
        if (tilted && !turned) where = up > 0 ? 'down' : 'up';
        else if (away) where = side > 0 ? 'left' : 'right'; // the camera sees the student the other way round
        if (!away && learned) {
          const near = (now: number, seen: number, first: number) => Math.min(first + MAX_DRIFT, Math.max(first - MAX_DRIFT, now + (seen - now) * DRIFT));
          baseline = { yaw: near(baseline.yaw, o.yaw, learned.yaw), pitch: near(baseline.pitch, o.pitch, learned.pitch) };
        }
      }
    }

    return {
      // The model goes on "seeing" the last face in a black picture.
      no_face: o.faces === 0 || (o.light !== undefined && o.light < COVERED),
      looking_away: away,
      multiple_people: o.faces >= 2 || often(personLooks, 3),
      phone: often(phoneLooks, p.phoneHits),
    };
  }

  /** Many short looks down, each too short for a reminder of its own. Reminder, then a warning to accept, then counted. */
  function countDowns(o: Observation, out: ProctorAction[], quiet: boolean) {
    const c = 'looking_down_often', text = TEXT[c];
    if (where === 'down') {
      downSince ??= o.t;
      lastDown = o.t;
      if (!downCounted && o.t - downSince >= DOWN_MS) { downCounted = true; if (!quiet) downs.push(o.t); }
    } else { downSince = null; downCounted = false; }
    downs = downs.filter((t) => o.t - t < DOWN_WINDOW_MS);
    if (downReminder && o.t - lastDown > DOWN_OVER_MS) { downReminder = false; out.push({ kind: 'clear', category: c, type: text.type, message: '' }); }
    // The reminder for one long look down is open: not a second one.
    if (quiet || nudged.looking_away || nudged.no_face || downs.length < p.downs) return;
    const recent = (at?: number) => at !== undefined && o.t - at < ACCEPTED_FOR_MS;
    // Rough work on paper looks the same: counted at most once in ten minutes.
    if (recent(lastViolation[c])) { downs = []; return; }
    const kind = recent(lastAccept[c]) ? 'violation' : recent(downNudgedAt) ? 'accept' : 'nudge';
    if (kind === 'nudge') { downNudgedAt = o.t; downReminder = true; }
    if (kind === 'accept') lastAccept[c] = o.t;
    if (kind === 'violation') lastViolation[c] = o.t;
    const minutes = DOWN_WINDOW_MS / 60_000;
    out.push({ kind, category: c, type: text.type, where: 'down', message: kind === 'violation' ? text.violation : `You looked down ${downs.length} times in ${minutes} minutes. Keep your eyes on the screen.` });
    downs = [];
  }
  let downNudgedAt: number | undefined;

  function update(o: Observation): ProctorAction[] {
    if (startT === null) startT = o.t;
    const flags = active(o);
    const out: ProctorAction[] = [];
    const inGrace = o.t - startT < START_GRACE_MS;
    const covered = o.light !== undefined && o.light < COVERED, dark = o.light !== undefined && !covered && o.light < DARK;

    live = { now: (Object.keys(flags) as Held[]).filter((c) => flags[c]), near: {}, where };
    for (const c of Object.keys(flags) as Held[]) {
      if (!flags[c]) {
        if (since[c] !== undefined && (nudged[c] || escalated[c])) out.push({ kind: 'clear', category: c, type: TEXT[c].type, message: '', lastedMs: o.t - (began[c] ?? o.t) });
        delete since[c];
        delete began[c];
        nudged[c] = false;
        escalated[c] = false;
        continue;
      }
      if (inGrace) continue;
      if (since[c] === undefined) since[c] = began[c] = o.t;
      const held = o.t - (since[c] as number);
      const cause = c === 'looking_away' ? where : undefined;
      const persist = p.persistMs[c];
      if (held < persist || escalated[c]) continue;
      // A dark room is not the student leaving: first time to turn on a light.
      const escalateAfter = persist * ESCALATE_FACTOR * (c === 'no_face' && dark ? DARK_FACTOR : 1);

      if (nudged[c]) live.near[c] = Math.min(1, held / escalateAfter);

      const coolingDown = lastViolation[c] !== undefined && o.t - (lastViolation[c] as number) < VIOLATION_COOLDOWN_MS;
      nudgeTimes[c] = nudgeTimes[c].filter((t) => o.t - t < NUDGE_WINDOW_MS);
      const repeatOffender = nudgeTimes[c].length >= NUDGES_BEFORE_DIRECT_VIOLATION;

      const shouldCount =
        CRITICAL.includes(c) || (nudged[c] && held >= escalateAfter) || (!nudged[c] && repeatOffender);

      const accepted = lastAccept[c] !== undefined && o.t - (lastAccept[c] as number) < ACCEPTED_FOR_MS;

      if (shouldCount && TEXT[c].accept && !accepted) {
        out.push({ kind: 'accept', category: c, type: TEXT[c].type, message: TEXT[c].accept as string, where: cause });
        lastAccept[c] = o.t;
        since[c] = o.t; // it goes on as long again: then it is counted
        nudged[c] = true;
        nudgeTimes[c] = [];
      } else if (shouldCount && !coolingDown) {
        out.push({ kind: 'violation', category: c, type: TEXT[c].type, message: TEXT[c].violation, where: cause });
        lastViolation[c] = o.t;
        escalated[c] = true;
        nudgeTimes[c] = [];
      } else if (!nudged[c]) {
        out.push({ kind: 'nudge', category: c, type: TEXT[c].type, where: cause,
          message: c === 'no_face' ? (covered ? COVERED_NUDGE : dark ? DARK_NUDGE : where === 'down' ? HEAD_DOWN_NUDGE : TEXT[c].nudge) : cause ? WHERE_NUDGE[cause] : TEXT[c].nudge });
        nudged[c] = true;
        nudgeTimes[c].push(o.t);
      }
    }
    if (out.some((a) => a.kind === 'accept' || a.kind === 'violation')) downs = []; // told once, not twice
    countDowns(o, out, inGrace);
    return out;
  }

  return { update, isCalibrated: () => baseline !== null, live: () => live };
}
