/**
 * Signed calls between the RKB app and the exam portal (two separate Supabase projects).
 * This file is the same in both projects: change both copies together.
 *
 * Both sides hold the same EXAM_BRIDGE_SECRET. A call is signed with HMAC-SHA256 over
 * "timestamp.audience.body", so it cannot be changed, sent to the other side, or reused after 5 minutes.
 * Neither project ever sees the other's service-role key.
 */
export type BridgeAudience = 'portal' | 'app';

export const BRIDGE_MAX_AGE_MS = 5 * 60_000;
const MIN_SECRET_LENGTH = 32;

const toHex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

export async function signBridge(secret: string, audience: BridgeAudience, timestamp: string, body: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return toHex(await crypto.subtle.sign('HMAC', key, enc.encode(`${timestamp}.${audience}.${body}`)));
}

function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Returns null when the call is genuine, otherwise the reason (for the log, not for the caller). */
export async function checkBridge(
  secret: string | undefined, audience: BridgeAudience, headers: Headers, body: string, now = Date.now(),
): Promise<string | null> {
  if (!secret || secret.length < MIN_SECRET_LENGTH) return 'EXAM_BRIDGE_SECRET is missing or shorter than 32 characters';
  const timestamp = headers.get('x-bridge-timestamp') || '';
  const signature = headers.get('x-bridge-signature') || '';
  if (!/^\d{13}$/.test(timestamp) || !signature) return 'unsigned call';
  if (Math.abs(now - Number(timestamp)) > BRIDGE_MAX_AGE_MS) return 'signature too old';
  return sameText(signature, await signBridge(secret, audience, timestamp, body)) ? null : 'wrong signature';
}

export interface BridgeReply {
  ok: boolean;
  error?: string;
  // deno-lint-ignore no-explicit-any
  [key: string]: any; // eslint-disable-line @typescript-eslint/no-explicit-any
}

/** Sends a signed call. Never throws: network and setup problems come back as { ok: false, error }. */
export async function callBridge(opts: {
  url: string | undefined;
  secret: string | undefined;
  audience: BridgeAudience;
  payload: unknown;
  timeoutMs?: number;
}): Promise<BridgeReply> {
  const other = opts.audience === 'portal' ? 'exam portal' : 'RKB app';
  if (!opts.url || !opts.secret || opts.secret.length < MIN_SECRET_LENGTH) {
    return { ok: false, error: `The connection to the ${other} is not set up on the server yet.` };
  }
  const body = JSON.stringify(opts.payload);
  const timestamp = String(Date.now());
  try {
    const res = await fetch(opts.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-bridge-timestamp': timestamp,
        'x-bridge-signature': await signBridge(opts.secret, opts.audience, timestamp, body),
      },
      body,
      signal: AbortSignal.timeout(opts.timeoutMs ?? 25_000),
    });
    const data = await res.json().catch(() => null);
    if (data && typeof data.ok === 'boolean') return data;
    return { ok: false, error: `The ${other} did not answer correctly (${res.status}).` };
  } catch (e) {
    console.error(`[bridge] ${other}:`, e instanceof Error ? e.message : e);
    return { ok: false, error: `The ${other} could not be reached. Its Supabase project may be paused.` };
  }
}
