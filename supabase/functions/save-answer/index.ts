import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

interface SaveAnswerRequest {
  session_id: string;
  question_id: string;
  selected_option: string | null;
  is_marked_for_review: boolean;
  text_answer?: string | null;
}

Deno.serve(async (req) => {

  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const internalUrl = Deno.env.get('SUPABASE_URL')!;
    const internalKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

    // Create primary client (where registrations live)
    const primaryClient = createClient(internalUrl, internalKey);

    const body: SaveAnswerRequest = await req.json();
    

    if (!body?.session_id || !body?.question_id) {
      console.error('[save-answer] FAIL: Missing session_id or question_id');
      return new Response(
        JSON.stringify({ 
          success: false, 
          error: `Missing required fields: ${!body?.session_id ? 'session_id ' : ''}${!body?.question_id ? 'question_id' : ''}` 
        }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Step 1: Verify session is active
    const { data: session, error: sessionError } = await primaryClient
      .from('exam_sessions')
      .select('id, is_completed, is_blocked, exam_status, start_time, registrations(exams(duration_minutes))')
      .eq('id', body.session_id)
      .maybeSingle();

    if (sessionError) {
      console.error('[save-answer] ERROR: Session query failed:', sessionError);
      return new Response(
        JSON.stringify({ success: false, error: 'Session query failed: ' + sessionError.message }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    if (!session) {
      console.error('[save-answer] ERROR: Session not found');
      return new Response(
        JSON.stringify({ success: false, error: 'Session not found. Please log in again.' }),
        { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }


    if (session.is_completed) {
      console.error('ERROR: Exam already submitted');
      return new Response(
        JSON.stringify({ success: false, error: 'Exam already submitted' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    if (session.is_blocked) {
      console.error('ERROR: Session is blocked');
      return new Response(
        JSON.stringify({ success: false, error: 'Session is blocked' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    if (session.exam_status === 'finally_submitted' || session.exam_status === 'terminated_by_admin') {
      return new Response(
        JSON.stringify({ success: false, error: 'Exam already submitted' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Server-side deadline: start_time + duration + small grace for network delay.
    // (exam-login resets start_time when an admin resumes a session.)
    const durationMin = Number((session as any).registrations?.exams?.duration_minutes || 0);
    if (session.start_time && durationMin > 0) {
      const GRACE_MS = 2 * 60_000;
      const deadline = new Date(session.start_time).getTime() + durationMin * 60_000 + GRACE_MS;
      if (Date.now() > deadline) {
        console.warn('[save-answer] Rejected: deadline passed for session', body.session_id);
        return new Response(
          JSON.stringify({ success: false, error: 'Exam time is over. Answers can no longer be changed.', error_code: 'TIME_OVER' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }
    }

    // Step 2: one write, new or changed
    const answer = {
      session_id: body.session_id,
      question_id: body.question_id,
      selected_option: body.selected_option,
      text_answer: body.text_answer ?? null,
      is_marked_for_review: body.is_marked_for_review,
      answered_at: new Date().toISOString(),
    };
    let { error: saveError } = await primaryClient.from('student_answers').upsert(answer, { onConflict: 'session_id,question_id' });
    if (saveError?.code === '42P10') {
      // This database has no unique rule for (session, question): look first, then write.
      const { data: existing, error: lookupError } = await primaryClient.from('student_answers').select('id')
        .eq('session_id', body.session_id).eq('question_id', body.question_id).limit(1);
      saveError = lookupError ?? (existing?.length
        ? await primaryClient.from('student_answers').update(answer).eq('id', existing[0].id)
        : await primaryClient.from('student_answers').insert(answer)).error;
    }
    if (saveError) {
      console.error('[save-answer] not saved:', saveError.message);
      return new Response(
        JSON.stringify({ success: false, error: 'Failed to save answer: ' + saveError.message }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    return new Response(
      JSON.stringify({ success: true }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (error) {
    console.error('=== SAVE ANSWER ERROR ===');
    console.error('Unexpected error:', error);
    return new Response(
      JSON.stringify({ success: false, error: 'Internal server error: ' + (error instanceof Error ? error.message : String(error)) }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
