/** How long a student may be outside full screen, or in another window. Leaving counts at once, after this time the exam is paused. */
export const AWAY_MS = 20_000;

/** "0:07", "2:05" */
export const clockText = (ms: number) => { const s = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
