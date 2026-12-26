import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { verifyStudent, signStorageUrl } from '../_shared/studentAuth.ts';

/**
 * hall-ticket (public, rate-limited)
 * Body: { exam_id, email, password }  — password = DOB (DDMMYY) or admin-set exam password
 * Returns the data needed to print an admit card. Only for APPROVED registrations.
 */

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });
  try {
    const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const body = await req.json().catch(() => ({}));

    const v = await verifyStudent(supabase, req, 'hall-ticket', body?.exam_id, body?.email, body?.password,
      'id, registration_number, approval_status, exam_password, photo_url, signature_url');
    if (!v.ok) return json({ success: false, error: v.error }, v.status);

    const { profile, registration } = v.student;
    if (registration.approval_status !== 'approved') {
      return json({ success: false, error: 'Your hall ticket will be available after your registration is approved.' }, 403);
    }

    const { data: exam } = await supabase
      .from('exams')
      .select('id, exam_name, exam_code, exam_date, exam_time, duration_minutes, instructions, total_marks')
      .eq('id', body.exam_id)
      .maybeSingle();
    if (!exam) return json({ success: false, error: 'Exam not found' }, 404);

    const { data: details } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', profile.id)
      .maybeSingle();

    const [photo, signature] = await Promise.all([
      signStorageUrl(supabase, registration.photo_url, 'student-uploads'),
      signStorageUrl(supabase, registration.signature_url, 'student-uploads'),
    ]);

    const d = (details || {}) as Record<string, unknown>;
    return json({
      success: true,
      ticket: {
        registration_number: registration.registration_number,
        full_name: profile.full_name,
        date_of_birth: profile.date_of_birth,
        gender: d.gender ?? null,
        class: d.class ?? null,
        school_name: d.school_name ?? null,
        city: d.city ?? null,
        photo_url: photo,
        signature_url: signature,
      },
      exam,
    });
  } catch (e) {
    console.error('[hall-ticket] error:', e instanceof Error ? e.message : e);
    return json({ success: false, error: 'Internal error' }, 500);
  }
});
