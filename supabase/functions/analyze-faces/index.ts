import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { groqChat, groqKeys } from '../_shared/groq.ts';
import { isPhone } from '../_shared/phone.ts';
import { asDataUrl, PICTURES } from '../_shared/pictures.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

interface AnalyzeRequest {
  image_data: string; // base64 image data
  session_id: string;
  /** The line in the student's record this picture belongs to, with what the computer saw. */
  record_id?: string;
  expect?: 'phone' | 'multiple_people';
}

type FaceAnalysis = {
  face_count: number;
  /** Also a person whose face cannot be seen. Null: the AI did not say. */
  person_count: number | null;
  looking_at_screen: boolean;
  head_rotation: 'none' | 'slight' | 'significant';
  suspicious_objects: string[];
  confidence: number;
};

async function callVision(imageDataUrl: string): Promise<FaceAnalysis> {
  const system = `You are an exam proctoring AI that analyzes webcam images to detect:
1) Number of faces visible (0, 1, 2+), and number of people: also count a person who is turned away, partly in the picture or without a visible face
2) Whether the primary face is looking at the screen/camera
3) Head rotation level: none/slight/significant
4) Suspicious objects: phone/mobile, paper, book, notes, earbuds, another device, etc.

Respond ONLY with a JSON object in this exact format:
{
  "face_count": number,
  "person_count": number,
  "looking_at_screen": boolean,
  "head_rotation": "none" | "slight" | "significant",
  "suspicious_objects": string[],
  "confidence": number
}

Rules:
- suspicious_objects should be short labels (e.g. "phone", "paper", "book", "earbuds")
- Look carefully at the lower corners and the hands: a phone counts also when only a corner, its back or its camera lenses are in the picture. Then the label is "phone". A television, a computer screen, a fan or a calculator is not a phone.
- confidence must be 0.0..1.0
- If unsure, return best estimate with lower confidence.`;

  const { content } = await groqChat({
    only: 'groq', // webcam pictures are not sent to any other AI by this call
    models: ['qwen/qwen3.8-27b', 'qwen/qwen3.6-27b'],
    envKey: 'GROQ_VISION_MODEL',
    temperature: 0,
    maxTokens: 1000,
    messages: [
      { role: 'system', content: system },
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Analyze this webcam image for proctoring policy violations.' },
          { type: 'image_url', image_url: { url: imageDataUrl } },
        ],
      },
    ],
  });

  const jsonMatch = typeof content === 'string' ? content.match(/\{[\s\S]*\}/) : null;
  if (!jsonMatch) throw new Error('Vision response missing JSON');

  const parsed = JSON.parse(jsonMatch[0]) as Partial<FaceAnalysis>;
  return {
    face_count: typeof parsed.face_count === 'number' ? parsed.face_count : 1,
    person_count: typeof parsed.person_count === 'number' ? parsed.person_count : null,
    looking_at_screen: typeof parsed.looking_at_screen === 'boolean' ? parsed.looking_at_screen : true,
    head_rotation:
      parsed.head_rotation === 'none' || parsed.head_rotation === 'slight' || parsed.head_rotation === 'significant'
        ? parsed.head_rotation
        : 'none',
    suspicious_objects: Array.isArray(parsed.suspicious_objects)
      ? parsed.suspicious_objects.filter((s) => typeof s === 'string').slice(0, 10)
      : [],
    confidence: typeof parsed.confidence === 'number' ? Math.max(0, Math.min(1, parsed.confidence)) : 0, // not said: not sure
  };
}

const EXPECTS = { phone: 'Phone Detected', multiple_people: 'Multiple People Detected' };

/** When the check cannot run, nothing is held against the student. */
const UNSURE: FaceAnalysis = { face_count: 1, person_count: null, looking_at_screen: true, head_rotation: 'none', suspicious_objects: [], confidence: 0.4 };

Deno.serve(async (req) => {
  console.log('=== ANALYZE FACES START ===');

  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    const data: AnalyzeRequest = await req.json();
    console.log('[FACES] Analyzing image for session:', data.session_id);

    if (!data.image_data || !data.session_id) {
      return new Response(
        JSON.stringify({ error: 'Missing image_data or session_id' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Only analyse frames for a real, active exam session (prevents anyone with the
    // public anon key from spending the vision-model credits).
    const { data: activeSession, error: activeErr } = await supabase
      .from('exam_sessions')
      .select('id, is_completed')
      .eq('id', data.session_id)
      .maybeSingle();
    if (activeErr || !activeSession || activeSession.is_completed) {
      return new Response(
        JSON.stringify({ error: 'Invalid or inactive exam session' }),
        { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }
    if (typeof data.image_data !== 'string' || data.image_data.length > 2_000_000) {
      return new Response(
        JSON.stringify({ error: 'Image too large' }),
        { status: 413, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const { data: allowed, error: limitError } = await supabase.rpc('exam_ai_allow', { p_session: data.session_id });
    if (limitError) console.error('[FACES] No limit, the newest SQL is missing:', limitError.message);
    else if (!allowed) return new Response(JSON.stringify({ error: 'Too many checks' }), { status: 429, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

    let analysis = UNSURE;
    try {
      if (groqKeys().length) {
        // The second look judges the picture that is stored with the warning, not one the student's page sends now.
        let evidence: string | null = null;
        if (data.record_id && data.expect) {
          const { data: row } = await supabase.from('exam_sessions').select('proctoring_violations').eq('id', data.session_id).maybeSingle();
          const line = (Array.isArray(row?.proctoring_violations) ? row.proctoring_violations : []).find((r: { id?: string }) => r?.id === data.record_id) as { picture?: string; type?: string } | undefined;
          if (line?.picture && line.type === EXPECTS[data.expect]) {
            const { data: file } = await supabase.storage.from(PICTURES).download(`${data.session_id}/${line.picture}`);
            if (file) evidence = await asDataUrl(file);
          }
        }
        analysis = await callVision(evidence ?? data.image_data);
        // An unsure answer changes nothing: the warning stays as it is.
        if (evidence && analysis.confidence >= 0.5) {
          const seen = data.expect === 'phone' ? isPhone(analysis.suspicious_objects) : Math.max(analysis.face_count, analysis.person_count ?? 0) > 1;
          const known = seen || data.expect === 'phone' || analysis.person_count !== null;
          const { error: checkError } = !known ? { error: null } : await supabase.rpc('exam_check', { p_session: data.session_id, p_id: String(data.record_id), p_check: seen ? 'agrees' : 'not_seen' });
          if (checkError) console.error('[FACES] Check not stored:', checkError.message);
        }
      }
    } catch (e) {
      console.error('[FACES] Analysis failed:', e);
    }

    // Determine violations (do NOT write to DB here; ExamInterface is the source of truth for violations/count)
    const violations: string[] = [];
    let shouldAutoSubmit = false;

    if (analysis.face_count === 0) {
      violations.push('No Face Detected');
    } else if (analysis.face_count > 1) {
      violations.push('Multiple Faces Detected');
      shouldAutoSubmit = true; // Critical violation
    }

    if (analysis.head_rotation === 'significant') {
      violations.push('Head Rotation Detected');
    }

    if (analysis.suspicious_objects && analysis.suspicious_objects.length > 0) {
      violations.push(`Suspicious Objects: ${analysis.suspicious_objects.join(', ')}`);
    }

    console.log('[FACES] Analysis complete:', { violations, shouldAutoSubmit });

    return new Response(
      JSON.stringify({
        success: true,
        analysis,
        violations,
        should_auto_submit: shouldAutoSubmit,
        multiple_faces: analysis.face_count > 1,
        face_not_visible: analysis.face_count === 0
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );

  } catch (error) {
    console.error('[FACES] Error:', error);
    return new Response(
      JSON.stringify({ error: 'Internal server error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
