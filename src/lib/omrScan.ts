import { supabase } from '@/integrations/supabase/client';
import type { PrintRow, SheetPage } from '../../supabase/functions/_shared/omrSheet';
import type { ScoringExam, ScoringQuestion } from '../../supabase/functions/_shared/scoring';
import type { OmrLayout } from './omr';
import { loadSheetStudents, type SheetStudent } from './omrData';
import { findSheet, isBlank, qrParts, qrPlace, readCircles, type Frame, type Grey } from './omrRead';
import { allRows, chunks, rowsFor } from './rows';
import { callServer } from './supabase';

/* eslint-disable @typescript-eslint/no-explicit-any -- the tables are newer than the generated types */
const db = supabase as any;
const BUCKET = 'omr-scans';
/** 200 dots per inch. The kept picture is smaller, but can still be read again. */
const READ_WIDTH = 1654, KEEP_WIDTH = 1100;

export interface ScanRow extends SheetPage { frame: Frame; stats: { read?: string[] } | null; picture: string | null }
export interface Saved { marks: number; session: string }
export type LiveQuestion = ScoringQuestion & { question_text: string | null; option_a: string | null; option_b: string | null; option_c: string | null; option_d: string | null };
export type ScanPrint = PrintRow & { layout: OmrLayout; created_at: string };
export interface ScanData {
  exam: ScoringExam & { id: string; exam_name: string; exam_code: string; results_published: boolean | null; app_test_id: string | null; public_registration: boolean | null };
  prints: ScanPrint[]; students: SheetStudent[]; questions: LiveQuestion[]; rows: ScanRow[];
  /** By registration. */
  results: Map<string, Saved>; online: Set<string>;
  /** Students whose saved marks came from a sheet. */
  paper: Set<string>;
}

const COLUMNS = 'id, code, page, number, registration_id, filled, unsure, checked, frame, stats, picture, created_at, saved_at';

export async function loadScan(examId: string): Promise<ScanData> {
  const read = async <T,>(query: () => any) => { const { data, error } = await allRows<T>(query); if (error) throw new Error(error.message); return data; };
  const [exam, prints, students, questions, rows, results] = await Promise.all([
    supabase.from('exams').select('*').eq('id', examId).maybeSingle(),
    read<ScanPrint>(() => db.from('omr_prints').select('code, layout, sets, questions, created_at').eq('exam_id', examId).order('created_at').order('id')),
    loadSheetStudents(examId),
    read<LiveQuestion>(() => supabase.from('questions').select('*').eq('exam_id', examId).order('id')),
    read<ScanRow>(() => db.from('omr_sheets').select(COLUMNS).eq('exam_id', examId).order('id')),
    read<{ session_id: string; obtained_marks: number }>(() => supabase.from('results').select('session_id, obtained_marks').eq('exam_id', examId).order('id')),
  ]);
  if (exam.error) throw new Error(exam.error.message);
  if (!exam.data) throw new Error('This exam was not found.');
  const sessions = await rowsFor<{ id: string; registration_id: string; on_paper: boolean }>('exam_sessions', 'id, registration_id, on_paper', 'registration_id', students.map((s) => s.id));
  if (sessions.error) throw new Error(sessions.error.message);
  const marks = new Map(results.map((r) => [r.session_id, Number(r.obtained_marks)]));
  return {
    exam: exam.data as never, prints, students, questions, rows,
    results: new Map(sessions.data.filter((s) => marks.has(s.id)).map((s) => [s.registration_id, { marks: marks.get(s.id)!, session: s.id }])),
    online: new Set(sessions.data.filter((s) => !s.on_paper).map((s) => s.registration_id)),
    paper: new Set(sessions.data.filter((s) => s.on_paper && marks.has(s.id)).map((s) => s.registration_id)),
  };
}

// ---------------------------------------------------------------- reading files

type Canvas = HTMLCanvasElement;
const canvasOf = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = Math.round(w); c.height = Math.round(h); return c; };
const context = (c: Canvas) => c.getContext('2d', { willReadFrequently: true })!;

function greyOf(c: Canvas): Grey {
  const { data } = context(c).getImageData(0, 0, c.width, c.height), out = new Uint8Array(c.width * c.height);
  for (let i = 0, j = 0; i < out.length; i++, j += 4) out[i] = (data[j] * 77 + data[j + 1] * 150 + data[j + 2] * 29) >> 8;
  return { data: out, w: c.width, h: c.height };
}

function drawGrey(g: Grey): Canvas {
  const c = canvasOf(g.w, g.h), image = new ImageData(g.w, g.h);
  for (let i = 0, j = 0; i < g.data.length; i++, j += 4) { image.data[j] = image.data[j + 1] = image.data[j + 2] = g.data[i]; image.data[j + 3] = 255; }
  context(c).putImageData(image, 0, 0);
  return c;
}

async function qrText(g: Grey, frame: Frame): Promise<string | null> {
  const { default: jsQR } = await import('jsqr');
  const sheet = drawGrey(g);
  // A smaller or larger copy helps when dust or a crease spoils the first try.
  for (const [margin, zoom] of [[3, 1], [2, 2], [5, 1.5], [3, 0.7]]) {
    const p = qrPlace(g, frame, margin), c = canvasOf(p.w * zoom, p.h * zoom), x = context(c);
    x.drawImage(sheet, p.x, p.y, p.w, p.h, 0, 0, c.width, c.height);
    const found = jsQR(x.getImageData(0, 0, c.width, c.height).data, c.width, c.height)?.data;
    if (qrParts(found)) return found!;
  }
  return null;
}

const jpeg = (g: Grey) => new Promise<Blob | null>((done) => {
  const full = drawGrey(g), k = Math.min(1, KEEP_WIDTH / g.w), small = canvasOf(g.w * k, g.h * k), x = context(small);
  x.imageSmoothingQuality = 'high';
  x.drawImage(full, 0, 0, small.width, small.height);
  small.toBlob(done, 'image/jpeg', 0.45);
});

export type PageRead =
  | { kind: 'blank' }
  | { kind: 'lost'; preview: string }
  | { kind: 'sheet'; row: Pick<ScanRow, 'code' | 'page' | 'number' | 'filled' | 'unsure' | 'frame'> & { stats: object }; picture: Blob | null };

async function readPage(grey: Grey, prints: ScanPrint[]): Promise<PageRead> {
  const found = findSheet(grey);
  if (!found) {
    if (isBlank(grey)) return { kind: 'blank' };
    const c = drawGrey(grey), k = 260 / grey.w, small = canvasOf(260, grey.h * k);
    context(small).drawImage(c, 0, 0, small.width, small.height);
    return { kind: 'lost', preview: small.toDataURL('image/jpeg', 0.6) };
  }
  const qr = qrParts(await qrText(found.grey, found.frame)), print = qr && prints.find((p) => p.code === qr.code), known = print && print.layout.pages[qr.page];
  const marks = known ? readCircles(found.grey, found.frame, print.layout, qr.page) : { filled: [], unsure: [], stats: {} };
  return {
    kind: 'sheet', picture: await jpeg(found.grey),
    row: { code: qr?.code ?? null, page: qr?.page ?? null, number: qr?.number ?? null, filled: marks.filled, unsure: marks.unsure, frame: found.frame, stats: { ...marks.stats, read: marks.filled } },
  };
}

/** Every page of a PDF or picture, one after the other, so that hundreds of sheets do not fill the memory. */
export async function readFile(file: File, prints: ScanPrint[], onPage: (page: PageRead, no: number, of: number) => Promise<void>, stopped: () => boolean) {
  if (file.type.startsWith('image/')) {
    const bitmap = await createImageBitmap(file), k = READ_WIDTH / Math.min(bitmap.width, bitmap.height), c = canvasOf(bitmap.width * k, bitmap.height * k);
    context(c).drawImage(bitmap, 0, 0, c.width, c.height);
    bitmap.close();
    await onPage(await readPage(greyOf(c), prints), 1, 1);
    return;
  }
  const pdfjs = await import('pdfjs-dist');
  const { default: workerUrl } = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  try {
    const canvas = canvasOf(10, 10);
    for (let no = 1; no <= pdf.numPages && !stopped(); no++) {
      const page = await pdf.getPage(no), size = page.getViewport({ scale: 1 }), viewport = page.getViewport({ scale: READ_WIDTH / Math.min(size.width, size.height) });
      canvas.width = Math.round(viewport.width); canvas.height = Math.round(viewport.height);
      const x = context(canvas);
      x.fillStyle = '#fff'; x.fillRect(0, 0, canvas.width, canvas.height);
      // 'print' keeps going when the admin looks at another tab.
      await page.render({ canvasContext: x, viewport, intent: 'print' }).promise;
      page.cleanup();
      await onPage(await readPage(greyOf(canvas), prints), no, pdf.numPages);
    }
  } finally { void pdf.destroy(); }
}

// ---------------------------------------------------------------- saving what was read

/** The picture is an extra: without it the marks can still be counted. */
export async function keepPage(examId: string, page: Extract<PageRead, { kind: 'sheet' }>): Promise<{ row: ScanRow; pictureLost: boolean }> {
  const id = crypto.randomUUID(), path = `${examId}/${id}.jpg`;
  const stored = page.picture ? !(await supabase.storage.from(BUCKET).upload(path, page.picture, { contentType: 'image/jpeg' }).catch((error) => ({ error }))).error : false;
  const { data, error } = await db.from('omr_sheets').insert({ id, exam_id: examId, ...page.row, picture: stored ? path : null }).select(COLUMNS).single();
  if (error) {
    if (stored) void supabase.storage.from(BUCKET).remove([path]);
    throw new Error('What was read could not be saved. Check your internet and add the file again.');
  }
  return { row: data, pictureLost: !stored };
}

/** The same scan again, for example the same file added twice. */
export const alreadyRead = (rows: ScanRow[], row: { code: string | null; page: number | null; number: string | null; filled: string[] }) => {
  // A sheet without a number says nothing about who it is: two empty ones can belong to two students.
  if (!row.code || ((row.number ?? '0000') === '0000' && row.filled.filter((x) => x.startsWith('n:')).length < 4)) return undefined;
  const text = [...row.filled].sort().join();
  return rows.find((r) => r.code === row.code && r.page === row.page && r.number === row.number && [...(r.stats?.read ?? r.filled)].sort().join() === text);
};

/** A changed sheet has to be saved to the results again. */
export async function changeRows(ids: string[], change: Partial<Pick<ScanRow, 'registration_id' | 'filled' | 'unsure' | 'checked' | 'code' | 'page' | 'number' | 'stats'>>): Promise<Partial<ScanRow>> {
  const all = { ...change, saved_at: null };
  const { data, error } = await db.from('omr_sheets').update(all).in('id', ids).select('id');
  if (error || data?.length !== ids.length) throw new Error('The change could not be saved. Check your internet and try again.');
  return all;
}

export async function removeRows(rows: ScanRow[]) {
  for (const part of chunks(rows)) {
    const { error } = await db.from('omr_sheets').delete().in('id', part.map((r) => r.id));
    if (error) throw new Error('The scan could not be deleted. Check your internet and try again.');
    const paths = part.flatMap((r) => (r.picture ? [r.picture] : []));
    if (paths.length) await supabase.storage.from(BUCKET).remove(paths);
  }
}

export async function pictureOf(row: ScanRow): Promise<Blob | null> {
  if (!row.picture) return null;
  const { data } = await supabase.storage.from(BUCKET).download(row.picture);
  return data ?? null;
}

/** Reads the kept picture again when the admin says which page it is. */
export async function readAgain(picture: Blob, print: ScanPrint, page: number) {
  const bitmap = await createImageBitmap(picture), c = canvasOf(bitmap.width, bitmap.height);
  context(c).drawImage(bitmap, 0, 0);
  bitmap.close();
  const found = findSheet(greyOf(c));
  if (!found) throw new Error('The picture could not be read again. Scan this sheet once more.');
  const { filled, unsure, stats } = readCircles(found.grey, found.frame, print.layout, page);
  return { code: print.code, page, filled, unsure, stats: { ...stats, read: filled } };
}

export interface SaveReply { saved: { id: string; marks: number }[]; failed: { id: string; reason: string; text: string }[] }

export async function saveMarks(examId: string, ids: string[], more: { replaceOnline?: string[]; acceptChanges?: boolean }, onPart?: (done: number) => void): Promise<SaveReply> {
  const out: SaveReply = { saved: [], failed: [] }, parts = chunks(ids, 25);
  for (const [i, part] of parts.entries()) {
    const reply = await callServer<SaveReply>('save-omr-results', { exam_id: examId, registrations: part, replace_online: more.replaceOnline ?? [], accept_changes: !!more.acceptChanges, last: i === parts.length - 1 }, 'The marks could not be saved. Please try again.');
    out.saved.push(...reply.saved); out.failed.push(...reply.failed);
    onPart?.(Math.min(ids.length, (i + 1) * 25));
  }
  return out;
}

/** Takes back the marks of students whose sheet turned out to be somebody else's. */
export const takeBack = (examId: string, ids: string[]) => callServer('save-omr-results', { exam_id: examId, remove: ids }, 'The old marks could not be removed. Please try again.');

/** What the admin should know before publishing. Empty when the exam has no scanned sheets. */
export async function paperNote(examId: string): Promise<string> {
  const count = async (q: any): Promise<number | null> => { const { count, error } = await q; return error ? null : count ?? 0; };
  const sheets = () => db.from('omr_sheets').select('id', { count: 'exact', head: true }).eq('exam_id', examId);
  const all = await count(sheets());
  if (!all) return '';
  const [open, students, results] = await Promise.all([
    count(sheets().is('saved_at', null)),
    count(supabase.from('registrations').select('id', { count: 'exact', head: true }).eq('exam_id', examId).eq('approval_status', 'approved')),
    count(supabase.from('results').select('id', { count: 'exact', head: true }).eq('exam_id', examId)),
  ]);
  const without = (students ?? 0) - (results ?? 0);
  return [
    open ? `${open} scanned page${open === 1 ? ' is' : 's are'} not saved yet. Open Scan OMR sheets to finish.` : '',
    without > 0 ? `${without} student${without === 1 ? ' has' : 's have'} no result and will count as absent.` : '',
  ].filter(Boolean).join(' ');
}
