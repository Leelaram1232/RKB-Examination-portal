/** When is it talking? Pure rules, no browser parts, so they can be tested. */

/** The usual sound of the room in decibel: the quiet tenth of the last half minute. A fan or an air conditioner becomes normal. */
export function createRoomLevel(looks = 60) {
  const levels: number[] = [];
  return {
    /** Is this clearly louder than the room? */
    louder(db: number) {
      levels.push(db);
      if (levels.length > looks) levels.shift();
      const quiet = [...levels].sort((a, b) => a - b)[Math.floor(levels.length * 0.1)];
      return db > -55 && db > quiet + 7;
    },
  };
}

const NEED_MS = 3000, WINDOW_MS = 8000, AGAIN_MS = 20_000;

/** True once when there were three seconds of talking within eight. A cough, a chair or one word is nothing. */
export function createSpeechRules() {
  let heard: { t: number; ms: number }[] = [], before = -1, told = -Infinity;
  return {
    update(t: number, speech: boolean) {
      const ms = before < 0 ? 0 : Math.min(1000, t - before);
      before = t;
      heard = heard.filter((h) => t - h.t < WINDOW_MS);
      if (speech) heard.push({ t, ms });
      if (t - told < AGAIN_MS || heard.reduce((n, h) => n + h.ms, 0) < NEED_MS) return false;
      told = t;
      heard = [];
      return true;
    },
  };
}
