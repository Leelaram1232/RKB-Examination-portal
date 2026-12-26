import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { requireAdmin, auditLog } from '../_shared/auth.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

interface UpdateAnswersRequest {
  session_id: string;
  changes: Array<{ 
    question_id: string; 
    selected_option?: string | null; 
    text_answer?: string | null;
  }>;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const internalUrl = Deno.env.get('SUPABASE_URL')!;
    const internalKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

    const primaryClient = createClient(internalUrl, internalKey);
    console.log('[admin-update-answers] Using Portal Database');

    // 1) Validate caller: only admins (or internal service calls) may read or change answers
    const denied = await requireAdmin(req, corsHeaders);
    if (denied) return denied;

    // --- HANDLE GET (Fetch session details) ---
    if (req.method === 'GET') {
      const url = new URL(req.url);
      const sessionId = url.searchParams.get('session_id');
      if (!sessionId || sessionId === 'undefined' || sessionId === 'null') {
        return new Response(JSON.stringify({ error: 'Invalid sessionID provided' }), { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
      }

      console.log(`[admin-update-answers] Fetching details for session: ${sessionId}`);

      // Fetch session with relations
      const { data: session, error: sErr } = await primaryClient
        .from('exam_sessions')
        .select(`
          id, 
          registration:registrations (
            registration_number, 
            exam_id, 
            student_id, 
            profiles (full_name), 
            exams (exam_name)
          )
        `)
        .eq('id', sessionId)
        .maybeSingle();

      if (sErr) {
        console.error('[admin-update-answers] Query error:', sErr);
        return new Response(JSON.stringify({ error: 'Database query failed', details: sErr.message }), { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
      }

      if (!session) {
        console.warn(`[admin-update-answers] Session ${sessionId} not found.`);
        return new Response(JSON.stringify({ error: 'Session not found in master DB' }), { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
      }

      console.log(`[admin-update-answers] Found session:`, session.id);

      const reg = (session as any).registration;
      if (!reg) {
        return new Response(JSON.stringify({ error: 'Registration data missing for session' }), { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
      }
      
      // Fetch Questions
      const { data: questions, error: qErr } = await primaryClient
        .from('questions')
        .select('id, question_number, question_text, option_a, option_b, option_c, option_d, correct_option, correct_answer, section_name, marks, question_type')
        .eq('exam_id', reg.exam_id)
        .order('question_number');

      if (qErr) console.error('[admin-update-answers] Questions error:', qErr);

      // Fetch Answers
      const { data: answers, error: aErr } = await primaryClient
        .from('student_answers')
        .select('question_id, selected_option, text_answer')
        .eq('session_id', sessionId);

      if (aErr) console.error('[admin-update-answers] Answers error:', aErr);

      return new Response(
        JSON.stringify({ success: true, debug_tag: 'v5', session, questions, answers }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // --- HANDLE POST (Update answers) ---
    const body: UpdateAnswersRequest = await req.json();
    if (!body?.session_id || !Array.isArray(body.changes)) {
      return new Response(JSON.stringify({ error: 'Missing fields' }), { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }

    const now = new Date().toISOString();
    console.log(`[admin-update-answers] Processing ${body.changes.length} changes for session ${body.session_id}`);

    for (const ch of body.changes) {
      // 1) Delete any existing answer for this question in this session to avoid duplicates
      // This is safer than upsert which requires a unique constraint that might be missing
      const { error: delErr } = await primaryClient.from('student_answers')
        .delete()
        .eq('session_id', body.session_id)
        .eq('question_id', ch.question_id);

      if (delErr) {
        console.error(`[admin-update-answers] Delete error for Q:${ch.question_id}:`, delErr);
        return new Response(
          JSON.stringify({ error: 'Failed to clear old answer', details: delErr.message }), 
          { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      // 2) Insert the new/updated answer
      const { error: insErr } = await primaryClient.from('student_answers').insert({
        session_id: body.session_id,
        question_id: ch.question_id,
        selected_option: ch.selected_option ?? null,
        text_answer: ch.text_answer ?? null,
        answered_at: now,
        is_marked_for_review: false,
      });
      
      if (insErr) {
        console.error(`[admin-update-answers] Insert error for Q:${ch.question_id}:`, insErr);
        return new Response(
          JSON.stringify({ 
            error: 'Database save failed', 
            details: insErr.message, 
            hint: 'This is often a Row-Level Security (RLS) violation. Ensure your Service Role Key is correct or add an Admin RLS policy.' 
          }), 
          { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }
    }

    await auditLog(req, 'answers_edited', 'exam_session', body.session_id, null, { changes: body.changes.length });
    return new Response(JSON.stringify({ success: true }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

  } catch (error) {
    console.error('Error:', error);
    return new Response(JSON.stringify({ error: error instanceof Error ? error.message : 'Internal error' }), { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  }
});
