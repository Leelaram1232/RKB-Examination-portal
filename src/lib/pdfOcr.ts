import { supabase } from '@/integrations/supabase/client';
import { callServer } from '@/lib/supabase';

/**
 * Accurate page-by-page question extraction with real diagram capture.
 *
 *  1. Render each PDF page in the admin's browser (pdf.js) and read its text layer
 *     (digital PDFs give exact characters; scanned pages have none).
 *  2. Send one downscaled page image (+ text layer) to the `ocr-page` edge function.
 *  3. Crop the returned diagram / option-image boxes from the full-resolution
 *     render and upload them to the private `question-uploads` bucket.
 *  4. Merge questions across pages and apply any answer-key page.
 *
 * Pages are processed two at a time and released immediately to limit memory.
 * Finished pages are cached per file, so "retry" only re-processes failed pages.
 * Cancelling stops at once and gives back the questions of the finished pages.
 */

type OptKey = 'A' | 'B' | 'C' | 'D';
type Box = [number, number, number, number];
const OPT_KEYS: OptKey[] = ['A', 'B', 'C', 'D'];

export interface OcrQuestion {
  question_number: number;
  question_text: string;
  question_type: 'MCQ' | 'NUMERICAL' | 'MATCH_COLUMN';
  option_a?: string;
  option_b?: string;
  option_c?: string;
  option_d?: string;
  section_name: string;
  suggested_marks: number;
  correct_option: OptKey | null;
  correct_answer: string | null;
  solution_text: string | null;
  /** Answer confidence used by the review UI (0 = no answer found). */
  confidence_score: number;
  /** Model's confidence that the text was read exactly. */
  read_confidence: number;
  has_image: boolean;
  image_description: string | null;
  image_url: string | null;
  option_images: Partial<Record<OptKey, string>>;
  /** A picture was found but could not be stored. */
  picture_failed: boolean;
  page_number: number;
  selected: boolean;
}

interface PageQuestionDto {
  question_number: number;
  question_text: string;
  question_type: OcrQuestion['question_type'];
  options: Partial<Record<OptKey, string>>;
  correct_option: OptKey | null;
  correct_answer: string | null;
  section_name: string | null;
  diagram_box: Box | null;
  option_boxes: Partial<Record<OptKey, Box>>;
  confidence: number;
  continues_from_previous_page: boolean;
}

interface PageResult {
  page: number;
  questions: (PageQuestionDto & { image_url: string | null; option_images: Partial<Record<OptKey, string>>; picture_failed: boolean })[];
  answer_key: { question_number: number; answer: string }[];
  model: string;
}

export interface OcrProgress {
  done: number;
  total: number;
  failed: number[];
  message: string;
}

export interface OcrOptions {
  examId: string;
  provider?: 'auto' | 'gemini' | 'groq';
  signal?: AbortSignal;
  /** Only these pages of a PDF (default all). */
  pages?: number[];
  onProgress?: (p: OcrProgress) => void;
}

const RENDER_MAX_WIDTH = 2000; // full-res render used for crops
const AI_MAX_WIDTH = 1600; // image sent to the model
const RETRY_WIDTH = 1200; // a smaller picture is read faster
const BUSY_WAIT_MS = 25_000;
const CONCURRENCY = 2;
const pageCache = new Map<string, PageResult>();
/** Pages being read now. After a cancel they finish quietly, so "continue" does not ask for them twice. */
const running = new Map<string, Promise<PageResult>>();

const fileKey = (f: File) => `${f.name}:${f.size}:${f.lastModified}`;

async function loadPdf(file: File) {
  const pdfjs = await import('pdfjs-dist');
  const { default: workerUrl } = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  return pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
}

function scaledCopy(src: HTMLCanvasElement, maxWidth: number): HTMLCanvasElement {
  const scale = Math.min(1, maxWidth / src.width);
  const c = document.createElement('canvas');
  c.width = Math.round(src.width * scale);
  c.height = Math.round(src.height * scale);
  c.getContext('2d')!.drawImage(src, 0, 0, c.width, c.height);
  return c;
}

const FAILED = 'failed';

async function renderPdfPage(pdf: any, pageNumber: number): Promise<{ canvas: HTMLCanvasElement; text: string }> {
  const page = await pdf.getPage(pageNumber);
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: Math.min(3, RENDER_MAX_WIDTH / base.width) });
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport }).promise;

  const content = await page.getTextContent();
  const text = content.items
    .map((it: any) => (it.str ?? '') + (it.hasEOL ? '\n' : ' '))
    .join('')
    .replace(/[ \t]+/g, ' ')
    .trim();
  page.cleanup();
  return { canvas, text };
}

async function renderImageFile(file: File): Promise<{ canvas: HTMLCanvasElement; text: string }> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, RENDER_MAX_WIDTH / bmp.width);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  return { canvas, text: '' };
}

/** The address of the stored picture, null when the box is too small, 'failed' when it could not be stored. */
async function cropAndUpload(canvas: HTMLCanvasElement, box: Box, path: string): Promise<string | null> {
  const [y1, x1, y2, x2] = box;
  const padX = canvas.width * 0.008;
  const padY = canvas.height * 0.006;
  const sx = Math.max(0, Math.floor((x1 / 1000) * canvas.width - padX));
  const sy = Math.max(0, Math.floor((y1 / 1000) * canvas.height - padY));
  const ex = Math.min(canvas.width, Math.ceil((x2 / 1000) * canvas.width + padX));
  const ey = Math.min(canvas.height, Math.ceil((y2 / 1000) * canvas.height + padY));
  if (ex - sx < 12 || ey - sy < 12) return null;

  const c = document.createElement('canvas');
  c.width = ex - sx;
  c.height = ey - sy;
  c.getContext('2d')!.drawImage(canvas, sx, sy, c.width, c.height, 0, 0, c.width, c.height);
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'));
  c.width = 0;
  if (!blob) return FAILED;

  // Never overwrites: that needs more storage permissions, and every read has its own folder.
  const { error } = await supabase.storage.from('question-uploads').upload(path, blob, { contentType: 'image/png' });
  if (error) {
    console.error('[pdfOcr] crop upload failed:', error.message);
    return FAILED;
  }
  return supabase.storage.from('question-uploads').getPublicUrl(path).data.publicUrl;
}

async function processPage(
  canvas: HTMLCanvasElement,
  text: string,
  page: number,
  batch: string,
  opts: OcrOptions,
  width = AI_MAX_WIDTH,
): Promise<PageResult> {
  const aiCanvas = scaledCopy(canvas, width);
  const image = aiCanvas.toDataURL('image/jpeg', 0.85);
  aiCanvas.width = 0;

  const data = await callServer('ocr-page', { image, page_number: page, text_layer: text || undefined, provider: opts.provider || 'auto' }, 'The page took too long to read');

  const questions: PageResult['questions'] = [];
  for (const q of data.questions as PageQuestionDto[]) {
    const tag = `p${page}_q${q.question_number || 'x'}_${questions.length + 1}`;
    let picture_failed = false;
    const kept = (url: string | null) => {
      if (url !== FAILED) return url;
      picture_failed = true;
      return null;
    };
    const image_url = q.diagram_box
      ? kept(await cropAndUpload(canvas, q.diagram_box, `ocr/${opts.examId}/${batch}/${tag}.png`))
      : null;
    const option_images: Partial<Record<OptKey, string>> = {};
    for (const k of OPT_KEYS) {
      const b = q.option_boxes?.[k];
      if (!b) continue;
      const url = kept(await cropAndUpload(canvas, b, `ocr/${opts.examId}/${batch}/${tag}_${k}.png`));
      if (url) option_images[k] = url;
    }
    questions.push({ ...q, image_url, option_images, picture_failed });
  }
  return { page, questions, answer_key: data.answer_key || [], model: data.model };
}

/** [4, 5, 6, 9] gives "4 to 6, 9". */
export function pageList(pages: number[]): string {
  const runs: number[][] = [];
  for (const p of [...pages].sort((a, b) => a - b)) {
    const last = runs[runs.length - 1];
    if (last && last[last.length - 1] === p - 1) last.push(p);
    else runs.push([p]);
  }
  return runs.map((r) => (r.length > 1 ? `${r[0]} to ${r[r.length - 1]}` : `${r[0]}`)).join(', ');
}

function answerToOption(answer: string): OptKey | null {
  const a = answer.trim().toUpperCase().replace(/[()[\].\s]/g, '');
  if (/^[A-D]$/.test(a)) return a as OptKey;
  if (/^[1-4]$/.test(a)) return OPT_KEYS[Number(a) - 1]; // papers that number options (1)-(4)
  return null;
}

/** Merge per-page results into one ordered question list. */
export function mergePages(pages: PageResult[]): OcrQuestion[] {
  const out: OcrQuestion[] = [];
  const byNumber = new Map<number, OcrQuestion>();
  const key = new Map<number, string>();

  for (const p of [...pages].sort((a, b) => a.page - b.page)) {
    for (const a of p.answer_key) key.set(a.question_number, a.answer);

    for (const q of p.questions) {
      const last = out[out.length - 1];
      // Continuation of the previous page's last question
      const target = q.continues_from_previous_page && last && (!q.question_number || q.question_number === last.question_number)
        ? last
        : q.question_number ? byNumber.get(q.question_number) : undefined;

      if (target) {
        if (q.question_text && !target.question_text.includes(q.question_text)) {
          target.question_text = `${target.question_text}\n${q.question_text}`.trim();
        }
        for (const k of OPT_KEYS) {
          const field = `option_${k.toLowerCase()}` as 'option_a';
          if (!target[field] && q.options[k]) target[field] = q.options[k];
          if (!target.option_images[k] && q.option_images[k]) target.option_images[k] = q.option_images[k]!;
        }
        if (!target.image_url && q.image_url) target.image_url = q.image_url;
        target.picture_failed ||= !!q.picture_failed;
        target.correct_option ||= q.correct_option;
        target.correct_answer ||= q.correct_answer;
        target.read_confidence = Math.min(target.read_confidence, q.confidence);
        continue;
      }
      if (!q.question_number) continue; // orphan fragment with nothing to attach to

      const item: OcrQuestion = {
        question_number: q.question_number,
        question_text: q.question_text,
        question_type: q.question_type,
        option_a: q.options.A,
        option_b: q.options.B,
        option_c: q.options.C,
        option_d: q.options.D,
        section_name: q.section_name || 'General',
        suggested_marks: 4,
        correct_option: q.correct_option,
        correct_answer: q.correct_answer,
        solution_text: null,
        confidence_score: 0,
        read_confidence: q.confidence,
        has_image: false,
        image_description: null,
        image_url: q.image_url,
        option_images: { ...q.option_images },
        picture_failed: !!q.picture_failed,
        page_number: p.page,
        selected: true,
      };
      out.push(item);
      byNumber.set(item.question_number, item);
    }
  }

  for (const q of out) {
    const k = key.get(q.question_number);
    if (k) {
      if (q.question_type === 'MCQ') q.correct_option ||= answerToOption(k);
      else q.correct_answer ||= k;
    }
    q.has_image = !!q.image_url || Object.keys(q.option_images).length > 0;
    if (q.has_image) q.image_description = q.image_url ? 'Diagram captured from page' : 'Option images captured';

    // Answer confidence for the review UI: 0 = needs an answer
    const hasAnswer = q.question_type === 'MCQ' ? !!q.correct_option : !!q.correct_answer;
    let conf = hasAnswer ? q.read_confidence : 0;
    if (q.question_type === 'MCQ') {
      const filled = OPT_KEYS.filter((o) => q[`option_${o.toLowerCase()}` as 'option_a'] || q.option_images[o]).length;
      if (filled < 4) conf *= 0.6; // missing options: needs review
    }
    q.confidence_score = Math.round(conf * 100) / 100;
  }
  return out.sort((a, b) => a.question_number - b.question_number);
}

/** Run the full pipeline for a PDF or image file. */
export async function extractQuestionsAccurate(file: File, opts: OcrOptions): Promise<{
  questions: OcrQuestion[];
  failedPages: number[];
  /** Why the first failed page could not be read. */
  failedReason: string;
  /** Cancelled before every page was read. */
  stopped: boolean;
  /** Pages without a result, failed ones included. */
  notRead: number[];
  models: string[];
}> {
  const batch = `${Date.now()}`;
  const fk = fileKey(file);
  const isPdf = file.type === 'application/pdf';
  const pdf = isPdf ? await loadPdf(file) : null;
  const pages = Array.from({ length: pdf ? pdf.numPages : 1 }, (_, i) => i + 1).filter((p) => !pdf || !opts.pages || opts.pages.includes(p));
  if (!pages.length) {
    const count = pdf!.numPages;
    pdf!.destroy();
    throw new Error(`This file has only ${count} page${count === 1 ? '' : 's'}`);
  }
  const total = pages.length;
  const results: PageResult[] = [];
  const failed: number[] = [];
  const reasons = new Map<number, string>();
  let done = 0;

  const aborted = () => !!opts.signal?.aborted;
  const cancelled = new Promise<void>((r) => {
    if (aborted()) r();
    else opts.signal?.addEventListener('abort', () => r(), { once: true });
  });
  const report = (message: string) => { if (!aborted()) opts.onProgress?.({ done, total, failed: [...failed], message }); };
  report(`Reading ${total} page${total > 1 ? 's' : ''}...`);

  const queue = [...pages];
  const readNow = async (page: number, width?: number) => {
    const { canvas, text } = pdf ? await renderPdfPage(pdf, page) : await renderImageFile(file);
    try {
      const r = await processPage(canvas, text, page, batch, opts, width);
      // A page with a lost picture is read again when the file is attached again.
      if (!r.questions.some((q) => q.picture_failed)) pageCache.set(`${fk}:${page}`, r);
      return r;
    } finally {
      canvas.width = 0; // release memory
    }
  };
  const readOne = async (page: number, width?: number) => {
    const key = `${fk}:${page}`;
    let job = running.get(key);
    if (!job) {
      job = readNow(page, width).finally(() => running.delete(key));
      running.set(key, job);
    }
    results.push(await job);
  };
  const worker = async () => {
    while (queue.length && !aborted()) {
      const page = queue.shift()!;
      const cacheKey = `${fk}:${page}`;
      const cached = pageCache.get(cacheKey);
      if (cached) {
        results.push(cached);
      } else {
        try {
          await readOne(page);
        } catch (e) {
          console.error(`[pdfOcr] page ${page} failed:`, e);
          failed.push(page);
          reasons.set(page, (e as Error)?.message || '');
        }
      }
      done++;
      report(`Processed page ${done} of ${total}`);
    }
  };

  const readAll = async () => {
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, total) }, worker));
    // Failed pages get one more try, one at a time and with a smaller picture.
    for (const page of [...failed].sort((a, b) => a - b)) {
      if (aborted()) return;
      report(`Reading page ${page} once more`);
      if (/busy|too many|429/i.test(reasons.get(page) || '')) await Promise.race([cancelled, new Promise((r) => setTimeout(r, BUSY_WAIT_MS))]);
      if (aborted()) return;
      try {
        await readOne(page, RETRY_WIDTH);
        failed.splice(failed.indexOf(page), 1);
      } catch (e) {
        console.error(`[pdfOcr] page ${page} failed again:`, e);
        reasons.set(page, (e as Error)?.message || '');
      }
    }
  };
  // The file is closed when the pages that are still being read are done with it.
  await Promise.race([readAll().finally(() => pdf?.destroy()), cancelled]);

  const notRead = pages.filter((p) => !results.some((r) => r.page === p));
  return {
    questions: mergePages(results),
    stopped: aborted() && notRead.length > 0,
    notRead,
    failedPages: failed.sort((a, b) => a - b),
    failedReason: failed.length ? reasons.get(failed[0]) || '' : '',
    models: [...new Set(results.map((r) => r.model))],
  };
}
