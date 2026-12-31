import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { CheckCircle2, Download, FolderOpen, Loader2, Minus, Plus, Printer, Share2, SlidersHorizontal } from 'lucide-react';
import { toast } from 'sonner';
import './examPaper.css';
import logo from '@/assets/logo.jpg';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Loading } from '@/components/Loading';
import { PaperDialog } from '@/components/admin/DownloadPaper';
import { OmrSheet, type SheetFor } from '@/components/admin/OmrSheet';
import { MathRenderer } from '@/components/exam/MathRenderer';
import { inAndroidApp, printPage, storeFile, type StoredFile } from '@/lib/androidApp';
import { CENTRE } from '@/lib/centre';
import { clock, duration, longDate, shortDate } from '@/lib/dates';
import { fileOptions, forTeachers, isTable, namesOption, paginate, paperFiles, paperSections, paperSet, printedAnswer, textLines, twoLists, type Block, type PaperFile, type PaperOptions, type SetLetter } from '@/lib/paper';
import { omrPrint, numberEntry, sheetNumber, type OmrPrint } from '@/lib/omr';
import { chosenStudents, earlierPrints, loadSheetStudents, saveOmrPrint, type SheetStudent } from '@/lib/omrData';
import { canMakePdf, pagesToPdf } from '@/lib/pagesToPdf';
import { cn } from '@/lib/utils';
import { loadPaper, loadPictures, type FullQuestion, type Letter, type Paper } from '@/lib/paperData';
import { markingLines } from '../../../supabase/functions/_shared/examFormats';
import { optionLetters } from '../../../supabase/functions/_shared/scoring';

const MM = 96 / 25.4;
/** `first` and `next` are what fits on a page, a little less than the space there is: printers place letters slightly differently. */
const UPRIGHT = { w: 210 * MM, h: 296.6 * MM, first: 267 * MM, next: 260 * MM, body: '184mm', column: '88mm', place: { '--place-w': '210mm', '--place-h': '296.6mm' } };
const WIDE = { w: 297 * MM, h: 209.6 * MM, first: 180 * MM, next: 173 * MM, body: '271mm', column: '131.5mm', place: { '--place-w': '297mm', '--place-h': '209.6mm' } };
const sizeOf = (o: PaperOptions) => (o.wide ? WIDE : UPRIGHT);
const lookOf = (o: PaperOptions) => `${o.large ? ' pp--large' : ''}${o.wide ? ' pp--wide' : ''}`;

interface Part extends Omit<Block, 'h'> { node: ReactNode; flow: 'cover' | 'questions' | 'key' }
interface Fit { n: number; zoom: number }
interface Page { kind: 'questions' | 'rough' | 'key'; cover: string[]; columns: string[][] }

const LABEL: Record<PaperFile, string> = { copy: 'Teacher copy', paper: 'Question paper', solutions: 'Solution paper', key: 'Key sheet', omr: 'OMR sheets', omrkey: 'OMR key' };

const Tick = () => <svg className="pp-tick" viewBox="0 0 12 12" aria-label="correct"><path d="M1.5 6.5 4.8 10 10.8 2" fill="none" stroke="#1b1b19" strokeWidth="2" /></svg>;
const Say = ({ text }: { text: string }) => <MathRenderer content={text} />;

/** One line of text, or a table. */
const lineOf = (l: string) => (isTable(l) ? <div data-fit><Say text={l} /></div> : <p data-fit><Say text={l} /></p>);
const optionsOf = (q: FullQuestion) => [q.option_a, q.option_b, q.option_c, q.option_d, q.pictures.A, q.pictures.B, q.pictures.C, q.pictures.D].join('\n');

/** Everything on the paper as small blocks, in order. `first`: the questions with their options as they are saved. */
function makeParts({ exam, questions }: Paper, file: PaperFile, o: PaperOptions, pictures: Map<string, string | null>, set: SetLetter | null, first: FullQuestion[], code: string | null): Part[] {
  const sections = paperSections(questions), parts: Part[] = [];
  const add = (flow: Part['flow'], id: string, node: ReactNode, more: Partial<Part> = {}) => parts.push({ flow, id, node, ...more });
  const marking = markingLines(questions, exam), forStudents = file === 'paper' || file === 'copy', saved = new Map(first.map((q) => [q.id, q]));
  const picture = (url: string) => {
    const src = pictures.get(url);
    return src ? <img className="pp-img" src={src} alt="" /> : <p className="pp-lost">This picture could not be loaded</p>;
  };

  add('cover', 'head', <div className="pp-head"><img src={logo} alt="" /><div><b>{CENTRE.name}</b><span>{CENTRE.address.join(', ')}<br />Phone {CENTRE.phone}</span></div>{set && <div className="pp-set"><small>SET</small>{set}</div>}</div>);
  add('cover', 'title', (
    <>
      <div className="pp-title"><b>{exam.exam_name}</b><span>{LABEL[file]}, code {exam.exam_code}{code && `, print ${code}`}</span></div>
      <div className="pp-facts">
        {[['Date', longDate(exam.exam_date)], ['Time', clock(exam.exam_time)], ['Duration', duration(exam.duration_minutes)], ['Maximum marks', exam.total_marks]].map(([k, v]) => <div key={k}><small>{k}</small><b>{v}</b></div>)}
      </div>
      {forStudents && <div className="pp-who">{['Name of the student', 'Hall ticket number', 'Signature'].map((k) => <div key={k}><small>{k}</small></div>)}</div>}
    </>
  ));
  const notes = [
    `This paper has ${questions.length} questions. Check that no page is missing and no question is unclear.`,
    ...marking,
    ...(o.omr ? [`Mark your answers on the OMR sheet with a blue or black ball pen. It must have the same print number: ${code}.${set ? ` First fill the circle of your set there: ${set}.` : ''}`] : []),
    ...(o.rough ? ['Use only the page for rough work at the end for your calculations.'] : []),
    ...(o.notes && exam.instructions ? exam.instructions.split(/\r?\n/).map((l) => l.trim().replace(/^(\d{1,2}[.)]|[-•*])\s+/, '')).filter(Boolean) : []),
  ];
  if (forStudents) add('cover', 'notes', <p className="pp-h">Instructions</p>, { withNext: true });
  if (forStudents) notes.forEach((text, i) => add('cover', `note${i}`, <div className="pp-note pp-zoom"><span>{i + 1}.</span><span>{text}</span></div>));
  if (sections.length > 1 && file !== 'key') {
    add('cover', 'parts', (
      <>
        <p className="pp-h">Parts of this paper</p>
        <table className="pp-parts">
          <thead><tr><th>Subject</th><th>Question numbers</th><th>Questions</th><th>Marks</th></tr></thead>
          <tbody>{sections.map((s) => <tr key={s.name}><td>{s.name}</td><td>{s.from} to {s.to}</td><td>{s.questions.length}</td><td>{s.marks}</td></tr>)}</tbody>
        </table>
      </>
    ));
  }
  add('cover', 'gap', <div className="pp-gap" />);
  if (file === 'key') {
    addKey('cover');
    return parts;
  }

  for (const s of sections) {
    const own = markingLines(s.questions, exam), mixed = new Set(s.questions.map((q) => Number(q.marks))).size > 1;
    add('questions', `s${s.from}`, (
      <div className="pp-section">
        <div><b>{s.name}</b><span>Questions {s.from} to {s.to}</span></div>
        {own.join() !== marking.join() && own.map((l) => <p key={l}>{l}</p>)}
      </div>
    ), { withNext: true });
    for (const q of s.questions) addQuestion(q, mixed);
  }
  if (questions.length) {
    const last = parts[parts.length - 1];
    last.withNext = true;
    add('questions', 'end', <p className="pp-end">*** End of paper ***</p>, { group: last.group });
  }
  if (o.key) addKey('key');
  return parts;

  function addQuestion(q: FullQuestion & { no: number }, mixed: boolean) {
    const type = q.question_type || 'MCQ', group = q.id, answer = o.answers ? printedAnswer(q) : null;
    const lines = textLines((o.second && q.question_text_alt) || q.question_text || ''), lists = twoLists(lines);
    const pieces: ReactNode[] = [];
    const text = (list: string[]) => list.forEach((l) => pieces.push(lineOf(l)));
    if (lists) {
      text(lists.before);
      pieces.push(<div className="pp-lists">{[lists.left, lists.right].map((l, i) => <div key={i} data-fit>{l.map((x, k) => <p key={k}><Say text={x} /></p>)}</div>)}</div>);
      text(lists.after);
    } else text(lines);
    if (type === 'MULTI') pieces.push(<p className="pp-tag">One or more options may be correct.</p>);
    if (mixed) pieces.push(<p className="pp-tag">Marks: {q.marks}</p>);
    if (q.image_url) pieces.push(picture(q.image_url));
    if (type === 'NUMERICAL') {
      if (!o.solutions) // else it stands just below
      pieces.push(<p data-fit>Answer: {o.answers ? (answer ? <b><Say text={answer} /><Tick /></b> : <i>not saved</i>) : <span className="pp-blank" />}</p>);
    } else {
      const right = answer ? optionLetters(answer) : '';
      const options = (['A', 'B', 'C', 'D'] as Letter[]).map((key) => {
        const k = key.toLowerCase() as 'a' | 'b' | 'c' | 'd';
        return { key, text: (o.second && q[`option_${k}_alt`]) || q[`option_${k}`] || '', image: q.pictures[key] };
      }).filter((x) => x.text.trim() || x.image);
      pieces.push(
        <div className="pp-opts" data-fit>
          {options.map((x) => (
            <div key={x.key} className={right.includes(x.key) ? 'pp-opt pp-opt--right' : 'pp-opt'}>
              <span>({x.key}){right.includes(x.key) && x.image && <Tick />}</span><span><Say text={x.text.replace(/\r\n/g, ' ')} />{right.includes(x.key) && !x.image && <Tick />}{x.image && picture(x.image)}</span>
            </div>
          ))}
        </div>,
      );
      if (o.answers && !right && !o.solutions) pieces.push(<p className="pp-tag">Answer not saved</p>);
    }
    pieces.forEach((node, i) => add('questions', `${q.id}.${i}`, (
      <div className={`pp-q${i ? '' : ' pp-q--first'}${i === pieces.length - 1 && !o.solutions ? ' pp-q--last' : ''}`}>{!i && <span className="pp-no">{q.no}.</span>}<div className="pp-zoom">{node}</div></div>
    ), { group, withNext: o.solutions && i === pieces.length - 1 }));
    if (o.solutions) addSolution(q);
  }

  /** The answer and the steps, below the question. A long solution may go on in the next column; the answer and the first step stay with the question. */
  function addSolution(q: FullQuestion) {
    const answer = printedAnswer(q), steps = q.explanation?.trim() ?? '', moved = optionsOf(q) !== optionsOf(saved.get(q.id) ?? q);
    const lines = steps ? textLines(steps).map(lineOf) : [<p className="pp-tag">Solution not saved</p>];
    const pieces: ReactNode[] = [
      <p data-fit>Answer: {answer ? <b><Say text={answer} /></b> : <i>not saved</i>}</p>,
      steps ? <><p className="pp-solution">Solution</p>{moved && namesOption(steps) && <p className="pp-tag">The options changed places in this set. Letters in this solution are those of Set A.</p>}{lines[0]}</> : lines[0],
      ...lines.slice(1),
    ];
    pieces.forEach((node, i) => add('questions', `v${q.id}.${i}`, (
      <div className={`pp-q pp-sol${i === pieces.length - 1 ? ' pp-q--last' : ''}`}><div className="pp-zoom">{node}</div></div>
    ), { withNext: !i }));
  }

  function addKey(flow: 'cover' | 'key') {
    add(flow, 'keyhead', <p className="pp-big">Key sheet{set && `, Set ${set}`}</p>, { withNext: true });
    for (const s of sections) {
      add(flow, `k${s.from}`, <div className="pp-section"><div><b>{s.name}</b><span>Questions {s.from} to {s.to}</span></div></div>, { withNext: true });
      for (let i = 0; i < s.questions.length; i += 6) {
        add(flow, `k${s.from}.${i}`, (
          <div className="pp-keys pp-zoom">{s.questions.slice(i, i + 6).map((q) => <div key={q.id} data-fit><span>{q.no}</span><span>{printedAnswer(q) ? <Say text={printedAnswer(q)!} /> : 'not saved'}</span></div>)}</div>
        ));
      }
    }
  }
}

/** Measures the blocks as they will be printed and puts them on pages. */
async function layOut(box: HTMLElement, parts: Part[], o: PaperOptions): Promise<{ pages: Page[]; fits: Map<string, Fit> }> {
  const { first: FIRST, next: NEXT } = sizeOf(o);
  void box.offsetHeight; // the letters of the formulas start to load
  await document.fonts.ready;
  await Promise.all([...box.querySelectorAll('img')].map((i) => i.decode().catch(() => undefined)));
  const fits = new Map<string, Fit>(), blocks = new Map<string, Block>();
  for (const el of box.querySelectorAll<HTMLElement>('[data-block]')) {
    const part = parts[Number(el.dataset.block)], fit: Fit = { n: 1, zoom: 1 };
    const options = el.querySelector<HTMLElement>('.pp-opts');
    if (options) {
      // Four short options in one row, two in a row, or one below the other.
      const items = [...options.children] as HTMLElement[], room = options.clientWidth, gap = 3 * MM + 2;
      items.forEach((i) => { i.style.width = 'max-content'; });
      const widest = Math.max(0, ...items.map((i) => i.getBoundingClientRect().width));
      items.forEach((i) => { i.style.width = ''; });
      fit.n = items.length > 2 && widest <= room / 4 - gap ? 4 : widest <= room / 2 - gap || options.querySelector('img') ? 2 : 1;
      el.style.setProperty('--n', String(fit.n));
    }
    // A formula that is wider than the column is made smaller, never cut off.
    for (const f of [el, ...el.querySelectorAll<HTMLElement>('[data-fit]')]) if (f.scrollWidth > f.clientWidth + 1) fit.zoom = Math.min(fit.zoom, f.clientWidth / f.scrollWidth);
    const height = () => { el.style.setProperty('--z', String(fit.zoom)); return el.getBoundingClientRect().height; };
    let h = height();
    // The words of a table break in other places when it gets smaller.
    const cells = el.querySelector<HTMLElement>('.q-table table');
    for (let i = 0; cells && i < 12 && cells.getBoundingClientRect().right > el.getBoundingClientRect().right + 0.5; i++) { fit.zoom *= 0.98; h = height(); }
    for (let i = 0; i < 8 && h > NEXT; i++) { fit.zoom *= Math.max(0.6, Math.sqrt(NEXT / h) - 0.02); h = height(); }
    fits.set(part.id, fit);
    blocks.set(part.id, { id: part.id, h, group: part.group, withNext: part.withNext });
  }
  const of = (flow: Part['flow']) => parts.filter((p) => p.flow === flow).map((p) => blocks.get(p.id)!);
  const cover = paginate(of('cover'), { columns: 1, height: NEXT, first: FIRST }).map((c) => c[0]);
  const pages: Page[] = cover.map((c) => ({ kind: 'questions', cover: c, columns: [] }));
  const left = (cover.length === 1 ? FIRST : NEXT) - cover[cover.length - 1].reduce((sum, id) => sum + blocks.get(id)!.h, 0);
  const share = left > (o.wide ? 45 : 60) * MM; // else the questions begin on a new page
  const questions = paginate(of('questions'), { columns: o.columns, height: NEXT, first: share ? left : NEXT });
  if (share && questions.length) pages[pages.length - 1].columns = questions.shift()!;
  pages.push(...questions.map((columns): Page => ({ kind: 'questions', cover: [], columns })));
  if (o.rough) pages.push({ kind: 'rough', cover: [], columns: [] });
  pages.push(...paginate(of('key'), { columns: 1, height: NEXT }).map((columns): Page => ({ kind: 'key', cover: [], columns })));
  return { pages, fits };
}

interface Frame { exam: Paper['exam']; file: PaperFile; /** What goes into this file. */ o: PaperOptions; scale: number; /** The print number, when there is an OMR sheet for this paper. */ code?: string | null }

/** One page on the screen, made smaller to fit. When it is printed it has its real size. */
function Sheet({ exam, file, o: chosen, scale, code, no, total, set, bare, children }: Frame & { no: number; total: number; set?: SetLetter | null; /** An OMR sheet for students. */ bare?: boolean; children: ReactNode }) {
  const o = bare ? { ...chosen, wide: false, large: false } : chosen, size = sizeOf(o); // an OMR sheet always stands upright
  return (
    <div className="pp-place" style={{ width: size.w * scale, height: size.h * scale, '--scale': scale, ...size.place } as CSSProperties}>
      <section className={`pp-sheet pp${lookOf(o)}`} aria-label={`Page ${no} of ${total}`}>
        {!bare && (
          <>
            <img className="pp-mark" src={logo} alt="" />
            {forTeachers(o) && <p className="pp-secret">{file === 'solutions' ? 'SOLUTION PAPER - ONLY AFTER THE EXAM' : 'TEACHER COPY - NOT FOR STUDENTS'}</p>}
            {no > 1 && <div className="pp-top"><span>{exam.exam_name}</span><span>{exam.exam_code}{set && `, Set ${set}`}</span></div>}
          </>
        )}
        {children}
        {!bare && <div className="pp-foot"><span>{CENTRE.name}{set && `, Set ${set}`}</span><span>Page {no} of {total}{code && `, print ${code}`}</span><span>{CENTRE.phone}</span></div>}
      </section>
    </div>
  );
}

/** Counts of pages are kept for each file and set, so a file is never saved with the pages of another. */
const countOf = (file: PaperFile, set: SetLetter | null) => `${file} ${set ?? ''}`;

/** All pages of one file for one set. */
function SetPages({ paper, pictures, set, onReady, onFail, ...frame }: Frame & { paper: Paper; pictures: Map<string, string | null>; set: SetLetter | null; onReady: (id: string, pages: number) => void; onFail: (why: string) => void }) {
  const { o, file, scale, exam, code = null } = frame, id = countOf(file, set), measure = useRef<HTMLDivElement>(null);
  const [made, setMade] = useState<{ of: Part[]; pages: Page[]; fits: Map<string, Fit> } | null>(null);
  const mine = useMemo((): Paper => ({ exam: paper.exam, questions: paperSet(paper.questions, set, o.mix, paper.exam.id) }), [paper, set, o.mix]);
  const parts = useMemo(() => makeParts(mine, file, o, pictures, set, paper.questions, code), [mine, file, o, pictures, set, paper.questions, code]);
  const byId = useMemo(() => new Map(parts.map((p) => [p.id, p])), [parts]);
  const ready = made && made.of === parts ? made : null, total = ready ? ready.pages.length : 0;

  useEffect(() => {
    if (!measure.current) return;
    let here = true;
    void layOut(measure.current, parts, o).then((r) => here && setMade({ of: parts, ...r }), (e) => here && onFail(e?.message || 'The paper could not be made.'));
    return () => { here = false; };
  }, [parts, o, onFail]);
  useEffect(() => { onReady(id, total); }, [id, total, onReady]);
  useEffect(() => () => onReady(id, 0), [id, onReady]);

  if (!ready) {
    return (
      <div ref={measure} className={`pp-measure pp${lookOf(o)}`} aria-hidden="true">
        {parts.map((p, i) => <div key={p.id} className="pp-block" data-block={i} style={{ width: p.flow === 'questions' && o.columns === 2 ? sizeOf(o).column : sizeOf(o).body }}>{p.node}</div>)}
      </div>
    );
  }
  const block = (key: string) => {
    const fit = ready.fits.get(key)!;
    return <div key={key} className="pp-block" data-id={key} style={{ '--n': fit.n, '--z': fit.zoom } as CSSProperties}>{byId.get(key)!.node}</div>;
  };
  return (
    <>
      {ready.pages.map((page, i) => (
        <Sheet key={i} exam={exam} file={file} o={o} scale={scale} code={code} set={set} no={i + 1} total={total}>
          <div className={`pp-body${i ? '' : ' pp-body--first'}`}>
            {page.cover.map(block)}
            {page.kind === 'rough' && <p className="pp-big">Space for rough work</p>}
            {page.columns.length > 0 && <div className={`pp-cols pp-cols--${page.columns.length}`}>{page.columns.map((c, k) => <div key={k}>{c.map(block)}</div>)}</div>}
          </div>
        </Sheet>
      ))}
    </>
  );
}

/** The finished paper in a popup: look at it, change it, save it or print it. */
export default function PaperPreview({ examId: id, options, onClose }: { examId: string; options: PaperOptions; onClose: () => void }) {
  const [o, setO] = useState(options);
  const [data, setData] = useState<{ paper: Paper; pictures: Map<string, string | null> } | null>(null);
  const [failed, setFailed] = useState('');
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [wanted, setWanted] = useState<PaperFile | null>(null);
  const [wantedSet, setWantedSet] = useState<SetLetter | 'all' | null>(null);
  const [asking, setAsking] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [space, setSpace] = useState(UPRIGHT.w);
  const [making, setMaking] = useState<number | null>(null);
  const [stored, setStored] = useState<StoredFile | null>(null);
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    document.body.classList.add('pp-open');
    return () => { open.current = false; document.body.classList.remove('pp-open'); };
  }, []);
  const [box, setBox] = useState<HTMLDivElement | null>(null), pagesBox = useRef<HTMLDivElement>(null);

  const [version, setVersion] = useState(0); // counts up when solutions were written from here
  useEffect(() => {
    let here = true;
    (async () => {
      const paper = await loadPaper(id);
      const urls = paper.questions.flatMap((q) => [q.image_url, ...Object.values(q.pictures)]).filter((u): u is string => !!u);
      const pictures = await loadPictures(urls);
      if (here) setData({ paper, pictures });
    })().catch((e) => here && setFailed(e?.message || 'The questions could not be loaded.'));
    return () => { here = false; };
  }, [id, version]);

  // Which file is on the screen, and of which set. Only that is saved or printed. The OMR sheet is the same for all sets.
  const files = paperFiles(o), view = files.find((f) => f === wanted) ?? files[0];
  const sets: [SetLetter | 'all', string][] = view === 'omr' ? [] : [...o.sets.map((s): [SetLetter, string] => [s, `Set ${s}`]), ...(o.sets.length > 1 ? [['all', 'All sets'] as ['all', string]] : [])];
  const set = sets.find(([s]) => s === wantedSet)?.[0] ?? sets[0]?.[0] ?? null, chosenSets: (SetLetter | null)[] = set === 'all' ? o.sets : [set];
  const mine = useMemo(() => fileOptions(o, view), [o, view]);
  const onSheets = view === 'omr' || view === 'omrkey', size = sizeOf({ ...o, wide: o.wide && !onSheets });
  const shown = onSheets ? [] : chosenSets;
  const onReady = useCallback((id: string, pages: number) => setCounts((c) => ({ ...c, [id]: pages })), []);

  // With OMR sheets the order of every set and the key are saved when it is printed, so checking does not depend on later changes.
  const withSets = o.sets.length > 0;
  const print = useMemo((): OmrPrint | null => (data && o.omr ? omrPrint(data.paper.exam, data.paper.questions, o.mix, withSets) : null), [data, o.omr, o.mix, withSets]);
  const [students, setStudents] = useState<SheetStudent[] | null>(null);
  const [before, setBefore] = useState<{ code: string; created_at: string }[]>([]);
  const named = o.omr && o.who !== 'none';
  useEffect(() => {
    if (!named || students) return;
    let here = true;
    loadSheetStudents(id).then((s) => here && setStudents(s), (e) => here && setFailed(e?.message || 'The students could not be loaded.'));
    return () => { here = false; };
  }, [named, students, id]);
  useEffect(() => {
    if (!o.omr) return;
    let here = true;
    earlierPrints(id).then((p) => here && setBefore(p), () => undefined); // printing itself tells when nothing can be saved
    return () => { here = false; };
  }, [o.omr, id]);
  const people = useMemo((): SheetFor[] => {
    return [...(named ? chosenStudents(o, students ?? []) : []), ...Array<null>(named ? o.spare : 1).fill(null)];
  }, [named, students, o]);
  const sheets = print && view === 'omr' ? people.flatMap((who) => print.layout.pages.map((_, page) => ({ who, page, set: null as SetLetter | null })))
    : print && view === 'omrkey' ? chosenSets.flatMap((set) => print.layout.pages.map((_, page) => ({ who: null, page, set }))) : [];
  const ready = !!data && (view !== 'omr' || !named || !!students) && shown.every((s) => counts[countOf(view, s)] > 0), total = onSheets ? sheets.length : shown.reduce((n, s) => n + (counts[countOf(view, s)] ?? 0), 0);

  // The name of the file when it is saved or printed. A teacher copy must not look like the students' paper.
  const which = `${set === 'all' ? `Sets ${o.sets.join(' ')} - ` : set ? `Set ${set} - ` : ''}${{ copy: `TEACHER COPY with ${o.solutions ? 'solutions' : 'answers'}`, paper: 'question paper', solutions: 'SOLUTION PAPER', key: 'TEACHER COPY key sheet', omr: 'OMR sheets', omrkey: 'TEACHER COPY OMR key' }[view]}`;
  const name = data ? `${data.paper.exam.exam_name} - ${which}`.replace(/[\\/:*?"<>|]+/g, ' ') : '';
  useEffect(() => {
    if (!name) return;
    const before = document.title;
    document.title = name;
    return () => { document.title = before; };
  }, [name]);

  // Only the picture on the screen gets smaller. The pages stay as they are.
  useLayoutEffect(() => {
    if (!box) return; // the popup is put on the screen a moment later
    const watch = new ResizeObserver(([e]) => { if (e.contentRect.width) setSpace(e.contentRect.width); });
    watch.observe(box);
    return () => watch.disconnect();
  }, [box]);
  const scale = Math.min(1, space / size.w) * zoom;

  /** False: nothing may be printed, because the sheets could not be checked later. */
  const keep = async () => {
    if (!print) return true;
    try {
      await saveOmrPrint(id, print);
      setBefore((b) => (b.some((p) => p.code === print.code) ? b : [...b, { code: print.code, created_at: new Date().toISOString() }]));
      return true;
    } catch (e) {
      toast.error(`Not printed: the order of the questions could not be saved for checking the OMR sheets. ${(e as Error)?.message ?? ''}`);
      return false;
    }
  };
  const toPrinter = async () => { if (await keep()) printPage(name); };
  const save = async () => {
    if (!(await keep())) return;
    if (!canMakePdf()) {
      toast.info('Choose "Save as PDF" in the print window');
      printPage(name);
      return;
    }
    setMaking(0);
    try {
      const pages = [...pagesBox.current!.querySelectorAll<HTMLElement>('.pp-place > .pp-sheet')];
      const file = await pagesToPdf(pages, name, (n) => { if (!open.current) throw new Error('closed'); setMaking(n); }, onSheets);
      const at = await storeFile(file, `${name}.pdf`);
      if (at) setStored(at);
      else if (!inAndroidApp()) toast.success('Saved to your downloads');
    } catch (e) {
      if (open.current) toast.error((e as Error)?.message || 'The file could not be made. Please use Print.');
    } finally { setMaking(null); }
  };

  const notes: string[] = [];
  if (data && print) {
    const others = before.filter((p) => p.code !== print.code);
    if (others.length) notes.push(`This exam was printed before with other questions or another order (print ${others.map((p) => `${p.code} on ${shortDate(p.created_at)}`).join(', ')}). This one is print ${print.code}. Give each student a paper and a sheet with the same print number.`);
    const digits = print.layout.digit.count, odd = paperSections(paperSet(data.paper.questions, null, false, data.paper.exam.id)).flatMap((s) => s.questions).filter((q) => q.question_type === 'NUMERICAL' && printedAnswer(q) && !numberEntry(printedAnswer(q), digits)).map((q) => `question ${q.no} (${printedAnswer(q)!.replace(/\$/g, '').slice(0, 40)})`);
    if (odd.length) notes.push(`The saved answer of ${odd.join(', ')}${o.sets.length ? ' in Set A' : ''} cannot be filled in the ${digits} number circles. Only a number with up to ${digits} signs fits, for example ${digits === 4 ? '12.5' : '12.55'}. Change the answer or the question before you print.`);
    if (view === 'omr' && named && students) {
      const lost = people.filter((p) => p && !sheetNumber(p.number)).length;
      if (people.every((p) => !p)) notes.push(o.who === 'names' ? 'No names are typed.' : students.length ? 'No approved student is chosen.' : 'This exam has no approved students yet.');
      if (lost && o.who === 'names') notes.push(`${lost} name${lost === 1 ? ' has' : 's have'} no number. When the sheets are checked, you choose who it is.`);
      else if (lost) notes.push(`${lost} student${lost === 1 ? ' has' : 's have'} no number at the end of the hall ticket number. They fill the number circles themselves, or you choose the student when the sheet is checked.`);
    }
  }
  if (data && !onSheets) {
    // The numbers are those of the set that is on the screen.
    const { questions, exam } = data.paper, numbered = paperSections(paperSet(questions, shown[0], o.mix, exam.id)).flatMap((s) => s.questions);
    const of = set === 'all' ? ` of Set ${shown[0]}` : '';
    const lost = numbered.filter((q) => [q.image_url, ...Object.values(q.pictures)].some((u) => u && !data.pictures.get(u))).map((q) => q.no);
    if (lost.length && view !== 'key') notes.push(`A picture could not be loaded in question ${lost.join(', ')}${of}. Check it before you print.`);
    const open = numbered.filter((q) => !printedAnswer(q)).map((q) => q.no);
    if (forTeachers(mine) && open.length) notes.push(`No answer is saved for question ${open.slice(0, 12).join(', ')}${open.length > 12 ? ` and ${open.length - 12} more` : ''}${of}.`);
    const unsolved = numbered.filter((q) => !q.explanation?.trim()).map((q) => q.no);
    if (mine.solutions && unsolved.length) notes.push(`No solution is saved for ${unsolved.length === numbered.length ? 'any question' : `question ${unsolved.slice(0, 12).join(', ')}${unsolved.length > 12 ? ` and ${unsolved.length - 12} more` : ''}${of}`}. Press Change to write the missing ones.`);
    const marks = questions.reduce((sum, q) => sum + Number(q.marks || 0), 0);
    if (marks !== Number(exam.total_marks)) notes.push(`The questions add up to ${marks} marks, but the exam says ${exam.total_marks}.`);
  }
  const kind = view === 'omr' ? (named ? `${people.filter(Boolean).length} with a name, ${o.spare} spare` : 'print one for each student') : { copy: `teacher copy with ${o.solutions ? 'solutions' : 'answers'}`, paper: 'questions only', solutions: 'for after the exam', key: 'teacher copy', omrkey: 'teacher copy' }[view];

  const wide = o.wide && !onSheets, upright = wide && inAndroidApp();

  return (
    <Dialog open onOpenChange={(on) => !on && onClose()}>
      <DialogContent className="pp-screen flex h-[calc(100dvh-1.5rem)] max-w-5xl flex-col gap-0 overflow-hidden p-0 sm:h-[90dvh] sm:w-[92vw] sm:p-0" onOpenAutoFocus={(e) => { e.preventDefault(); pagesBox.current?.focus(); }}>
        <header className="no-print z-10 shrink-0 border-b bg-card">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
            <div className="min-w-0 flex-1 basis-full pr-8 text-left md:basis-0 md:pr-0">
              <DialogTitle className="truncate text-base leading-snug tracking-normal">{data?.paper.exam.exam_name ?? 'Question paper'}</DialogTitle>
              <DialogDescription className="truncate" role="status">{ready ? `${total} page${total === 1 ? '' : 's'}, ${kind}` : failed ? 'Not ready' : 'Making the pages'}</DialogDescription>
            </div>
            <div className="flex w-full items-center gap-2 md:mr-8 md:w-auto">
              <Button variant="outline" className="h-11 flex-1 px-3 md:flex-none" disabled={!data || making !== null} onClick={() => setAsking(true)}><SlidersHorizontal className="mr-1.5 h-4 w-4" />Change</Button>
              <Button variant="outline" className="h-11 flex-1 px-3 md:flex-none" disabled={!ready || making !== null} onClick={() => void toPrinter()}><Printer className="mr-1.5 h-4 w-4" />Print</Button>
              <Button className="h-11 flex-1 px-3 md:flex-none" disabled={!ready || making !== null} onClick={() => void save()}>
                {making === null ? <><Download className="mr-1.5 h-4 w-4" />Save</> : <><Loader2 className="mr-1.5 h-4 w-4 animate-spin" /><span role="status">{making} of {total}</span></>}
              </Button>
            </div>
          </div>
          <div role="group" aria-label="File to show, save and print" className="flex gap-2 overflow-x-auto px-4 pb-2 [scrollbar-width:none]">
            {files.map((v) => (
              <button
                key={v} type="button" aria-pressed={v === view} disabled={making !== null} onClick={(e) => { e.currentTarget.scrollIntoView({ block: 'nearest', inline: 'center' }); setWanted(v); pagesBox.current?.scrollTo(0, 0); }}
                className={cn('min-h-10 shrink-0 rounded-full border px-4 text-sm transition-colors', v === view ? 'border-primary bg-primary font-medium text-primary-foreground' : 'text-muted-foreground hover:text-foreground')}
              >{LABEL[v]}</button>
            ))}
          </div>
          {sets.length > 1 && (
            <div role="group" aria-label="Set to show, save and print" className="flex gap-1 overflow-x-auto px-4 pb-2 [scrollbar-width:none]">
              {sets.map(([v, label]) => (
                <button
                  key={v} type="button" aria-pressed={v === set} disabled={making !== null} onClick={() => { setWantedSet(v); pagesBox.current?.scrollTo(0, 0); }}
                  className={cn('min-h-10 shrink-0 rounded-md px-3 text-sm transition-colors', v === set ? 'bg-muted font-semibold text-foreground' : 'text-muted-foreground hover:text-foreground')}
                >{label}</button>
              ))}
            </div>
          )}
        </header>

        <div ref={pagesBox} tabIndex={-1} className={cn('pp-pages min-h-0 flex-1 overflow-auto bg-muted p-3 outline-none sm:p-6', upright && 'pp-turn')}>
          <style>{`@page { size: A4 ${wide && !upright ? 'landscape' : 'portrait'}; margin: 0; }`}</style>
          <div ref={setBox} className="no-print">
            {notes.map((n) => <p key={n} className="mx-auto mb-3 max-w-3xl rounded-md border border-gold/60 bg-gold/15 px-3 py-2 text-sm" role="alert">{n}</p>)}
            {failed && <p className="mx-auto max-w-3xl rounded-md border bg-card p-4 text-sm" role="alert">{failed} <Button variant="link" className="h-auto p-0" onClick={onClose}>Close and try again</Button></p>}
            {!ready && !failed && <Loading />}
            {ready && view === 'omr' && !named && <p className="mx-auto mb-3 max-w-3xl text-center text-sm text-muted-foreground">Set the number of copies in the print window.</p>}
          </div>
          {data && shown.map((s) => <SetPages key={countOf(view, s)} file={view} exam={data.paper.exam} paper={data.paper} pictures={data.pictures} set={s} o={mine} scale={scale} code={print?.code} onReady={onReady} onFail={setFailed} />)}
          {data && print && ready && sheets.map((s, i) => (
            <Sheet key={i} exam={data.paper.exam} file={view} o={mine} scale={scale} bare no={i + 1} total={sheets.length}>
              <OmrSheet paper={data.paper} print={print} mix={o.mix} page={s.page} who={s.who} answers={view === 'omrkey' ? s.set ?? 'one' : false} />
            </Sheet>
          ))}
        </div>

        <div className="no-print absolute bottom-4 right-4 z-10 flex rounded-md border bg-card shadow-md">
          <Button variant="ghost" size="icon" className="h-11 w-11" aria-label="Smaller" disabled={zoom <= 1} onClick={() => setZoom((z) => Math.max(1, z / 1.4))}><Minus className="h-4 w-4" /></Button>
          <Button variant="ghost" size="icon" className="h-11 w-11" aria-label="Larger" disabled={scale >= 2} onClick={() => setZoom((z) => z * 1.4)}><Plus className="h-4 w-4" /></Button>
        </div>
        <PaperDialog examId={id} open={asking} onClose={() => setAsking(false)} onMake={(n) => { if (n.key !== o.key || n.answers !== o.answers || n.solutions !== o.solutions) setWanted(null); setO(n); }} start={o} known={data?.paper} onChanged={() => setVersion((v) => v + 1)} />

        <Dialog open={!!stored} onOpenChange={(on) => !on && setStored(null)}>
          <DialogContent className="max-w-sm">
            <div className="flex items-start gap-3 pr-6">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-success" />
              <div className="min-w-0">
                <DialogTitle className="text-base leading-snug">The paper is saved</DialogTitle>
                <DialogDescription className="mt-1 break-words">{stored?.place}</DialogDescription>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Button className="col-span-2 h-11" onClick={() => stored?.open()}><FolderOpen className="mr-2 h-4 w-4" />Open</Button>
              <Button variant="outline" className="h-11" onClick={() => stored?.share()}><Share2 className="mr-2 h-4 w-4" />Share</Button>
              <Button variant="outline" className="h-11" onClick={() => printPage(name)}><Printer className="mr-2 h-4 w-4" />Print</Button>
            </div>
          </DialogContent>
        </Dialog>
      </DialogContent>
    </Dialog>
  );
}
