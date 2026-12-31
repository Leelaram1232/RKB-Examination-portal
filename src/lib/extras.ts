import type { QuestionType } from '../../supabase/functions/_shared/examFormats.ts';
import type { Extra } from '../../supabase/functions/_shared/questionGen.ts';

export interface Part { subject: string; type: QuestionType; marks: number; count: number; extra?: Extra }

/**
 * Shares the wanted diagram and table questions out over the parts, larger parts first in line for more.
 * Matching lists have two lists already, so they get one only when nothing else is left.
 */
export function shareOut(parts: Part[], diagrams: number, tables: number): Part[] {
  const given = parts.map(() => ({ diagram: 0, table: 0 }));
  const give = (extra: Extra) => {
    const free = parts.map((p, i) => ({ i, used: given[i].diagram + given[i].table, p })).filter((x) => x.used < x.p.count);
    const usual = free.filter((x) => x.p.type !== 'MATCH_COLUMN'), list = usual.length ? usual : free;
    if (!list.length) return;
    list.sort((a, b) => (a.used + 1) / a.p.count - (b.used + 1) / b.p.count);
    given[list[0].i][extra]++;
  };
  for (let i = 0; i < diagrams; i++) give('diagram');
  for (let i = 0; i < tables; i++) give('table');
  return parts.flatMap((p, i) => {
    const { diagram, table } = given[i];
    return ([['diagram', diagram], ['table', table], [undefined, p.count - diagram - table]] as [Extra | undefined, number][])
      .filter(([, n]) => n > 0).map(([extra, count]) => ({ subject: p.subject, type: p.type, marks: p.marks, count, ...(extra ? { extra } : {}) }));
  });
}
