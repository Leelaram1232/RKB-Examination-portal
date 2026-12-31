/**
 * Tables inside question text. They are kept as plain lines, so nothing in the database changes:
 *   | t (s) | 0 | 1 |
 *   |---|---|---|
 *   | v (m/s) | 0 | 5 |
 * The website shows them as real tables.
 */
export type Table = string[][];
export type TextPart = { text: string; table?: undefined } | { table: Table; text?: undefined };

export const MAX_ROWS = 12, MAX_COLUMNS = 8;
const RULE = /^\|(\s*:?-+:?\s*\|)+$/;
const ROW = /^\|.*\|$/;

/** The cells of one line. A | inside a formula or written \| belongs to its cell. */
function cells(line: string): string[] {
  const out = [''];
  let math = false;
  const s = line.trim().slice(1, -1);
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\\' && s[i + 1] === '|' && !math) { out[out.length - 1] += '|'; i++; continue; }
    if (s[i] === '\\' && i + 1 < s.length) { out[out.length - 1] += s[i] + s[++i]; continue; }
    if (s[i] === '$') math = !math;
    if (s[i] === '|' && !math) out.push('');
    else out[out.length - 1] += s[i];
  }
  // A single $ sign is not a formula.
  return math ? s.split('|').map((c) => c.trim()) : out.map((c) => c.trim());
}

/** Text and tables in turn. Without a table the text comes back as it is. */
export function splitTables(text: string): TextPart[] {
  if (!text.includes('|')) return [{ text }];
  const lines = text.split('\n'), parts: TextPart[] = [];
  let plain: string[] = [];
  const flush = () => { if (plain.join('').trim()) parts.push({ text: plain.join('\n') }); plain = []; };
  for (let i = 0; i < lines.length; i++) {
    if (!ROW.test(lines[i].trim()) || !RULE.test((lines[i + 1] ?? '').trim())) { plain.push(lines[i]); continue; }
    const rows = [cells(lines[i])];
    for (i += 2; i < lines.length && ROW.test(lines[i].trim()); i++) rows.push(cells(lines[i]));
    i--;
    flush();
    const wide = Math.max(...rows.map((r) => r.length));
    parts.push({ table: rows.map((r) => [...r, ...Array(wide - r.length).fill('')]) });
  }
  if (!parts.length) return [{ text }];
  flush();
  return parts;
}

export const hasTable = (text: string | null | undefined) => !!text && splitTables(text).some((p) => p.table);

/** The table as it is kept in the text. */
export function tableText(table: Table): string {
  const cell = (c: string) => c.replace(/\s*\n\s*/g, ' ').trim().replace(/\$[^$]*\$|\|/g, (m) => (m === '|' ? '\\|' : m));
  const row = (r: string[]) => `| ${r.map(cell).join(' | ')} |`;
  return [row(table[0]), `|${table[0].map(() => '---').join('|')}|`, ...table.slice(1).map(row)].join('\n');
}

export const joinParts = (parts: TextPart[]) => parts.map((p) => (p.table ? tableText(p.table) : p.text.replace(/^\n+|\n+$/g, ''))).join('\n');

/** For short lists: the words without the table. */
export const withoutTables = (text: string) => (hasTable(text) ? splitTables(text).map((p) => (p.table ? '[table]' : p.text.trim())).join(' ') : text);

/** The table an AI sent as {"columns":[...],"rows":[[...]]}, or null when it is not a whole one. */
export function cleanTable(raw: unknown): Table | null {
  const r = raw as { columns?: unknown; rows?: unknown } | null;
  if (!r || typeof r !== 'object' || !Array.isArray(r.columns) || !Array.isArray(r.rows)) return null;
  const wide = r.columns.length;
  if (wide < 2 || wide > MAX_COLUMNS || !r.rows.length || r.rows.length >= MAX_ROWS) return null;
  const table = [r.columns, ...r.rows].map((row) => (Array.isArray(row) ? row.map((c) => String(c ?? '').slice(0, 200).trim()) : []));
  if (table.some((row) => row.length !== wide) || table.slice(1).every((row) => row.every((c) => !c))) return null;
  return table;
}

/** Puts the table where the AI wrote [TABLE], else after the text. */
export function putTable(text: string, table: Table | null): string {
  const own = hasTable(text);
  const clean = (s: string) => s.replace(/[ \t]*\n?[ \t]*\[TABLE\][ \t]*\n?[ \t]*/gi, '\n').trim();
  if (!table || own) return clean(text);
  const at = text.search(/\[TABLE\]/i);
  if (at < 0) return `${text.trim()}\n${tableText(table)}`;
  return [clean(text.slice(0, at)), tableText(table), clean(text.slice(at + 7))].filter(Boolean).join('\n');
}
