// deno-lint-ignore-file no-explicit-any
/* eslint-disable @typescript-eslint/no-explicit-any -- untyped JSON from Supabase / AI providers */
/**
 * Student credential check shared by student-facing functions that are NOT the exam
 * itself (hall ticket, answer review, ...). Same rules as exam-login: email +
 * DOB (DDMMYY) or an admin-set exam password, with rate limiting.
 */
import { clientIp, isRateLimited, recordAttempt, RATE_LIMIT_MESSAGE } from './rateLimit.ts';

export function dobPassword(dob: string): string {
  const raw = String(dob || '').trim();
  if (/^\d{6}$/.test(raw)) return raw;
  const iso = raw.match(/^(\d{4})[-/](\d{2})[-/](\d{2})/);
  if (iso) return `${iso[3]}${iso[2]}${iso[1].slice(-2)}`;
  const dmy = raw.match(/^(\d{2})[-/](\d{2})[-/](\d{4})$/);
  if (dmy) return `${dmy[1]}${dmy[2]}${dmy[3].slice(-2)}`;
  const d = new Date(raw);
  return `${String(d.getUTCDate()).padStart(2, '0')}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCFullYear()).slice(-2)}`;
}

export interface StudentCandidate {
  profile: { id: string; full_name: string; email: string; date_of_birth: string | null };
  registration: Record<string, any>;
}

/** Everyone registered for this exam with this email. Brothers and sisters may share one family email. */
export async function findCandidates(supabase: any, examId: string, email: string, registrationColumns: string): Promise<StudentCandidate[]> {
  const { data: profiles, error } = await supabase
    .from('profiles')
    .select('id, full_name, email, date_of_birth')
    .eq('email', String(email).toLowerCase().trim());
  if (error) throw new Error(`profile lookup failed: ${error.message}`);
  if (!profiles?.length) return [];
  const { data: registrations, error: regError } = await supabase
    .from('registrations')
    .select(`student_id, ${registrationColumns}`)
    .eq('exam_id', examId)
    .in('student_id', profiles.map((p: any) => p.id));
  if (regError) throw new Error(`registration lookup failed: ${regError.message}`);
  return (registrations || []).map((registration: any) => ({
    registration,
    profile: profiles.find((p: any) => p.id === registration.student_id),
  }));
}

export type PickResult = { kind: 'match'; student: StudentCandidate } | { kind: 'none' } | { kind: 'ambiguous' };

/**
 * Picks the student whose password was typed: an admin-set exam password first, else date of birth.
 * Twins on one email have the same date of birth, so they are 'ambiguous' until the admin sets passwords.
 */
export function pickStudent(candidates: StudentCandidate[], password: string): PickResult {
  const typed = String(password || '').trim();
  const digits = typed.replace(/\D/g, '');
  const byAdmin = typed ? candidates.filter((c) => String(c.registration.exam_password || '').trim() === typed) : [];
  const matches = byAdmin.length
    ? byAdmin
    : candidates.filter((c) => !!c.profile.date_of_birth && digits === dobPassword(c.profile.date_of_birth));
  if (matches.length === 1) return { kind: 'match', student: matches[0] };
  return { kind: matches.length ? 'ambiguous' : 'none' };
}

export const AMBIGUOUS_MESSAGE =
  'Two students share this email and date of birth. Please ask the administrator for your own exam password.';

export interface VerifiedStudent {
  profile: { id: string; full_name: string; email: string; date_of_birth: string | null };
  registration: Record<string, any>;
}

export type VerifyResult = { ok: true; student: VerifiedStudent } | { ok: false; status: number; error: string };

export async function verifyStudent(
  supabase: any,
  req: Request,
  scope: string,
  examId: string,
  email: string,
  password: string,
  registrationColumns = 'id, registration_number, approval_status, exam_password, photo_url, signature_url',
): Promise<VerifyResult> {
  if (!examId || !email || !password) return { ok: false, status: 400, error: 'Please fill in all required fields.' };
  const normEmail = String(email).toLowerCase().trim();
  const accountKey = `${examId}:${normEmail}`;
  const ip = clientIp(req);
  if (await isRateLimited(supabase, scope, accountKey, ip)) return { ok: false, status: 429, error: RATE_LIMIT_MESSAGE };

  const fail = async () => {
    await recordAttempt(supabase, scope, accountKey, ip, false);
    return { ok: false as const, status: 401, error: 'Invalid email or password. Use your date of birth (DDMMYY).' };
  };

  const cols = registrationColumns.includes('exam_password') ? registrationColumns : `${registrationColumns}, exam_password`;
  const picked = pickStudent(await findCandidates(supabase, examId, normEmail, cols), password);
  if (picked.kind === 'ambiguous') return { ok: false, status: 409, error: AMBIGUOUS_MESSAGE };
  if (picked.kind === 'none') return fail();
  const { profile, registration } = picked.student;

  await recordAttempt(supabase, scope, accountKey, ip, true);
  delete registration.exam_password;
  return { ok: true, student: { profile, registration } };
}

/** Signs a stored public-style URL of a private bucket (service-role client). */
export async function signStorageUrl(supabase: any, url: string | null | undefined, bucket: string, seconds = 3600) {
  if (!url) return null;
  const m = String(url).split('?')[0].match(new RegExp(`/storage/v1/object/(?:public|authenticated)/${bucket}/(.+)$`));
  if (!m) return url;
  const { data } = await supabase.storage.from(bucket).createSignedUrl(decodeURIComponent(m[1]), seconds);
  return data?.signedUrl || null;
}
