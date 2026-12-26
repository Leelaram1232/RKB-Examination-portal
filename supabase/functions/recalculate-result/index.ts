import { refreshPublished } from '../_shared/appConnection.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { requireAdmin, auditLog } from '../_shared/auth.ts';
import { scoreExam } from '../_shared/scoring.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

interface RecalculateData {
  session_id: string;
}

Deno.serve(async (req) => {
  // PANIC LOG: If you see this, the function is reaching the script!
  console.log(`[RECALCULATE-RESULT] === Request Started: ${new Date().toISOString()} ===`);
  console.log(`[RECALCULATE-RESULT] Method: ${req.method}, URL: ${req.url}`);

  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  const denied = await requireAdmin(req, corsHeaders);
  if (denied) return denied;

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

    const primaryClient = createClient(supabaseUrl, supabaseKey);
    console.log('[RECALCULATE-RESULT] Using Portal Database');

    const rawBody = await req.text();
    console.log('[RECALCULATE-RESULT] Raw Body:', rawBody);
    
    if (!rawBody) {
      throw new Error('Empty request body');
    }

    const data: RecalculateData = JSON.parse(rawBody);
    console.log('[RECALCULATE-RESULT] Recalculating Session ID:', data.session_id);

    if (!data.session_id) {
      return new Response(
        JSON.stringify({ error: 'Missing session_id' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Get session with registration and exam details
    const { data: session, error: sessionError } = await primaryClient
      .from('exam_sessions')
      .select(`
        id,
        registration_id,
        is_completed,
        start_time,
        registration:registrations!exam_sessions_registration_id_fkey (
          id,
          student_id,
          exam_id,
          exam:exams!registrations_exam_id_fkey (
            id,
            total_marks,
            passing_marks,
            negative_marking,
            negative_mark_value,
            marks_per_question,
            marks_per_wrong
          )
        )
      `)
      .eq('id', data.session_id)
      .single();

    if (sessionError) {
      console.error('[recalculate-result] Database error fetching session:', sessionError);
      return new Response(
        JSON.stringify({ error: `Database error: ${sessionError.message}` }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    if (!session) {
      console.error('[recalculate-result] Session ID not found in database:', data.session_id);
      return new Response(
        JSON.stringify({ error: 'Session not found. Please ensure the exam was started correctly.' }),
        { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const registration = (session as any).registration;
    if (!registration) {
      console.error('[recalculate-result] Registration record missing for session');
      return new Response(
        JSON.stringify({ error: 'Session lacks a valid registration. Scoring aborted.' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const exam = registration.exam;
    if (!exam) {
      console.error('[recalculate-result] Exam record missing for registration');
      return new Response(
        JSON.stringify({ error: 'Exam settings not found for this session.' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const defaultMarksPerQuestion = exam.marks_per_question || 1; // Default to 1 instead of 4 if missing
    const negativeMarksValue = exam.marks_per_wrong || exam.negative_mark_value || 0;

    console.log('[recalculate-result] Evaluation Context:', {
      examId: exam.id,
      defaultMarks: defaultMarksPerQuestion,
      negativeMarking: !!exam.negative_marking,
      negativeValue: negativeMarksValue,
      passingMarks: exam.passing_marks
    });

    // Get all questions for this exam - use external client if questions were uploaded there
    const { data: questions, error: questionsError } = await primaryClient
      .from('questions')
      .select('*') // includes negative_marks once the exam formats migration is applied
      .eq('exam_id', exam.id);

    if (questionsError) {
      console.error('Error fetching questions:', questionsError);
      return new Response(
        JSON.stringify({ error: 'Failed to fetch questions' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    console.log('Total questions found:', questions?.length || 0);

    // Get student answers
    const { data: answers, error: answersError } = await primaryClient
      .from('student_answers')
      .select('question_id, selected_option, text_answer')
      .eq('session_id', data.session_id);

    if (answersError) {
      console.error('Error fetching answers:', answersError);
      return new Response(
        JSON.stringify({ error: 'Failed to fetch answers' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    console.log('Total answers found:', answers?.length || 0);

    // Shared scoring (same logic as recalculate-result)
    const score = scoreExam(exam, questions || [], answers || []);
    const correctCount = score.correct_count;
    const wrongCount = score.wrong_count;
    const unansweredCount = score.unanswered_count;
    const obtainedMarks = score.obtained_marks;
    const isPass = score.is_pass;
    const sectionScores = score.section_wise_scores;

    // Create result record
    const { data: result, error: resultError } = await primaryClient
      .from('results')
      .upsert({
        exam_id: exam.id,
        student_id: registration.student_id,
        session_id: data.session_id,
        total_marks: score.total_marks,
        obtained_marks: obtainedMarks,
        correct_count: correctCount,
        wrong_count: wrongCount,
        unanswered_count: unansweredCount,
        is_pass: isPass,
        section_wise_scores: sectionScores,
        calculated_at: new Date().toISOString(),
      }, { onConflict: 'session_id' })
      .select('id')
      .single();

    if (resultError) {
      console.error('Error creating result:', resultError);
      return new Response(
        JSON.stringify({ error: 'Failed to save results' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    console.log('Result recalculated successfully. Result ID:', result.id);

    // Marks changed after publishing: everyone's rank may move, so rank again straight away.
    await refreshPublished(primaryClient, exam.id);

    await auditLog(req, 'result_recalculated', 'exam_session', data.session_id, exam.id, { obtained_marks: obtainedMarks });
    return new Response(
      JSON.stringify({
        success: true,
        result_id: result.id,
        total_marks: exam.total_marks,
        obtained_marks: obtainedMarks,
        correct_count: correctCount,
        wrong_count: wrongCount,
        unanswered_count: unansweredCount,
        passing_marks: exam.passing_marks,
        is_pass: isPass,
        section_wise_scores: sectionScores,
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );

  } catch (error) {
    console.error('Unexpected error:', error);
    return new Response(
      JSON.stringify({ error: 'Internal server error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
