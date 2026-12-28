import { jpegBytes, picturesToDelete } from "../supabase/functions/_shared/pictures.ts";
const eq = (a: unknown, b: unknown, m: string) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(m + ": got " + JSON.stringify(a)); };
const DAY = 86_400_000, now = Date.parse("2026-12-28T10:00:00Z"), start = now - 10 * DAY;
Deno.test("pictures: kept for a week, then only the proof, then nothing", () => {
  const near = start + 60_000, names = [`${near}.jpg`, `${near + 60_000}.jpg`, "live.jpg", "screen.jpg", "v_1_a.jpg"];
  const v = [{ timestamp: new Date(near + 10_000).toISOString() }, { timestamp: new Date(near + 60_000).toISOString(), counted: false }];
  eq(picturesToDelete(names, now - 6 * DAY, v, now), [], "first week");
  eq(picturesToDelete(names, start, v, now), [names[1], "live.jpg", "screen.jpg"], "after a week");
  eq(picturesToDelete(names, now - 61 * DAY, v, now), names, "after 60 days");
});
Deno.test("pictures: only real jpegs of a sane size", () => {
  eq(jpegBytes("data:image/jpeg;base64,/9j/AAAA")?.length, 6, "jpeg");
  eq([jpegBytes("data:image/png;base64,iVBO"), jpegBytes(5), jpegBytes("/9j/" + "A".repeat(900_000)), jpegBytes("/9j/***")], [null, null, null, null], "others");
});
