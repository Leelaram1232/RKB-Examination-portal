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
export type Category = 'no_face' | 'looking_away' | 'multiple_people' | 'phone';

export interface Observation {
  /** ms timestamp (monotonic) */
  t: number;
  faces: number;
  /** 0.5 = facing camera; from landmarks (only when faces === 1) */
  yaw?: number;
  /** ~0.5 = level; from landmarks (only when faces === 1) */
  pitch?: number;
  /** people detected by the object detector (undefined when not run this frame) */
  persons?: number;
  /** phone detected by the object detector (undefined when not run this frame) */
  phone?: boolean;
}

export interface ProctorAction {
  kind: 'nudge' | 'accept' | 'violation' | 'clear';
  category: Category;
  type: string;
  message: string;
}

interface Profile {
  persistMs: Record<Category, number>;
  yawDev: number;
  pitchDev: number;
  phoneHits: number;
}

export const PROFILES: Record<Sensitivity, Profile> = {
  strict: { persistMs: { no_face: 3000, looking_away: 3000, multiple_people: 1500, phone: 0 }, yawDev: 0.14, pitchDev: 0.11, phoneHits: 2 },
  moderate: { persistMs: { no_face: 5000, looking_away: 5000, multiple_people: 2000, phone: 0 }, yawDev: 0.18, pitchDev: 0.14, phoneHits: 2 },
  relaxed: { persistMs: { no_face: 8000, looking_away: 8000, multiple_people: 3000, phone: 0 }, yawDev: 0.22, pitchDev: 0.17, phoneHits: 3 },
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
  phone: {
    type: 'Phone Detected',
    nudge: 'A phone is visible. Put it away now.',
    violation: 'A mobile phone was detected. This has been recorded as a violation.',
  },
};

/** Critical categories skip the soft nudge and count immediately once persistent. */
const CRITICAL: Category[] = ['multiple_people', 'phone'];
const CALIBRATION_FRAMES = 15;
const START_GRACE_MS = 8000;
const NUDGE_WINDOW_MS = 3 * 60_000;
const NUDGES_BEFORE_DIRECT_VIOLATION = 2;
const VIOLATION_COOLDOWN_MS = 20_000;
/** A nudged condition that persists this many times longer than persistMs becomes a violation. */
const ESCALATE_FACTOR = 2.5;
/** After an accepted warning, the same thing within this time is counted. */
const ACCEPTED_FOR_MS = 10 * 60_000;

export function normalizeSensitivity(v: unknown): Sensitivity {
  return v === 'strict' || v === 'relaxed' ? v : 'moderate';
}

function median(a: number[]) {
  const s = [...a].sort((x, y) => x - y);
  return s[Math.floor(s.length / 2)];
}

export function createProctorRules(sensitivity: Sensitivity = 'moderate') {
  const p = PROFILES[sensitivity];
  let startT: number | null = null;
  const calib: { yaw: number[]; pitch: number[] } = { yaw: [], pitch: [] };
  let baseline: { yaw: number; pitch: number } | null = null;

  const since: Partial<Record<Category, number>> = {};
  const nudged: Partial<Record<Category, boolean>> = {};
  const escalated: Partial<Record<Category, boolean>> = {};
  const nudgeTimes: Record<Category, number[]> = { no_face: [], looking_away: [], multiple_people: [], phone: [] };
  const lastViolation: Partial<Record<Category, number>> = {};
  const lastAccept: Partial<Record<Category, number>> = {};
  let phoneStreak = 0;
  let lastPersons = 0;

  function active(o: Observation): Record<Category, boolean> {
    if (o.phone !== undefined) phoneStreak = o.phone ? phoneStreak + 1 : 0;
    if (o.persons !== undefined) lastPersons = o.persons;

    let away = false;
    if (o.faces === 1 && o.yaw !== undefined && o.pitch !== undefined) {
      if (!baseline) {
        calib.yaw.push(o.yaw);
        calib.pitch.push(o.pitch);
        if (calib.yaw.length >= CALIBRATION_FRAMES) baseline = { yaw: median(calib.yaw), pitch: median(calib.pitch) };
      } else {
        away = Math.abs(o.yaw - baseline.yaw) > p.yawDev || Math.abs(o.pitch - baseline.pitch) > p.pitchDev;
      }
    }

    return {
      no_face: o.faces === 0,
      looking_away: away,
      multiple_people: o.faces >= 2 || lastPersons >= 2,
      phone: phoneStreak >= p.phoneHits,
    };
  }

  function update(o: Observation): ProctorAction[] {
    if (startT === null) startT = o.t;
    const flags = active(o);
    const out: ProctorAction[] = [];
    const inGrace = o.t - startT < START_GRACE_MS;

    for (const c of Object.keys(flags) as Category[]) {
      if (!flags[c]) {
        if (since[c] !== undefined && nudged[c]) out.push({ kind: 'clear', category: c, type: TEXT[c].type, message: '' });
        delete since[c];
        nudged[c] = false;
        escalated[c] = false;
        continue;
      }
      if (inGrace) continue;
      if (since[c] === undefined) since[c] = o.t;
      const held = o.t - (since[c] as number);
      if (held < p.persistMs[c] || escalated[c]) continue;

      const coolingDown = lastViolation[c] !== undefined && o.t - (lastViolation[c] as number) < VIOLATION_COOLDOWN_MS;
      nudgeTimes[c] = nudgeTimes[c].filter((t) => o.t - t < NUDGE_WINDOW_MS);
      const repeatOffender = nudgeTimes[c].length >= NUDGES_BEFORE_DIRECT_VIOLATION;

      const shouldCount =
        CRITICAL.includes(c) || (nudged[c] && held >= p.persistMs[c] * ESCALATE_FACTOR) || (!nudged[c] && repeatOffender);

      const accepted = lastAccept[c] !== undefined && o.t - (lastAccept[c] as number) < ACCEPTED_FOR_MS;

      if (shouldCount && TEXT[c].accept && !accepted) {
        out.push({ kind: 'accept', category: c, type: TEXT[c].type, message: TEXT[c].accept as string });
        lastAccept[c] = o.t;
        since[c] = o.t; // it goes on as long again: then it is counted
        nudged[c] = true;
        nudgeTimes[c] = [];
      } else if (shouldCount && !coolingDown) {
        out.push({ kind: 'violation', category: c, type: TEXT[c].type, message: TEXT[c].violation });
        lastViolation[c] = o.t;
        escalated[c] = true;
        nudgeTimes[c] = [];
      } else if (!nudged[c]) {
        out.push({ kind: 'nudge', category: c, type: TEXT[c].type, message: TEXT[c].nudge });
        nudged[c] = true;
        nudgeTimes[c].push(o.t);
      }
    }
    return out;
  }

  return { update, isCalibrated: () => baseline !== null };
}
