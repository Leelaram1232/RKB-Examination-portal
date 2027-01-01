// deno-lint-ignore-file no-explicit-any
import { buildResultRows, examWindow, listFreeExams, redeemLaunch, sendToApp, studentStates } from "../supabase/functions/_shared/appConnection.ts";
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

Deno.test("app button: which exams a student handed in, without changing anything", async () => {
  const tables: Record<string, any[]> = {
    exams: [{ id: "e1", app_test_id: "t1" }, { id: "e2", app_test_id: "t2" }, { id: "e3", app_test_id: "t3" }, { id: "e4", app_test_id: "t4" }],
    profiles: [{ id: "p1", app_student_id: "s1" }],
    registrations: [
      { id: "r1", exam_id: "e1", student_id: "p1", app_student_id: "s1" }, { id: "r2", exam_id: "e2", student_id: "p1", app_student_id: null },
      { id: "r3", exam_id: "e3", student_id: "p1", app_student_id: "s1" }, { id: "r4", exam_id: "e4", student_id: "p1", app_student_id: "s1" },
      { id: "r9", exam_id: "e4", student_id: "p9", app_student_id: "s9" },
    ],
    exam_sessions: [
      { registration_id: "r1", exam_status: "finally_submitted", is_completed: true }, { registration_id: "r2", exam_status: "in_progress", is_completed: false },
      { registration_id: "r3", exam_status: "resumed", is_completed: true }, { registration_id: "r9", exam_status: "finally_submitted", is_completed: true },
    ],
  };
  const db = { from: (t: string) => {
    let rows = tables[t];
    const q: any = { select: () => q, eq: (k: string, v: any) => { rows = rows.filter((r) => r[k] === v); return q; }, in: (k: string, v: any[]) => { rows = rows.filter((r) => v.includes(r[k])); return q; }, then: (ok: any) => ok({ data: rows, error: null }) };
    return q;
  } };
  eq(await studentStates(db, "s1", ["t1", "t2", "t3", "t4"]), { ok: true, states: { t1: "submitted", t2: "started", t3: "started" } }, "states");
  eq(await studentStates(db, "s1", ["t8"]), { ok: true, states: {} }, "unknown test");
});

const oneTable = (rows: any[]) => ({ from: () => { const q: any = { select: () => q, eq: (k: string, v: any) => { rows = rows.filter((r) => r[k] === v); return q; }, gte: () => q, order: () => q, limit: () => q, maybeSingle: async () => ({ data: rows[0] ?? null, error: null }), then: (f: any) => f({ data: rows, error: null }) }; return q; } });
const NOW = Date.parse("2027-01-01T10:00:00+05:30");
const ex = (id: string, more = {}) => ({ id, exam_code: "C", exam_name: " " + id, exam_date: "2027-01-05", exam_time: "09:00:00", duration_minutes: 180, total_marks: 300, is_active: true, results_published: false, app_test_id: null, ...more });

Deno.test("exams for an app test: the free ones, and why the others are not", async () => {
  const r = await listFreeExams(oneTable([ex("free"), ex("linked", { app_test_id: "t" }), ex("out", { results_published: true }), ex("past", { exam_date: "2027-01-01", exam_time: "06:00:00" }), ex("now", { exam_date: "2027-01-01", exam_time: "09:00:00" }), ex("off", { is_active: false })]), NOW);
  eq(r.exams.map((e: any) => [e.id, e.name, e.time]), [["free", "free", "09:00"], ["now", "now", "09:00"]], "free");
  eq(r.others.map((e: any) => [e.id, e.why]), [["linked", "connected"], ["out", "published"], ["past", "over"], ["off", "closed"]], "others");
});

Deno.test("send to the app: refused before the app is asked, otherwise signed with the exam's details", async () => {
  const old = globalThis.fetch, sent: any[] = [];
  globalThis.fetch = ((_: string, o: any) => { sent.push(JSON.parse(o.body)); return Promise.resolve(new Response(JSON.stringify({ ok: true, students: 2 }))); }) as any;
  try {
    const env = { url: "https://app", secret: "s".repeat(32) };
    for (const bad of [{ app_test_id: "t" }, { results_published: true }, { exam_date: "2026-12-01" }, { is_active: false }]) eq((await sendToApp(oneTable([ex("e", bad)]), "e", { batch: "All" }, true, env, NOW)).ok, false, JSON.stringify(bad));
    eq((await sendToApp(oneTable([]), "e", { batch: "All" }, true, env, NOW)).ok, false, "unknown exam");
    eq(sent, [], "nothing sent");
    eq(await sendToApp(oneTable([ex("e")]), "e", { batch: "NEET" }, false, env, NOW), { ok: true, students: 2 }, "reply");
    eq([sent[0].action, sent[0].exam_id, sent[0].exam.time, sent[0].audience, sent[0].tell], ["create_test", "e", "09:00", { batch: "NEET" }, false], "payload");
  } finally { globalThis.fetch = old; }
});
