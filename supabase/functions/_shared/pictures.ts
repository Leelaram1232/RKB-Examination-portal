/** Camera and screen pictures in the private bucket: <session>/live.jpg, <session>/screen.jpg and <session>/v_<time>_<id>.jpg for violations. */
export const PICTURES = 'proctoring-snapshots';
const DAY = 86_400_000;
const MAX_BASE64 = 900_000; // about 650 KB

/** The bytes of a "data:image/jpeg;base64,..." picture, or null when it is not one. */
export function jpegBytes(value: unknown): Uint8Array | null {
  if (typeof value !== 'string' || value.length > MAX_BASE64) return null;
  const base64 = value.replace(/^data:image\/jpeg;base64,/, '');
  if (!base64.startsWith('/9j/')) return null;
  try { return Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)); } catch { return null; }
}

/**
 * Which pictures of one student can go. Seven days after the exam only the pictures of violations are kept, after 60 days none.
 * Older pictures are named <time>.jpg: the ones taken within 15 seconds of a violation are kept as its proof.
 */
export function picturesToDelete(names: string[], startedAt: number, violations: { timestamp?: string; counted?: boolean }[], now: number): string[] {
  const age = now - startedAt;
  if (age < 7 * DAY) return [];
  if (age > 60 * DAY) return names;
  const times = violations.filter((v) => v.counted !== false && v.timestamp).map((v) => Date.parse(v.timestamp!));
  return names.filter((name) => {
    if (name.startsWith('v_')) return false;
    const taken = Number(name.match(/^(\d{13})\.jpg$/)?.[1]);
    return !taken || !times.some((t) => Math.abs(t - taken) <= 15_000);
  });
}

/** A stored picture the way the AIs take it. */
export async function asDataUrl(file: Blob): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let text = '';
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return `data:${/^image\//.test(file.type) ? file.type : 'image/jpeg'};base64,${btoa(text)}`;
}
