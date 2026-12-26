/* eslint-disable @typescript-eslint/no-explicit-any -- untyped Supabase client */
/**
 * Simple failed-login rate limiting backed by the public.login_attempts table
 * (see migration 20261117000002_login_attempts.sql).
 *
 * Fails OPEN if the table is missing or the query errors, so a misconfiguration
 * never locks students out of a live exam; the error is logged instead.
 */

const WINDOW_MINUTES = 15;
const MAX_FAILS_PER_ACCOUNT = 5;   // per email + exam
const MAX_FAILS_PER_IP = 30;       // per client IP

export function clientIp(req: Request): string {
  const fwd = req.headers.get('x-forwarded-for') || '';
  return (fwd.split(',')[0] || req.headers.get('cf-connecting-ip') || '').trim();
}

async function failCount(supabase: any, key: string): Promise<number> {
  const since = new Date(Date.now() - WINDOW_MINUTES * 60_000).toISOString();
  const { count, error } = await supabase
    .from('login_attempts')
    .select('id', { count: 'exact', head: true })
    .eq('attempt_key', key)
    .eq('success', false)
    .gte('created_at', since);
  if (error) {
    console.error('[rateLimit] count failed (failing open):', error.message);
    return 0;
  }
  return count ?? 0;
}

/** Returns true when the caller should be blocked for now. */
export async function isRateLimited(
  supabase: any,
  scope: string,
  accountKey: string,
  ip: string,
): Promise<boolean> {
  const [acct, byIp] = await Promise.all([
    failCount(supabase, `${scope}:acct:${accountKey}`),
    ip ? failCount(supabase, `${scope}:ip:${ip}`) : Promise.resolve(0),
  ]);
  return acct >= MAX_FAILS_PER_ACCOUNT || byIp >= MAX_FAILS_PER_IP;
}

export async function recordAttempt(
  supabase: any,
  scope: string,
  accountKey: string,
  ip: string,
  success: boolean,
): Promise<void> {
  const rows = [{ attempt_key: `${scope}:acct:${accountKey}`, success }];
  if (ip) rows.push({ attempt_key: `${scope}:ip:${ip}`, success });
  const { error } = await supabase.from('login_attempts').insert(rows);
  if (error) console.error('[rateLimit] record failed:', error.message);
}

export const RATE_LIMIT_MESSAGE =
  `Too many failed attempts. Please wait ${WINDOW_MINUTES} minutes and try again, or contact administration.`;
