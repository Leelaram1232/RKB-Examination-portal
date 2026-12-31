import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Minus, Plus, Printer, SlidersHorizontal } from 'lucide-react';
import './examPaper.css';
import logo from '@/assets/logo.jpg';
import { Button } from '@/components/ui/button';
import { Loading } from '@/components/Loading';
import { PaperDialog } from '@/components/admin/DownloadPaper';
import { MathRenderer } from '@/components/exam/MathRenderer';
import { printPage } from '@/lib/androidApp';
import { CENTRE } from '@/lib/centre';
import { clock, duration, longDate } from '@/lib/dates';
import { forTeachers, paginate, paperSections, printedAnswer, readOptions, textLines, twoLists, type Block, type PaperOptions } from '@/lib/paper';
import { loadPaper, loadPictures, type FullQuestion, type Letter, type Paper } from '@/lib/paperData';
import { markingLines } from '../../../supabase/functions/_shared/examFormats';
import { optionLetters } from '../../../supabase/functions/_shared/scoring';

const MM = 96 / 25.4, SHEET = { w: 210 * MM, h: 296.6 * MM };
/** What fits on a page, a little less than the space there is: printers place letters slightly differently. */
const FIRST = 267 * MM, NEXT = 260 * MM;

interface Part extends Omit<Block, 'h'> { node: ReactNode; flow: 'cover' | 'questions' | 'key' }
interface Fit { n: number; zoom: number }
interface Page { kind: 'questions' | 'rough' | 'key'; cover: string[]; columns: string[][] }

const Tick = () => <svg className="pp-tick" viewBox="0 0 12 12" aria-label="correct"><path d="M1.5 6.5 4.8 10 10.8 2" fill="none" stroke="#1b1b19" strokeWidth="2" /></svg>;
const Say = ({ text }: { text: string }) => <MathRenderer content={text} />;

/** Everything on the paper as small blocks, in order. */
function makeParts({ exam, questions }: Paper, o: PaperOptions, pictures: Map<string, string | null>): Part[] {
  const sections = paperSections(questions), parts: Part[] = [];
  const add = (flow: Part['flow'], id: string, node: ReactNode, more: Partial<Part> = {}) => parts.push({ flow, id, node, ...more });
  const marking = markingLines(questions, exam);
  const picture = (url: string) => {
    const src = pictures.get(url);
    return src ? <img className="pp-img" src={src} alt="" /> : <p className="pp-lost">This picture could not be loaded</p>;
  };

  add('cover', 'head', <div className="pp-head"><img src={logo} alt="" /><div><b>{CENTRE.name}</b><span>{CENTRE.address.join(', ')}<br />Phone {CENTRE.phone}</span></div></div>);
  add('cover', 'title', (
    <>
      <div className="pp-title"><b>{exam.exam_name}</b><span>{forTeachers(o) ? 'Teacher copy' : 'Question paper'}, code {exam.exam_code}</span></div>
      <div className="pp-facts">
        {[['Date', longDate(exam.exam_date)], ['Time', clock(exam.exam_time)], ['Duration', duration(exam.duration_minutes)], ['Maximum marks', exam.total_marks]].map(([k, v]) => <div key={k}><small>{k}</small><b>{v}</b></div>)}
      </div>
      <div className="pp-who">{['Name of the student', 'Hall ticket number', 'Signature'].map((k) => <div key={k}><small>{k}</small></div>)}</div>
    </>
  ));
  const notes = [
    `This paper has ${questions.length} questions. Check that no page is missing and no question is unclear.`,
    ...marking,
    ...(o.rough ? ['Use only the page for rough work at the end for your calculations.'] : []),
    ...(o.notes && exam.instructions ? exam.instructions.split(/\r?\n/).map((l) => l.trim().replace(/^(\d{1,2}[.)]|[-•*])\s+/, '')).filter(Boolean) : []),
  ];
  add('cover', 'notes', <p className="pp-h">Instructions</p>, { withNext: true });
  notes.forEach((text, i) => add('cover', `note${i}`, <div className="pp-note pp-zoom"><span>{i + 1}.</span><span>{text}</span></div>));
  if (sections.length > 1) {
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
  const lastGroup = parts[parts.length - 1].group;
  if (questions.length) add('questions', 'end', <p className="pp-end">*** End of paper ***</p>, { group: lastGroup });

  function addQuestion(q: FullQuestion & { no: number }, mixed: boolean) {
    const type = q.question_type || 'MCQ', group = q.id, answer = o.answers ? printedAnswer(q) : null;
    const lines = textLines((o.second && q.question_text_alt) || q.question_text || ''), lists = twoLists(lines);
    const pieces: ReactNode[] = [];
    const text = (list: string[]) => list.forEach((l) => pieces.push(<p data-fit><Say text={l} /></p>));
    if (lists) {
      text(lists.before);
      pieces.push(<div className="pp-lists">{[lists.left, lists.right].map((l, i) => <div key={i} data-fit>{l.map((x, k) => <p key={k}><Say text={x} /></p>)}</div>)}</div>);
      text(lists.after);
    } else text(lines);
    if (type === 'MULTI') pieces.push(<p className="pp-tag">One or more options may be correct.</p>);
    if (mixed) pieces.push(<p className="pp-tag">Marks: {q.marks}</p>);
    if (q.image_url) pieces.push(picture(q.image_url));
    if (type === 'NUMERICAL') {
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
      if (o.answers && !right) pieces.push(<p className="pp-tag">Answer not saved</p>);
    }
    pieces.forEach((node, i) => add('questions', `${q.id}.${i}`, (
      <div className={`pp-q${i ? '' : ' pp-q--first'}${i === pieces.length - 1 ? ' pp-q--last' : ''}`}>{!i && <span className="pp-no">{q.no}.</span>}<div className="pp-zoom">{node}</div></div>
    ), { group }));
  }

  if (o.key) {
    add('key', 'keyhead', <p className="pp-big">Key sheet</p>, { withNext: true });
    for (const s of sections) {
      add('key', `k${s.from}`, <div className="pp-section"><div><b>{s.name}</b><span>Questions {s.from} to {s.to}</span></div></div>, { withNext: true });
      for (let i = 0; i < s.questions.length; i += 6) {
        add('key', `k${s.from}.${i}`, (
          <div className="pp-keys pp-zoom">{s.questions.slice(i, i + 6).map((q) => <div key={q.id} data-fit><span>{q.no}</span><span>{printedAnswer(q) ? <Say text={printedAnswer(q)!} /> : 'not saved'}</span></div>)}</div>
        ));
      }
    }
  }
  return parts;
}

/** Measures the blocks as they will be printed and puts them on pages. */
async function layOut(box: HTMLElement, parts: Part[], o: PaperOptions): Promise<{ pages: Page[]; fits: Map<string, Fit> }> {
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
    for (let i = 0; i < 8 && h > NEXT; i++) { fit.zoom *= Math.max(0.6, Math.sqrt(NEXT / h) - 0.02); h = height(); }
    fits.set(part.id, fit);
    blocks.set(part.id, { id: part.id, h, group: part.group, withNext: part.withNext });
  }
  const of = (flow: Part['flow']) => parts.filter((p) => p.flow === flow).map((p) => blocks.get(p.id)!);
  const cover = paginate(of('cover'), { columns: 1, height: NEXT, first: FIRST }).map((c) => c[0]);
  const pages: Page[] = cover.map((c) => ({ kind: 'questions', cover: c, columns: [] }));
  const left = (cover.length === 1 ? FIRST : NEXT) - cover[cover.length - 1].reduce((sum, id) => sum + blocks.get(id)!.h, 0);
  const share = left > 60 * MM; // else the questions begin on a new page
  const questions = paginate(of('questions'), { columns: o.columns, height: NEXT, first: share ? left : NEXT });
  if (share && questions.length) pages[pages.length - 1].columns = questions.shift()!;
  pages.push(...questions.map((columns): Page => ({ kind: 'questions', cover: [], columns })));
  if (o.rough) pages.push({ kind: 'rough', cover: [], columns: [] });
  pages.push(...paginate(of('key'), { columns: 1, height: NEXT }).map((columns): Page => ({ kind: 'key', cover: [], columns })));
  return { pages, fits };
}

export default function ExamPaper() {
  const { id = '' } = useParams();
  const [params] = useSearchParams();
  const query = params.toString(), o = useMemo(() => readOptions(new URLSearchParams(query)), [query]);
  const [data, setData] = useState<{ paper: Paper; pictures: Map<string, string | null> } | null>(null);
  const [failed, setFailed] = useState('');
  const [made, setMade] = useState<{ of: Part[]; pages: Page[]; fits: Map<string, Fit> } | null>(null);
  const [asking, setAsking] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [wide, setWide] = useState(SHEET.w);
  const box = useRef<HTMLDivElement>(null), measure = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let here = true;
    (async () => {
      const paper = await loadPaper(id);
      const urls = paper.questions.flatMap((q) => [q.image_url, ...Object.values(q.pictures)]).filter((u): u is string => !!u);
      const pictures = await loadPictures(urls);
      if (here) setData({ paper, pictures });
    })().catch((e) => here && setFailed(e?.message || 'The questions could not be loaded.'));
    return () => { here = false; };
  }, [id]);

  const parts = useMemo(() => (data ? makeParts(data.paper, o, data.pictures) : null), [data, o]);
  const ready = made && made.of === parts ? made : null;
  useEffect(() => {
    if (!parts || !measure.current) return;
    let here = true;
    layOut(measure.current, parts, o).then((r) => here && setMade({ of: parts, ...r }), (e) => here && setFailed(e?.message || 'The paper could not be made.'));
    return () => { here = false; };
  }, [parts, o]);

  // The name of the file when it is saved. A teacher copy must not look like the students' paper.
  const name = data ? `${data.paper.exam.exam_name} - ${forTeachers(o) ? 'TEACHER COPY with answers' : 'question paper'}`.replace(/[\\/:*?"<>|]+/g, ' ') : '';
  useEffect(() => {
    if (!name) return;
    const before = document.title;
    document.title = name;
    return () => { document.title = before; };
  }, [name]);

  // Only the picture on the screen gets smaller. The pages stay as they are.
  useLayoutEffect(() => {
    if (!box.current) return;
    const watch = new ResizeObserver(([e]) => { if (e.contentRect.width) setWide(e.contentRect.width); });
    watch.observe(box.current);
    return () => watch.disconnect();
  }, []);
  const scale = Math.min(1, wide / SHEET.w) * zoom;

  const notes: string[] = [];
  if (data) {
    const { questions, exam } = data.paper, numbered = paperSections(questions).flatMap((s) => s.questions);
    const lost = numbered.filter((q) => [q.image_url, ...Object.values(q.pictures)].some((u) => u && !data.pictures.get(u))).map((q) => q.no);
    if (lost.length) notes.push(`A picture could not be loaded in question ${lost.join(', ')}. Check it before you print.`);
    const open = numbered.filter((q) => !printedAnswer(q)).map((q) => q.no);
    if (forTeachers(o) && open.length) notes.push(`No answer is saved for question ${open.slice(0, 12).join(', ')}${open.length > 12 ? ` and ${open.length - 12} more` : ''}.`);
    const marks = questions.reduce((sum, q) => sum + Number(q.marks || 0), 0);
    if (marks !== Number(exam.total_marks)) notes.push(`The questions add up to ${marks} marks, but the exam says ${exam.total_marks}.`);
  }

  const byId = useMemo(() => new Map(parts?.map((p) => [p.id, p])), [parts]);
  const block = (key: string) => {
    const fit = ready!.fits.get(key)!;
    return <div key={key} className="pp-block" data-id={key} style={{ '--n': fit.n, '--z': fit.zoom } as CSSProperties}>{byId.get(key)!.node}</div>;
  };
  const paper = `pp${o.large ? ' pp--large' : ''}`, total = ready?.pages.length ?? 0;

  return (
    <div className="pp-screen flex h-dvh flex-col bg-muted">
      <style>{'@page { size: A4 portrait; margin: 0; }'}</style>
      <header className="no-print z-10 shrink-0 border-b bg-card">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2 lg:px-6">
          <Button asChild variant="ghost" size="icon" className="-ml-1 h-11 w-11 shrink-0"><Link to={`/admin/exams/${id}`} aria-label="Back to the exam"><ArrowLeft className="h-5 w-5" /></Link></Button>
          <div className="min-w-0 flex-1">
            <h1 className="truncate font-semibold">{data?.paper.exam.exam_name ?? 'Question paper'}</h1>
            <p className="truncate text-sm text-muted-foreground" role="status">{ready ? `${total} page${total === 1 ? '' : 's'}, ${forTeachers(o) ? 'teacher copy with answers' : 'questions only'}` : failed ? 'Not ready' : 'Making the pages'}</p>
          </div>
          <div className="flex items-center">
            <Button variant="ghost" size="icon" className="h-11 w-11" aria-label="Smaller" disabled={zoom <= 1} onClick={() => setZoom((z) => Math.max(1, z / 1.4))}><Minus className="h-4 w-4" /></Button>
            <Button variant="ghost" size="icon" className="h-11 w-11" aria-label="Larger" disabled={scale >= 2} onClick={() => setZoom((z) => z * 1.4)}><Plus className="h-4 w-4" /></Button>
          </div>
          <div className="flex w-full gap-2 sm:w-auto">
            <Button variant="outline" className="h-11 flex-1 sm:flex-none" disabled={!data} onClick={() => setAsking(true)}><SlidersHorizontal className="mr-2 h-4 w-4" />Change</Button>
            <Button className="h-11 flex-[2] sm:flex-none" disabled={!ready} onClick={() => printPage(name)}><Printer className="mr-2 h-4 w-4" />Save as PDF or print</Button>
          </div>
        </div>
      </header>

      <main className="pp-pages min-h-0 flex-1 overflow-auto p-3 sm:p-6">
        <div ref={box} className="no-print">
          {notes.map((n) => <p key={n} className="mx-auto mb-3 max-w-3xl rounded-md border border-gold/60 bg-gold/15 px-3 py-2 text-sm" role="alert">{n}</p>)}
          {failed && <p className="mx-auto max-w-3xl rounded-md border bg-card p-4 text-sm" role="alert">{failed} <Button variant="link" className="h-auto p-0" onClick={() => window.location.reload()}>Try again</Button></p>}
          {!ready && !failed && <Loading />}
          {ready && <p className="mx-auto mb-3 max-w-3xl text-center text-sm text-muted-foreground">To get a file, choose "Save as PDF" in the print window.</p>}
        </div>
        {ready?.pages.map((page, i) => (
          <div key={i} className="pp-place" style={{ width: SHEET.w * scale, height: SHEET.h * scale, '--scale': scale } as CSSProperties}>
            <section className={`pp-sheet ${paper}`} aria-label={`Page ${i + 1} of ${total}`}>
              <img className="pp-mark" src={logo} alt="" />
              {forTeachers(o) && <p className="pp-secret">TEACHER COPY - NOT FOR STUDENTS</p>}
              {i > 0 && <div className="pp-top"><span>{data!.paper.exam.exam_name}</span><span>{data!.paper.exam.exam_code}</span></div>}
              <div className={`pp-body${i ? '' : ' pp-body--first'}`}>
                {page.cover.map(block)}
                {page.kind === 'rough' && <p className="pp-big">Space for rough work</p>}
                {page.columns.length > 0 && <div className={`pp-cols pp-cols--${page.columns.length}`}>{page.columns.map((c, k) => <div key={k}>{c.map(block)}</div>)}</div>}
              </div>
              <div className="pp-foot"><span>{CENTRE.name}</span><span>Page {i + 1} of {total}</span><span>{CENTRE.phone}</span></div>
            </section>
          </div>
        ))}
      </main>

      {parts && !ready && (
        <div ref={measure} className={`pp-measure ${paper}`} aria-hidden="true">
          {parts.map((p, i) => <div key={p.id} className="pp-block" data-block={i} style={{ width: p.flow === 'questions' && o.columns === 2 ? '88mm' : '184mm' }}>{p.node}</div>)}
        </div>
      )}
      <PaperDialog examId={id} open={asking} onClose={() => setAsking(false)} start={o} known={data?.paper} />
    </div>
  );
}
