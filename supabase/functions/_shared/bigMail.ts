import { Buffer } from 'node:buffer';

/**
 * Sends a mail with large files. The library in mailer.ts writes an attachment line by line, which takes far too long for videos.
 * It uses the same SMTP secrets. Throws with the reason when the mail server does not take the mail.
 */
export interface MailFile { filename: string; contentType: string; bytes: Uint8Array; /** Shown inside the text at <img src="cid:..."> instead of below it. */ cid?: string }

const BLOCK = 57 * 1000; // 57 bytes are one line of 76 letters
const utf8 = new TextEncoder();
const lines = (text: string) => text.replace(/.{76}/g, '$&\r\n');
const header = (text: string) => {
  const clean = text.replace(/[\r\n]+/g, ' ');
  // deno-lint-ignore no-control-regex
  if (/^[\x20-\x7e]*$/.test(clean)) return clean;
  // One encoded word may have 75 letters. Whole letters stay together.
  const words: string[] = [];
  let part = '';
  for (const c of clean) {
    if (utf8.encode(part + c).length > 42) { words.push(part); part = ''; }
    part += c;
  }
  return [...words, part].map((w) => `=?UTF-8?B?${Buffer.from(w, 'utf8').toString('base64')}?=`).join('\r\n ');
};
const ADDRESS = /^[^\s<>"]+@[^\s<>"]+$/;

export async function sendWithFiles(to: string[], subject: string, html: string, files: MailFile[]): Promise<void> {
  const host = (Deno.env.get('SMTP_HOST') || '').replace(/^(smtp|smtps):\/\//, '');
  const port = Number(Deno.env.get('SMTP_PORT') || '587');
  const user = Deno.env.get('SMTP_USER'), password = Deno.env.get('SMTP_PASSWORD');
  const fromRaw = Deno.env.get('SMTP_FROM_EMAIL') || user || '';
  if (!host || !user || !password) throw new Error('SMTP credentials not configured');
  const from = /<([^>]+)>/.exec(fromRaw)?.[1] ?? fromRaw, name = /^\s*"?([^"<]*?)"?\s*</.exec(fromRaw)?.[1] || 'RKB Exam Portal';
  if (![from, ...to].every((a) => ADDRESS.test(a)) || !to.length) throw new Error('A mail address is not correct');

  let link: Deno.Conn = port === 465 ? await Deno.connectTls({ hostname: host, port }) : await Deno.connect({ hostname: host, port });
  // A server that stops answering must not hold the function.
  const timer = setTimeout(() => { try { link.close(); } catch { /* closed */ } }, 60_000);
  try {
    const buffer = new Uint8Array(4096), decoder = new TextDecoder();
    let rest = '';
    const write = async (bytes: Uint8Array) => { for (let at = 0; at < bytes.length;) at += await link.write(bytes.subarray(at)); };
    const answer = async (want: string) => {
      for (;;) {
        const end = /(^|\r\n)(\d{3}) [^\r\n]*\r\n/.exec(rest);
        if (end) {
          const said = rest;
          rest = '';
          if (!end[2].startsWith(want)) throw new Error(`The mail server said: ${said.trim().slice(0, 200)}`);
          return said;
        }
        const n = await link.read(buffer);
        if (n === null) throw new Error('The mail server closed the connection');
        rest += decoder.decode(buffer.subarray(0, n), { stream: true });
      }
    };
    const ask = async (command: string, want: string) => { await write(utf8.encode(`${command}\r\n`)); return await answer(want); };

    await answer('220');
    let offers = await ask('EHLO rkbexamination.online', '250');
    if (port !== 465) {
      if (/STARTTLS/i.test(offers)) {
        await ask('STARTTLS', '220');
        link = await Deno.startTls(link as Deno.TcpConn, { hostname: host });
        offers = await ask('EHLO rkbexamination.online', '250');
      } else if (host !== '127.0.0.1') throw new Error('The mail server has no secure connection');
    }
    await ask('AUTH LOGIN', '334');
    await ask(Buffer.from(user, 'utf8').toString('base64'), '334');
    await ask(Buffer.from(password, 'utf8').toString('base64'), '235');
    await ask(`MAIL FROM:<${from}>`, '250');
    let taken = 0, refusal: unknown;
    for (const address of to) await ask(`RCPT TO:<${address}>`, '25').then(() => { taken++; }, (e) => { refusal = e; console.error('[bigMail] one address was refused'); });
    if (!taken) throw refusal; // one wrong address does not stop the mail to the others
    await ask('DATA', '354');

    const edge = `rkb_${crypto.randomUUID()}`;
    await write(utf8.encode([
      `From: ${header(name)} <${from}>`, `To: ${to.map((a) => `<${a}>`).join(',\r\n ')}`, `Subject: ${header(subject)}`,
      `Date: ${new Date().toUTCString().replace('GMT', '+0000')}`, `Message-ID: <${crypto.randomUUID()}@${from.split('@')[1]}>`, 'MIME-Version: 1.0',
      `Content-Type: multipart/mixed; boundary="${edge}"`, '',
      `--${edge}`, `Content-Type: multipart/related; boundary="${edge}_text"`, '',
      `--${edge}_text`, 'Content-Type: text/html; charset=utf-8', 'Content-Transfer-Encoding: base64', '', lines(Buffer.from(html, 'utf8').toString('base64')), '',
    ].join('\r\n')));
    const inside = files.filter((f) => f.cid), below = files.filter((f) => !f.cid);
    for (const [i, file] of [...inside, ...below].entries()) {
      const safe = file.filename.replace(/[^\w .,()-]/g, '_');
      if (i === inside.length) await write(utf8.encode(`--${edge}_text--\r\n`));
      await write(utf8.encode(`--${edge}${file.cid ? '_text' : ''}\r\nContent-Type: ${file.contentType}; name="${safe}"\r\n${file.cid ? `Content-ID: <${file.cid}>\r\n` : ''}Content-Disposition: ${file.cid ? 'inline' : 'attachment'}; filename="${safe}"\r\nContent-Transfer-Encoding: base64\r\n\r\n`));
      const all = Buffer.from(file.bytes.buffer, file.bytes.byteOffset, file.bytes.byteLength);
      for (let at = 0; at < all.length; at += BLOCK) await write(utf8.encode(`${lines(all.toString('base64', at, Math.min(all.length, at + BLOCK))).replace(/\r\n$/, '')}\r\n`));
    }
    if (!below.length) await write(utf8.encode(`--${edge}_text--\r\n`));
    await write(utf8.encode(`--${edge}--\r\n.\r\n`));
    await answer('250'); // from now on the mail is theirs
    await ask('QUIT', '221').catch(() => undefined);
  } finally {
    clearTimeout(timer);
    try { link.close(); } catch { /* closed */ }
  }
}
