/**
 * When a picture is also shown to the AI on the server. The check on the computer misses a phone of which only
 * a corner is in the picture. It is asked when the computer half sees something, and now and then without that.
 * Each student gets a limited number of looks, and `spread` (0 to 1) keeps a batch that starts together from asking at once.
 */
const HINT_GAP = 60_000, CALM_GAP = 6 * 60_000, FIRST = 45_000, MOST = 45;

export function createCloudLooks(start: number, spread = 0) {
  let last = start - CALM_GAP + FIRST + spread * CALM_GAP, asked = 0;
  return (t: number, hint: boolean) => {
    if (asked >= MOST || t - last < (hint ? HINT_GAP : CALM_GAP)) return false;
    if (t - start < FIRST) return false;
    last = t;
    asked++;
    return true;
  };
}
