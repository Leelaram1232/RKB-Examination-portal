// deno-lint-ignore-file no-explicit-any
/* eslint-disable @typescript-eslint/no-explicit-any -- untyped JSON from Supabase / AI providers */
import { SMTPClient } from 'https://deno.land/x/denomailer@1.6.0/mod.ts';

/** The only place that talks to the mail server. Throws when it is not set up, returns false when a send fails. */
export async function sendEmail(to: string, subject: string, html: string, attachment?: { filename: string; content: string }): Promise<boolean> {
  const host = (Deno.env.get('SMTP_HOST') || '').replace(/^(smtp|smtps):\/\//, '');
  const port = Deno.env.get('SMTP_PORT') || '587';
  const user = Deno.env.get('SMTP_USER');
  const password = Deno.env.get('SMTP_PASSWORD');
  const fromRaw = Deno.env.get('SMTP_FROM_EMAIL') || user;
  const from = fromRaw?.includes('<') ? fromRaw : `RKB Exam Portal <${fromRaw}>`;
  if (!host || !user || !password) throw new Error('SMTP credentials not configured');

  let client: SMTPClient | undefined;
  try {
    client = new SMTPClient({
      connection: { hostname: host, port: parseInt(port), tls: port === '465', auth: { username: user, password } },
    });
    await client.send({
      from: from!, to, subject, html,
      ...(attachment ? { attachments: [{ ...attachment, encoding: 'base64' }] } : {}),
    } as any);
    await client.close();
    return true;
  } catch (e) {
    console.error('[mailer] send failed:', e instanceof Error ? e.message : e);
    try { await client?.close(); } catch { /* ignore */ }
    return false;
  }
}

/** Sends a list a few at a time, so a big exam finishes before the function's time limit. */
export async function sendEach<T>(list: T[], send: (item: T) => Promise<boolean>, atOnce = 4): Promise<{ sent: number; failed: number }> {
  let next = 0, sent = 0, failed = 0;
  await Promise.all(Array.from({ length: Math.min(atOnce, list.length) }, async () => {
    while (next < list.length) {
      const ok = await send(list[next++]).catch(() => false);
      if (ok) sent++; else failed++;
    }
  }));
  return { sent, failed };
}

/** Lets the reply go out now while an email is still being sent. */
export function inBackground(work: Promise<unknown>): void {
  const safe = work.catch((e) => console.error('[mailer] background:', e instanceof Error ? e.message : e));
  (globalThis as any).EdgeRuntime?.waitUntil?.(safe);
}
