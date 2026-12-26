import { getCallerKind, requireAdmin, escapeHtml } from "../supabase/functions/_shared/auth.ts";
import { isRateLimited, recordAttempt } from "../supabase/functions/_shared/rateLimit.ts";
const eq = (a: unknown, b: unknown, m: string) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(m + ": got " + JSON.stringify(a)); console.log("PASS", m); };
Deno.env.set("SUPABASE_URL", "http://127.0.0.1:9"); Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "svc-key");
const mk = (h?: string) => new Request("http://x", { headers: h ? { Authorization: h } : {} });
eq(await getCallerKind(mk()), "none", "no header -> none");
eq(await getCallerKind(mk("Bearer svc-key")), "service", "service key -> service");
eq(await getCallerKind(mk("Bearer some-anon-jwt")), "none", "unverifiable token -> none (fails closed)");
eq((await requireAdmin(mk(), {}))?.status, 401, "requireAdmin denies anon");
eq(await requireAdmin(mk("Bearer svc-key"), {}), null, "requireAdmin allows service");
eq(escapeHtml('<img src=x onerror="a">&'), "&lt;img src=x onerror=&quot;a&quot;&gt;&amp;", "escapeHtml");
// fake supabase: n failures stored
const fake = (n: number, err = false) => ({ from: () => { const q: any = { select: () => q, eq: () => q, gte: () => Promise.resolve(err ? { error: { message: "no table" } } : { count: n, error: null }), insert: () => Promise.resolve({ error: null }) }; return q; } });
eq(await isRateLimited(fake(4), "s", "a", "1.1.1.1"), false, "4 failures -> allowed");
eq(await isRateLimited(fake(5), "s", "a", "1.1.1.1"), true, "5 failures -> blocked");
eq(await isRateLimited(fake(0, true), "s", "a", ""), false, "missing table -> fails open");
await recordAttempt(fake(0), "s", "a", "", false); console.log("PASS recordAttempt no throw");
