// deno-lint-ignore-file no-explicit-any
/* eslint-disable @typescript-eslint/no-explicit-any -- untyped JSON from Supabase / AI providers */
import { SMTPClient } from 'https://deno.land/x/denomailer@1.6.0/mod.ts';

/** Same SMTP settings as send-result-emails / finalize-registration. Returns false on failure. */
export async function sendEmail(to: string, subject: string, html: string): Promise<boolean> {
  const host = (Deno.env.get('SMTP_HOST') || '').replace(/^(smtp|smtps):\/\//, '');
  const port = Deno.env.get('SMTP_PORT') || '587';
  const user = Deno.env.get('SMTP_USER');
  const password = Deno.env.get('SMTP_PASSWORD');
  const fromRaw = Deno.env.get('SMTP_FROM_EMAIL') || user;
  const from = fromRaw?.includes('<') ? fromRaw : `RKB Exam Portal <${fromRaw}>`;
  if (!host || !user || !password) throw new Error('SMTP credentials not configured');

  const client = new SMTPClient({
    connection: { hostname: host, port: parseInt(port), tls: port === '465', auth: { username: user, password } },
  });
  try {
    await client.send({ from: from!, to, subject, html } as any);
    await client.close();
    return true;
  } catch (e) {
    console.error('[mailer] send failed:', e instanceof Error ? e.message : e);
    try { await client.close(); } catch { /* ignore */ }
    return false;
  }
}

export const siteUrl = () => (Deno.env.get('PUBLIC_SITE_URL') || 'https://rkbems.site').replace(/\/+$/, '');
