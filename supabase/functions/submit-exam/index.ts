import { refreshPublished } from '../_shared/appConnection.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { isPrivilegedCaller } from '../_shared/auth.ts';
import { scoreExam } from '../_shared/scoring.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

interface SubmitExamData {
  session_id: string;
  is_auto_submit?: boolean;
  is_terminated_by_admin?: boolean;
}

// Valid exam statuses for submission
const SUBMITTABLE_STATUSES = ['in_progress', 'resumed'];

Deno.serve(async (req) => {
  console.log(`=== SUBMIT EXAM: ${req.method} ${req.url} ===`);

  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const internalUrl = Deno.env.get('SUPABASE_URL')!;
    const internalKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

    // Create client
    const supabase = createClient(internalUrl, internalKey);
    console.log('[submit-exam] Using Portal Database');

    const data: SubmitExamData = await req.json();

    // Only an admin may mark a submission as 'terminated by admin'; a student's
    // browser must not be able to set this flag itself.
    if (data?.is_terminated_by_admin && !(await isPrivilegedCaller(req))) {
      data.is_terminated_by_admin = false;
    }
    console.log('[submit-exam] Parsed Data:', { 
      session_id: data?.session_id, 
      is_auto: data?.is_auto_submit 
    });

    if (!data?.session_id) {
      return new Response(
        JSON.stringify({ success: false, error: 'Missing session_id' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Get session with registration and exam details - now including exam_status
    const { data: session, error: sessionError } = await supabase
      .from('exam_sessions')
      .select(`
        id,
        registration_id,
        is_completed,
        is_auto_submitted,
        is_blocked,
        exam_status,
        start_time,
        registrations (
          id,
          student_id,
          exam_id,
          exams (*)
        )
      `)
      .eq('id', data.session_id)
      .single();

    if (sessionError || !session) {
      console.error('Session not found:', sessionError);
      return new Response(
        JSON.stringify({ success: false, error: 'Your exam session has expired. Please contact administration.' }),
        { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // NEW: Check exam_status instead of just is_completed
    const currentStatus = session.exam_status || 'in_progress';
    console.log('[submit-exam] Current session status:', currentStatus);
    
    // If already finally_submitted: idempotent success when the result exists
    // (a retry after a lost response must not tell the student it failed).
    if (currentStatus === 'finally_submitted' || currentStatus === 'terminated_by_admin') {
      const { data: done } = await supabase.from('results').select('id').eq('session_id', data.session_id).maybeSingle();
      if (done) {
        return new Response(
          JSON.stringify({ success: true, already_submitted: true, result_id: done.id }),
          { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }
    }
    if (currentStatus === 'finally_submitted') {
      return new Response(
        JSON.stringify({ success: false, error: 'You have already submitted this exam. No further changes are allowed.' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // If blocked (not resumed), reject
    if (currentStatus === 'blocked') {
      return new Response(
        JSON.stringify({ success: false, error: 'Your exam session is blocked due to violations. Please contact administration.' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Allow submission for: in_progress, resumed, and auto_submitted (if admin allowed resume)
    if (!SUBMITTABLE_STATUSES.includes(currentStatus) && currentStatus !== 'auto_submitted') {
      // Check if is_completed is true (old logic fallback)
      if (session.is_completed) {
        return new Response(
          JSON.stringify({ success: false, error: 'You have already submitted this exam.' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }
    }

    const registration = session.registrations as any;
    const exam = registration.exams;

    // "Submit only when the time is over": violations and the end of the time still submit, and so can an admin.
    if (exam.submit_only_at_end && !data.is_auto_submit && !data.is_terminated_by_admin && session.start_time) {
      const endsAt = new Date(session.start_time).getTime() + Number(exam.duration_minutes || 0) * 60_000;
      if (Date.now() < endsAt - 30_000 && !(await isPrivilegedCaller(req))) {
        return new Response(
          JSON.stringify({ success: false, too_early: true, error: 'You can submit only when the exam time is over.' }),
          { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }
    }

    const defaultMarksPerQuestion = exam.marks_per_question || 4;
    const negativeMarksValue = exam.marks_per_wrong || exam.negative_mark_value || 1;

    console.log('Exam evaluation settings:', {
      examId: exam.id,
      totalMarks: exam.total_marks,
      passingMarks: exam.passing_marks,
      defaultMarksPerQuestion,
      negativeMarking: exam.negative_marking,
      negativeMarksValue,
      currentStatus
    });

    // Check if result already exists
    const { data: existingResult } = await supabase
      .from('results')
      .select('id')
      .eq('session_id', data.session_id)
      .single();

    // For resumed sessions, delete old result before creating new one
    if (existingResult && currentStatus === 'resumed') {
      console.log('Deleting old result for resumed session:', existingResult.id);
      await supabase.from('results').delete().eq('id', existingResult.id);
    } else if (existingResult && currentStatus !== 'resumed') {
      // If result exists and not resumed, this is already evaluated
      return new Response(
        JSON.stringify({ success: false, error: 'Your exam has already been evaluated.' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Get all questions for this exam with section_name for section-wise scoring
    const questionsClient = supabase;
    const { data: questions, error: questionsError } = await questionsClient
      .from('questions')
      .select('*') // includes negative_marks once the exam formats migration is applied
      .eq('exam_id', exam.id);

    if (questionsError) {
      console.error('Error fetching questions:', questionsError);
      return new Response(
        JSON.stringify({ success: false, error: 'Failed to load exam questions. Please try again.' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    console.log('Total questions for exam:', questions?.length || 0);

    // Get student answers
    const { data: answers, error: answersError } = await supabase
      .from('student_answers')
      .select('question_id, selected_option, text_answer')
      .eq('session_id', data.session_id);

    if (answersError) {
      console.error('Error fetching answers:', answersError);
      return new Response(
        JSON.stringify({ success: false, error: 'Failed to retrieve your answers. Please try again.' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    console.log('Total student answers:', answers?.length || 0);

    // Shared scoring (same logic as recalculate-result)
    const score = scoreExam(exam, questions || [], answers || []);
    const correctCount = score.correct_count;
    const wrongCount = score.wrong_count;
    const unansweredCount = score.unanswered_count;
    const obtainedMarks = score.obtained_marks;
    const isPass = score.is_pass;
    const sectionScores = score.section_wise_scores;

    console.log('Final evaluation:', {
      correctCount,
      wrongCount,
      unansweredCount,
      obtainedMarks,
      passingMarks: exam.passing_marks,
      isPass,
      sectionScores
    });

    // Mark session as completed with new exam_status
    const { error: updateSessionError } = await supabase
      .from('exam_sessions')
      .update({
        is_completed: true,
        submitted_at: new Date().toISOString(),
        end_time: new Date().toISOString(),
        is_auto_submitted: data.is_auto_submit || false,
        is_blocked: false,
        exam_status: data.is_terminated_by_admin ? 'terminated_by_admin' : 'finally_submitted',
      })
      .eq('id', data.session_id);

    if (updateSessionError) {
      console.error('Error updating session:', updateSessionError);
      return new Response(
        JSON.stringify({ success: false, error: 'Failed to save your submission. Please try again.' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Disable exam login
    const { error: disableLoginError } = await supabase
      .from('registrations')
      .update({ exam_login_enabled: false })
      .eq('id', registration.id);

    if (disableLoginError) {
      console.error('Error disabling login:', disableLoginError);
    }

    // Create result record
    const { data: result, error: resultError } = await supabase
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
        JSON.stringify({ success: false, error: 'Failed to calculate results. Please contact administration.' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    console.log('Exam submitted successfully. Result ID:', result.id);
    await refreshPublished(supabase, exam.id); // only does something for a submission after publishing

    return new Response(
      JSON.stringify({
        success: true,
        // No marks here: this reply goes to the student's browser before results are published.
        result_id: result.id,
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );

  } catch (error) {
    console.error('Unexpected error:', error);
    return new Response(
      JSON.stringify({ success: false, error: 'An unexpected error occurred. Please try again or contact administration.' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
