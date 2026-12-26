/**
 * Deterministic per-student shuffling.
 *
 * The order is derived from the session id, so it is identical after a refresh/resume
 * and needs no database storage. Answers are always SAVED with the ORIGINAL option
 * letter, so scoring, admin review and results are unaffected by shuffling.
 */

export type OptionKey = 'A' | 'B' | 'C' | 'D';

function hash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function rng(seed: number) {
  let a = seed || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seededShuffle<T>(items: T[], seed: string): T[] {
  const out = [...items];
  const r = rng(hash(seed));
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * Shuffle questions within each section (sections keep their order, so section tabs
 * and per-section timing still make sense).
 */
export function shuffleQuestions<T extends { id: string; section_name?: string | null }>(questions: T[], sessionId: string): T[] {
  const sections: string[] = [];
  const bySection = new Map<string, T[]>();
  for (const q of questions) {
    const s = q.section_name || '';
    if (!bySection.has(s)) {
      bySection.set(s, []);
      sections.push(s);
    }
    bySection.get(s)!.push(q);
  }
  return sections.flatMap((s) => seededShuffle(bySection.get(s)!, `${sessionId}:q:${s}`));
}

/**
 * Returns displayKey -> originalKey for one question, e.g. { A: 'C', B: 'A', C: 'D', D: 'B' }.
 * Only the options that exist are shuffled.
 */
export function optionPermutation(questionId: string, sessionId: string, present: OptionKey[]): Record<OptionKey, OptionKey> {
  const keys: OptionKey[] = ['A', 'B', 'C', 'D'];
  const shuffled = seededShuffle(present, `${sessionId}:o:${questionId}`);
  const map = Object.fromEntries(keys.map((k) => [k, k])) as Record<OptionKey, OptionKey>;
  present.forEach((displayKey, i) => {
    map[displayKey] = shuffled[i];
  });
  return map;
}
