// deno-lint-ignore-file no-explicit-any
import { buildResultRows, examWindow, redeemLaunch } from "../supabase/functions/_shared/appConnection.ts";
import { checkBridge, signBridge } from "../supabase/functions/_shared/bridge.ts";

const eq = (a: unknown, b: unknown, m: string) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`);
};

Deno.test("app results: scored, absent and unfinished students are told apart", () => {
  const regs = ["a", "b", "c", "d"].map((x) => ({ id: "r" + x, student_id: "p" + x }));
  const profiles = [{ id: "pa", app_student_id: "sa" }, { id: "pb", app_student_id: "sb" }, { id: "pc", app_student_id: "sc" }, { id: "pd", app_student_id: null }];
  const sessions = [{ registration_id: "ra" }, { registration_id: "rb" }];
  const { rows, unfinished } = buildResultRows(regs, profiles, sessions, [{ student_id: "pa", obtained_marks: "-1.25", rank: 1 }]);
  eq(rows, [
    { student_id: "sa", status: "scored", marks: -1.25, rank: 1 },
    { student_id: "sc", status: "absent", marks: 0, rank: null },
  ], "rows (portal-only students are left out)");
  eq(unfinished, 1, "started without a result");
});

Deno.test("app exams: times are India time", () => {
  const w = examWindow({ exam_date: "2027-01-10", exam_time: "09:30:00", duration_minutes: 180 });
  eq([new Date(w.start).toISOString(), new Date(w.end).toISOString()], ["2027-01-10T04:00:00.000Z", "2027-01-10T07:00:00.000Z"], "window");
});

Deno.test("app links: a malformed code never reaches the database", async () => {
  const db = { from: () => { throw new Error("queried"); } };
  for (const bad of ["", "x", "' OR 1=1", null, {}] as any[]) eq(await redeemLaunch(db, "e", bad), null, String(bad));
});

Deno.test("app bridge: only a call signed for the portal is accepted", async () => {
  const secret = "s".repeat(32), now = Date.now(), t = String(now);
  const h = async (aud: "app" | "portal") => new Headers({ "x-bridge-timestamp": t, "x-bridge-signature": await signBridge(secret, aud, t, "{}") });
  eq([await checkBridge(secret, "portal", await h("portal"), "{}", now), await checkBridge(secret, "portal", await h("app"), "{}", now)], [null, "wrong signature"], "audience");
});
