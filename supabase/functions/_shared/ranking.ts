// deno-lint-ignore-file no-explicit-any
/* eslint-disable @typescript-eslint/no-explicit-any -- untyped Supabase client */
import { computeRanks, normalizeTieBreak } from './scoring.ts';

export interface RankSummary {
  total_results: number;
  ranks_updated: number;
  failed_updates: number;
  tie_break: string;
  shared_rank_students: number;
}

/**
 * Calculates and saves rank + percentile for every result of an exam.
 * Shared ranks (1, 2, 2, 4): fully tied students get the same rank.
 * Throws if the results cannot be read; total_results is 0 when there are none.
 */
export async function rankExam(supabase: any, examId: string): Promise<RankSummary> {
  // select('*'): rank_tie_break may be missing on a database without migration 20261118000001
  const { data: exam, error: examError } = await supabase.from('exams').select('*').eq('id', examId).maybeSingle();
  if (examError) throw new Error(`Failed to load exam: ${examError.message}`);
  if (!exam) throw new Error('Exam not found');
  const tieBreak = normalizeTieBreak(exam.rank_tie_break);

  // Supabase returns at most 1000 rows per request, so read in pages.
  const PAGE = 1000;
  const results: any[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from('results')
      .select('id, obtained_marks, wrong_count, section_wise_scores')
      .eq('exam_id', examId)
      .order('id')
      .range(from, from + PAGE - 1);
    if (error) throw new Error(`Failed to fetch results: ${error.message}`);
    results.push(...(data || []));
    if (!data || data.length < PAGE) break;
  }

  const ranked = computeRanks(results, tieBreak);
  let updated = 0;
  let failed = 0;
  const CHUNK = 25;
  for (let i = 0; i < ranked.length; i += CHUNK) {
    const outcomes = await Promise.all(
      ranked.slice(i, i + CHUNK).map((r) =>
        supabase.from('results').update({ rank: r.rank, percentile: r.percentile }).eq('id', r.id),
      ),
    );
    for (const o of outcomes) o.error ? failed++ : updated++;
  }
  if (failed) console.error(`[ranking] ${failed} rank updates failed for exam ${examId}`);

  return {
    total_results: results.length,
    ranks_updated: updated,
    failed_updates: failed,
    tie_break: tieBreak,
    shared_rank_students: ranked.length - new Set(ranked.map((r) => r.rank)).size,
  };
}
