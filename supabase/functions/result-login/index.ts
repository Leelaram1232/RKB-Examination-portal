import { findCandidates, pickStudent, AMBIGUOUS_MESSAGE } from '../_shared/studentAuth.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { clientIp, isRateLimited, recordAttempt, RATE_LIMIT_MESSAGE } from '../_shared/rateLimit.ts';
import { buildReview } from '../_shared/review.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

interface LoginRequest {
  email: string;
  password: string; // DOB in DDMMYY format
  exam_id: string;
}

Deno.serve(async (req) => {
  console.log(`=== RESULT LOGIN: ${req.method} ${req.url} ===`);

  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const internalUrl = Deno.env.get('SUPABASE_URL')!;
    const internalKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

    const primaryClient = createClient(internalUrl, internalKey);
    console.log('[result-login] Using Portal Database');

    const rawBody = await req.text();
    if (!rawBody) throw new Error('Empty request body');
    const data: LoginRequest = JSON.parse(rawBody);
    
    console.log('[result-login] Request for exam:', data.exam_id);

    if (!data.email || !data.password || !data.exam_id) {
      return new Response(
        JSON.stringify({ success: false, error: 'Missing required fields' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Check if exam exists and results are published
    const { data: exam, error: examError } = await primaryClient
      .from('exams')
      .select('*')
      .eq('id', data.exam_id)
      .single();

    if (examError || !exam) {
      console.error('Exam not found:', examError);
      return new Response(
        JSON.stringify({ success: false, error: 'Exam not found' }),
        { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    if (!exam.results_published) {
      return new Response(
        JSON.stringify({ success: false, error: 'Results have not been published yet' }),
        { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Brute-force protection
    const accountKey = `${data.exam_id}:${String(data.email).toLowerCase().trim()}`;
    const ip = clientIp(req);
    if (await isRateLimited(primaryClient, 'result-login', accountKey, ip)) {
      return new Response(
        JSON.stringify({ success: false, error: RATE_LIMIT_MESSAGE }),
        { status: 429, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Find the student: everyone with this email who registered for this exam, then match the password
    const candidates = await findCandidates(
      primaryClient, data.exam_id, data.email,
      'id, registration_number, photo_url, signature_url, exam_password',
    );
    const picked = pickStudent(candidates, data.password);
    if (picked.kind !== 'match') {
      const [status, error] = picked.kind === 'ambiguous'
        ? [409, AMBIGUOUS_MESSAGE]
        : candidates.length === 0
          ? [404, 'No registration found for this exam with this email']
          : candidates.every((c) => !c.profile.date_of_birth)
            ? [400, 'Date of birth not set for this account']
            : [401, 'Invalid password. Please use your DOB (DDMMYY).'];
      if (picked.kind === 'none') await recordAttempt(primaryClient, 'result-login', accountKey, ip, false);
      return new Response(
        JSON.stringify({ success: false, error }),
        { status: status as number, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }
    const { profile, registration } = picked.student;

    // Get result for this student and exam
    const { data: result, error: resultError } = await primaryClient
      .from('results')
      .select('id, session_id, obtained_marks, correct_count, wrong_count, unanswered_count, is_pass, section_wise_scores, calculated_at, rank, percentile')
      .eq('student_id', profile.id)
      .eq('exam_id', data.exam_id)
      .single();

    if (resultError || !result) {
      console.error('Result not found:', resultError);
      return new Response(
        JSON.stringify({ success: false, error: 'No result found. You may not have attempted this exam.' }),
        { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    console.log('Result login successful');

    // student-uploads is private: hand the scorecard short-lived signed URLs
    const signStudentFile = async (url: string | null): Promise<string | null> => {
      if (!url) return null;
      const m = url.split('?')[0].match(/\/storage\/v1\/object\/(?:public|authenticated)\/student-uploads\/(.+)$/);
      if (!m) return url;
      const { data: signed } = await primaryClient.storage.from('student-uploads').createSignedUrl(decodeURIComponent(m[1]), 60 * 60);
      return signed?.signedUrl || null;
    };
    const [photoUrl, signatureUrl] = await Promise.all([
      signStudentFile(registration.photo_url),
      signStudentFile(registration.signature_url),
    ]);

    // Detailed answer review: only after publishing, and only if the exam allows it
    let review = null;
    if (exam.results_published && exam.show_answers_after_results && result.session_id) {
      try {
        review = await buildReview(primaryClient, exam, result.session_id);
      } catch (e) {
        console.error('[result-login] review failed:', e instanceof Error ? e.message : e);
      }
    }

    return new Response(
      JSON.stringify({
        success: true,
        student: {
          full_name: profile.full_name,
          email: profile.email,
          date_of_birth: profile.date_of_birth,
          registration_number: registration.registration_number,
          photo_url: photoUrl,
          signature_url: signatureUrl,
        },
        exam: {
          exam_name: exam.exam_name,
          exam_code: exam.exam_code,
          exam_date: exam.exam_date,
          total_marks: exam.total_marks,
          passing_marks: exam.passing_marks,
        },
        result: {
          obtained_marks: result.obtained_marks,
          correct_count: result.correct_count,
          wrong_count: result.wrong_count,
          unanswered_count: result.unanswered_count,
          is_pass: result.is_pass,
          section_wise_scores: result.section_wise_scores,
          calculated_at: result.calculated_at,
          rank: result.rank,
          percentile: result.percentile,
        },
        review,
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );

  } catch (error) {
    console.error('Unexpected error:', error);
    return new Response(
      JSON.stringify({ success: false, error: 'Internal server error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
