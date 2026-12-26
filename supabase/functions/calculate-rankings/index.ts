import { appEnv, pushResults } from '../_shared/appConnection.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { requireAdmin, auditLog } from '../_shared/auth.ts';
import { rankExam } from '../_shared/ranking.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

interface CalculateRankingsData {
  exam_id: string;
}

Deno.serve(async (req) => {
  console.log(`[CALCULATE-RANKINGS] === Request Started: ${new Date().toISOString()} ===`);
  
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  const denied = await requireAdmin(req, corsHeaders);
  if (denied) return denied;

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

    const supabase = createClient(supabaseUrl, supabaseKey);
    console.log('[CALCULATE-RANKINGS] Using Portal Database');

    const data: CalculateRankingsData = await req.json();
    console.log('[CALCULATE-RANKINGS] Data:', data);

    if (!data.exam_id) {
      return new Response(
        JSON.stringify({ error: 'Missing exam_id' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const summary = await rankExam(supabase, data.exam_id);
    if (summary.total_results === 0) {
      return new Response(
        JSON.stringify({ error: 'No results found for this exam' }),
        { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const { data: exam } = await supabase.from('exams').select('results_published').eq('id', data.exam_id).maybeSingle();
    if (exam?.results_published) await pushResults(supabase, data.exam_id, appEnv());

    await auditLog(req, 'ranks_calculated', 'exam', data.exam_id, data.exam_id, { results: summary.total_results, tie_break: summary.tie_break });
    return new Response(
      JSON.stringify({
        success: true,
        ...summary,
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );

  } catch (error: any) {
    console.error('[CALCULATE-RANKINGS] Unexpected error:', error);
    return new Response(
      JSON.stringify({ 
        error: 'Internal server error',
        details: error?.message || 'Unknown error'
      }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});

