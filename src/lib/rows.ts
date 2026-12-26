import { supabase } from '@/integrations/supabase/client';

/* eslint-disable @typescript-eslint/no-explicit-any -- works for any table */
const PAGE = 1000; // the server never returns more than this at once
const CHUNK = 100; // more ids than this make the web address too long

/** Every row of a query, however many there are. Give the query an order so no row is missed. */
export async function allRows<T = any>(query: () => any): Promise<{ data: T[]; error: any }> {
  const data: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data: page, error } = await query().range(from, from + PAGE - 1);
    if (error) return { data, error };
    data.push(...(page ?? []));
    if (!page || page.length < PAGE) return { data, error: null };
  }
}

export const chunks = <T,>(list: T[], size = CHUNK): T[][] =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

/** Rows whose `key` is one of `ids`. */
export async function rowsFor<T = any>(table: string, columns: string, key: string, ids: (string | null | undefined)[]): Promise<{ data: T[]; error: any }> {
  const unique = [...new Set(ids.filter(Boolean))] as string[];
  const parts = await Promise.all(chunks(unique).map((part) => (supabase as any).from(table).select(columns).in(key, part)));
  return { data: parts.flatMap((p) => p.data ?? []), error: parts.find((p) => p.error)?.error ?? null };
}

/** The exam's sessions with the student's name, newest first. */
export async function examSessions(examId: string, columns: string) {
  const { data: regs, error } = await allRows(() => supabase.from('registrations').select('id, registration_number, student_id').eq('exam_id', examId).order('id'));
  if (error) throw error;
  const [profiles, sessions] = await Promise.all([
    rowsFor('profiles', 'id, full_name, email', 'id', regs.map((r) => r.student_id)),
    rowsFor('exam_sessions', columns, 'registration_id', regs.map((r) => r.id)),
  ]);
  if (sessions.error) throw sessions.error;
  const regOf = new Map(regs.map((r) => [r.id, r])), profileOf = new Map(profiles.data.map((p) => [p.id, p]));
  return sessions.data
    .map((s) => {
      const reg = regOf.get(s.registration_id), profile = profileOf.get(reg?.student_id);
      return {
        ...s,
        registration: {
          registration_number: reg?.registration_number || '-',
          student: { id: reg?.student_id || '', full_name: profile?.full_name || 'Unknown student', email: profile?.email || '' },
        },
      };
    })
    .sort((a, b) => String(b.start_time ?? '').localeCompare(String(a.start_time ?? '')));
}
