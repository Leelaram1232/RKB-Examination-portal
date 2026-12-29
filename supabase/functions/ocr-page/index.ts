import { requireAdmin } from '../_shared/auth.ts';
import { groqChat } from '../_shared/groq.ts';

/**
 * ocr-page (admin only)
 *
 * Reads ONE rendered exam page and returns structured questions plus bounding
 * boxes for diagrams and option images, so the admin's browser can crop the
 * real images. Processing page-by-page is more accurate and cheaper than
 * sending a whole PDF in one call.
 *
 * Body: { image: "data:image/jpeg;base64,...", page_number, text_layer?, provider? }
 *   text_layer: exact text extracted from a digital PDF page (improves accuracy)
 *   provider:   'auto' (Gemini, then Groq) | 'gemini' | 'groq'
 *
 * Boxes are [ymin, xmin, ymax, xmax] normalised to 0-1000.
 *
 * Secrets: GEMINI_API_KEY (+ optional GEMINI_OCR_MODEL),
 *          GROQ_API_KEY (+ optional GROQ_VISION_MODEL)
 */

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

type Box = [number, number, number, number];
type OptKey = 'A' | 'B' | 'C' | 'D';

interface PageQuestion {
  question_number: number;
  question_text: string;
  question_type: 'MCQ' | 'NUMERICAL' | 'MATCH_COLUMN';
  options: Partial<Record<OptKey, string>>;
  correct_option: OptKey | null;
  correct_answer: string | null;
  section_name: string | null;
  diagram_box: Box | null;
  option_boxes: Partial<Record<OptKey, Box>>;
  confidence: number;
  continues_from_previous_page: boolean;
}

const PROMPT = `You are an exact OCR and exam-structuring engine. Read this single exam page image.

Return ONLY JSON with this shape:
{
  "section_heading": string | null,
  "questions": [{
    "question_number": integer,
    "question_text": string,
    "question_type": "MCQ" | "NUMERICAL" | "MATCH_COLUMN",
    "options": {"A": string, "B": string, "C": string, "D": string},
    "correct_option": "A"|"B"|"C"|"D"|null,
    "correct_answer": string | null,
    "section_name": string | null,
    "diagram_box": [ymin, xmin, ymax, xmax] | null,
    "option_boxes": {"A": [ymin, xmin, ymax, xmax], ...},
    "confidence": number,
    "continues_from_previous_page": boolean
  }],
  "answer_key": [{"question_number": integer, "answer": string}]
}

Rules:
- Copy text EXACTLY as printed. Do not solve, rephrase, translate or invent anything.
- A number, sign or word you cannot read: write [?] in its place, never a guess, and lower "confidence".
- Write all mathematics in LaTeX inside $...$ (e.g. $\\frac{1}{2}$, $x^2$, $\\sqrt{3}$).
- Options: text only, without the "(A)"/"A." label. If an option is only a picture, use "" and give its option_boxes entry. Never give option_boxes for options that are text or formulas.
- diagram_box: tight box around the figure/diagram/graph/table-image belonging to the question (exclude question text). null if none.
- Boxes use [ymin, xmin, ymax, xmax] normalised 0-1000 relative to this page image.
- correct_option / correct_answer: ONLY if the answer is printed on the page (answer key, marked answer). Otherwise null.
- If the page is an answer key / solutions table, fill "answer_key" instead of "questions".
- continues_from_previous_page: true if the page starts mid-question (text with no question number at the top).
- confidence: 0-1, your certainty that text and options were read exactly.
- Skip headers, footers, page numbers, instructions and watermarks.`;

function clampBox(v: unknown): Box | null {
  if (!Array.isArray(v) || v.length !== 4) return null;
  const n = v.map((x) => Math.max(0, Math.min(1000, Number(x))));
  if (n.some((x) => !Number.isFinite(x))) return null;
  const [y1, x1, y2, x2] = n;
  if (y2 - y1 < 8 || x2 - x1 < 8) return null; // too small to be a real figure
  return [y1, x1, y2, x2];
}

const OPT_KEYS: OptKey[] = ['A', 'B', 'C', 'D'];

function normalize(raw: any) {
  const questions: PageQuestion[] = [];
  for (const q of Array.isArray(raw?.questions) ? raw.questions : []) {
    const num = Number(q?.question_number);
    const text = String(q?.question_text ?? '').trim();
    if (!Number.isFinite(num) && !q?.continues_from_previous_page) continue;
    if (!text && !q?.continues_from_previous_page) continue;

    const options: Partial<Record<OptKey, string>> = {};
    const optionBoxes: Partial<Record<OptKey, Box>> = {};
    for (const k of OPT_KEYS) {
      const t = q?.options?.[k] ?? q?.options?.[k.toLowerCase()];
      if (t != null) options[k] = String(t).trim();
      const b = clampBox(q?.option_boxes?.[k] ?? q?.option_boxes?.[k.toLowerCase()]);
      if (b) optionBoxes[k] = b;
    }

    const type = ['MCQ', 'NUMERICAL', 'MATCH_COLUMN'].includes(q?.question_type)
      ? q.question_type
      : (Object.keys(options).length ? 'MCQ' : 'NUMERICAL');
    const co = String(q?.correct_option ?? '').trim().toUpperCase().replace(/[^A-D]/g, '');

    questions.push({
      question_number: Number.isFinite(num) ? num : 0,
      question_text: text,
      question_type: type,
      options,
      correct_option: co.length === 1 ? (co as OptKey) : null,
      correct_answer: q?.correct_answer != null && String(q.correct_answer).trim() ? String(q.correct_answer).trim() : null,
      section_name: q?.section_name ? String(q.section_name).trim() : (raw?.section_heading ? String(raw.section_heading).trim() : null),
      diagram_box: clampBox(q?.diagram_box),
      option_boxes: optionBoxes,
      confidence: Math.max(0, Math.min(1, Number(q?.confidence ?? 0.5) || 0.5)),
      continues_from_previous_page: !!q?.continues_from_previous_page,
    });
  }

  const answer_key = (Array.isArray(raw?.answer_key) ? raw.answer_key : [])
    .map((a: any) => ({ question_number: Number(a?.question_number), answer: String(a?.answer ?? '').trim() }))
    .filter((a: { question_number: number; answer: string }) => Number.isFinite(a.question_number) && a.answer);

  return { questions, answer_key };
}

function parseJson(text: string): any {
  const cleaned = text.replace(/```(?:json)?/gi, '').replace(/```/g, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) return JSON.parse(cleaned.slice(start, end + 1));
    throw new Error('Model did not return valid JSON');
  }
}

function userText(pageNumber: number, textLayer?: string) {
  let t = `Page ${pageNumber}.`;
  if (textLayer && textLayer.trim().length > 40) {
    t += `\n\nThe PDF text layer for this page is below. Prefer its exact characters for words and numbers, but use the image for layout, math notation, question/option boundaries and diagrams:\n"""\n${textLayer.slice(0, 12000)}\n"""`;
  }
  return t;
}

async function readPage(only: 'gemini' | 'groq', image: string, pageNumber: number, textLayer?: string) {
  const { content, model } = await groqChat({
    only,
    models: ['qwen/qwen3.8-27b', 'qwen/qwen3.6-27b'],
    envKey: 'GROQ_VISION_MODEL',
    geminiEnvKey: 'GEMINI_OCR_MODEL',
    temperature: 0,
    maxTokens: 8000,
    budgetMs: 65_000, // two providers have to fit in Supabase's 150 seconds
    json: true,
    messages: [
      { role: 'system', content: PROMPT },
      { role: 'user', content: [{ type: 'text', text: userText(pageNumber, textLayer) }, { type: 'image_url', image_url: { url: image } }] },
    ],
  });
  return { raw: parseJson(content), model: only === 'groq' ? `groq:${model}` : model.replace('/', ':') };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });

  const denied = await requireAdmin(req, corsHeaders);
  if (denied) return denied;

  try {
    const body = await req.json().catch(() => null);
    const image = String(body?.image || '');
    const pageNumber = Number(body?.page_number) || 1;
    const textLayer = typeof body?.text_layer === 'string' ? body.text_layer : undefined;
    const provider = ['gemini', 'groq'].includes(body?.provider) ? body.provider : 'auto';

    if (!image.startsWith('data:image/')) return json({ success: false, error: 'image (data URL) is required' }, 400);
    if (image.length > 8_000_000) return json({ success: false, error: 'Page image too large' }, 413);

    const order: ('gemini' | 'groq')[] = provider === 'auto' ? ['gemini', 'groq'] : [provider];
    const errors: string[] = [];
    for (const only of order) {
      try {
        const { raw, model } = await readPage(only, image, pageNumber, textLayer);
        const result = normalize(raw);
        return json({ success: true, page_number: pageNumber, model, ...result });
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        console.error(`[ocr-page] page ${pageNumber} ${only} failed:`, msg);
        errors.push(msg);
      }
    }
    return json({ success: false, error: `All providers failed: ${errors.join(' | ')}` }, 502);
  } catch (e) {
    console.error('[ocr-page] unexpected error:', e instanceof Error ? e.message : e);
    return json({ success: false, error: 'Internal error' }, 500);
  }
});
