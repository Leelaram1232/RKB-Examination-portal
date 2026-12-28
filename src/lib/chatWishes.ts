const PAGES = /\bpages?\s*(\d[\d\s,&-]*(?:(?:to|and)\s*\d[\d\s,&-]*)*)/i;
/** What the AI can do besides reading. Anything else that comes with a file only means "read it", misspelled or not. */
const WORK = /\b(writ|mak|creat|generat|similar|solv|answer|explain|translat|chang|rewrit|hard|eas|check|convert|hint|solution|why|how|what|which|summar|topic|chapter|difficult)/i;

/** "3 to 7, 9" gives 3, 4, 5, 6, 7, 9. */
function numbers(text: string): number[] {
  const out = text.split(/,|and|&/i).flatMap((p) => {
    const [a, b] = p.split(/-|to/i).map((x) => Number(x.trim()));
    return a ? Array.from({ length: Math.max(1, Math.min(200, (b || a) - a + 1)) }, (_, i) => a + i) : [];
  });
  return [...new Set(out)];
}

/** What the teacher wants besides reading the file: "pages 3 to 7, then write 5 similar" gives "then write 5 similar". */
export function wishFor(text: string): string {
  const rest = text.replace(PAGES, ' ').trim();
  return WORK.test(rest) || /[^\x00-\x7F]/.test(rest.replace(/[^\p{L}]/gu, '')) ? rest : '';
}

/** "pages 3 to 7" or "page 2, 5" in the message that comes with a file. */
export function pagesNamed(text: string): number[] | undefined {
  const m = text.match(PAGES);
  const out = m ? numbers(m[1]) : [];
  return out.length ? out : undefined;
}

/**
 * "answer all questions", "fill the missing answers", "solve 5 to 20": work through the list, however long it is.
 * Gives the numbers named or 'all', and null for anything else, which goes to the chat.
 */
export function wantsAnswers(text: string): number[] | 'all' | null {
  const t = text.trim().toLowerCase().replace(/[.!?]+$/, '');
  if (t.length > 120 || !/\b(answers?|solve|key)\b/.test(t)) return null;
  if (/\b(writ|mak|creat|generat|explain|why|how|what|which|solution|similar|check|correct|wrong|change|don'?t|not|without)/.test(t)) return null;
  const range = t.match(/\b(?:answers?|solve)\b[a-z\s]*?(?:\b(?:questions?|qs?|numbers?)\b\s*)?(\d[\d\s,&-]*(?:(?:to|and)\s*\d[\d\s,&-]*)*)$/);
  if (range) return numbers(range[1]);
  if (/\d/.test(t)) return null;
  return /\b(all|every|each|remaining|rest|missing|them|these|those|questions|answers)\b/.test(t) && /\b(answer|solve|fill|find|give|add|get|put|complete|set|with)\b/.test(t) ? 'all' : null;
}
