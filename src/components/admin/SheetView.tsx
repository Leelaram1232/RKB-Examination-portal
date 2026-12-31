import { useEffect, useMemo, useState } from 'react';
import { Loader2, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { omrCircles, type Circle } from '@/lib/omr';
import { SETS } from '@/lib/paper';
import type { SheetStudent } from '@/lib/omrData';
import { placeOf } from '@/lib/omrRead';
import { changeRows, pictureOf, readAgain, removeRows, type ScanPrint, type ScanRow } from '@/lib/omrScan';
import { cn } from '@/lib/utils';
import type { Sheet } from '../../../supabase/functions/_shared/omrSheet';
import type { ScoreResult } from '../../../supabase/functions/_shared/scoring';

interface Props {
  sheet: Sheet; prints: ScanPrint[]; students: SheetStudent[]; taken: Set<string>;
  score: ScoreResult | null; /** By printed question number. */ status: Map<number, string>;
  saving: boolean; canSave: boolean; note?: string; /** This student's marks are saved from a sheet. */ hasMarks: boolean;
  onRows: (ids: string[], change: Partial<ScanRow>) => void; onRemoved: (ids: string[]) => void;
  onSave: () => void; onClose: () => void;
}

const COLOR = { right: '#0f7a43', wrong: '#c02626', plain: '#1d4ed8', unsure: '#b45309' };

/** One student's scanned sheet: what was read lies over the picture, and a click on a circle corrects it. */
export function SheetView({ sheet, prints, students, taken, score, status, saving, canSave, note, hasMarks, onRows, onRemoved, onSave, onClose }: Props) {
  const pages = sheet.pages as ScanRow[], [busy, setBusy] = useState(false), [find, setFind] = useState(''), [asked, setAsked] = useState<string | null>(null), [which, setWhich] = useState('');
  const [pictures, setPictures] = useState<Record<string, Blob | null>>({});
  const wanted = pages.map((p) => p.id).join();
  useEffect(() => {
    let on = true;
    for (const p of pages) if (!(p.id in pictures)) void pictureOf(p).then((b) => { if (on) setPictures((all) => ({ ...all, [p.id]: b })); });
    return () => { on = false; };
  }, [wanted]); // eslint-disable-line react-hooks/exhaustive-deps

  const student = students.find((s) => s.id === sheet.student), all = [...pages, ...(sheet.copies as ScanRow[])];
  const run = async (work: () => Promise<void>) => { setBusy(true); try { await work(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); } };
  const change = (rows: ScanRow[], c: Parameters<typeof changeRows>[1]) => run(async () => onRows(rows.map((r) => r.id), await changeRows(rows.map((r) => r.id), c)));
  const put = (row: ScanRow, id: string, on: boolean) => {
    const filled = new Set(row.filled);
    if (on) filled.add(id); else filled.delete(id);
    return change([row], { filled: [...filled], unsure: row.unsure.filter((x) => x !== id) });
  };
  const allFilled = () => run(async () => {
    for (const row of pages.filter((p) => p.unsure.length)) onRows([row.id], await changeRows([row.id], { filled: [...new Set([...row.filled, ...row.unsure])], unsure: [] }));
  });
  const chooseSet = (letter: string) => run(async () => {
    for (const row of pages) onRows([row.id], await changeRows([row.id], { filled: [...row.filled.filter((x) => !x.startsWith('s:')), `s:${letter}`], unsure: row.unsure.filter((x) => !x.startsWith('s:')) }));
  });
  const choosePage = (row: ScanRow, print: ScanPrint, page: number) => run(async () => {
    const picture = pictures[row.id];
    if (!picture) throw new Error('The picture of this sheet is missing. Scan it again.');
    onRows([row.id], await changeRows([row.id], await readAgain(picture, print, page)));
  });
  const remove = (rows: ScanRow[]) => run(async () => { await removeRows(rows); setAsked(null); onRemoved(rows.map((r) => r.id)); });

  const words = find.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matches = words.length ? students.filter((s) => words.every((w) => `${s.name} ${s.number}`.toLowerCase().includes(w))).slice(0, 6) : [];
  const has = (kind: string) => sheet.problems.some((p) => p.kind === kind), stuck = sheet.problems.some((p) => !p.ok);
  // Two students may have filled in the same number: then each scan gets its own student.
  const apart = pages.length > 1 && (has('twice') || !sheet.student), moved = pages.find((p) => p.id === which);
  const like = (row: ScanRow) => all.filter((p) => p.code === row.code && p.page === row.page && [...p.filled].sort().join() === [...row.filled].sort().join());
  const unsure = pages.flatMap((row) => (row.checked ? [] : row.unsure.map((id) => ({ row, id }))));

  return (
    <Dialog open onOpenChange={(on) => !on && onClose()}>
      <DialogContent className="flex h-[calc(100dvh-1.5rem)] max-w-6xl flex-col gap-3 overflow-hidden" onOpenAutoFocus={(e) => e.preventDefault()}>
        <DialogHeader className="pr-6 text-left">
          <DialogTitle className="break-words">{student ? student.name || student.number : 'Whose sheet is this?'}</DialogTitle>
          <DialogDescription>{[student?.number, sheet.set && prints.find((p) => p.code === sheet.code)?.layout.set && `Set ${sheet.set}`, score && `${score.obtained_marks} marks, ${score.correct_count} right, ${score.wrong_count} wrong, ${score.unanswered_count} empty`].filter(Boolean).join(' · ') || 'Choose the student below.'}</DialogDescription>
        </DialogHeader>
        <div className="grid min-h-0 flex-1 gap-4 overflow-y-auto lg:grid-cols-[19rem_minmax(0,1fr)] lg:overflow-hidden">
          <div className="min-w-0 space-y-4 text-sm lg:overflow-y-auto lg:pr-1">
            {note && <p className="rounded border border-warning/40 bg-warning/10 p-2.5">{note}</p>}
            {sheet.problems.map((p) => <p key={p.text} className="rounded border border-warning/40 bg-warning/10 p-2.5">{p.text}</p>)}

            {has('print') && pages.filter((p) => !p.code || p.page == null).map((row) => (
              <div key={row.id} className="space-y-2">
                {prints.flatMap((print) => print.layout.pages.map((_, i) => (
                  <Button key={`${print.code}${i}`} size="sm" variant="outline" className="mr-2" disabled={busy || !pictures[row.id]} onClick={() => void choosePage(row, print, i)}>
                    {print.layout.pages.length > 1 ? `Page ${i + 1} of print ${print.code}` : `Print ${print.code}`}
                  </Button>
                )))}
                <p className="text-xs text-muted-foreground">The print number stands at the bottom of the question paper.</p>
              </div>
            ))}

            {pages.length > 1 && (has('twice') || has('print')) ? pages.map((row, i) => (
              <Button key={row.id} size="sm" variant="outline" className="mr-2" disabled={busy} onClick={() => void remove([row])}><Trash2 className="mr-1.5 h-4 w-4" />Remove scan {i + 1}</Button>
            )) : null}

            {!has('print') && has('set') && (
              <div role="group" aria-label="Paper set" className="flex gap-2">{SETS.map((s) => <Button key={s} size="sm" variant="outline" disabled={busy} onClick={() => void chooseSet(s)}>Set {s}</Button>)}</div>
            )}

            <div>
              {apart && (
                <div role="group" aria-label="Which scan" className="mb-2 flex flex-wrap gap-2">
                  {pages.map((row, i) => <Button key={row.id} size="sm" variant={which === row.id ? 'default' : 'outline'} aria-pressed={which === row.id} onClick={() => setWhich(which === row.id ? '' : row.id)}>Scan {i + 1} is of...</Button>)}
                </div>
              )}
              <label htmlFor="sheet-student" className="font-medium">{student || moved ? 'Another student' : 'Student'}{moved ? ` for scan ${pages.indexOf(moved) + 1}` : ''}</label>
              <Input id="sheet-student" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Name or number" autoComplete="off" className="mt-1" />
              {matches.map((s) => (
                <button key={s.id} type="button" disabled={busy || (has('twice') && !moved)} onClick={() => { setFind(''); setWhich(''); void change(moved ? like(moved) : all, { registration_id: s.id }); }} className="mt-1 block w-full rounded border px-2.5 py-1.5 text-left hover:bg-muted">
                  <span className="block truncate font-medium">{s.name || '(no name)'}</span>
                  <span className="text-xs text-muted-foreground">{s.number}{taken.has(s.id) && s.id !== sheet.student ? ', has a sheet already' : ''}</span>
                </button>
              ))}
              {has('twice') && !moved && matches.length > 0 && <p className="mt-1 text-muted-foreground">First choose which scan it is.</p>}
              {hasMarks && matches.length > 0 && !apart && <p className="mt-1 text-muted-foreground">The saved marks of {student?.name || 'this student'} are removed then.</p>}
              {words.length > 0 && !matches.length && <p className="mt-1 text-muted-foreground">No approved student found.</p>}
            </div>

            {unsure.length > 0 && (
              <div>
                <p className="font-medium">Is this circle filled?</p>
                <ul className="mt-1 divide-y rounded border">
                  {unsure.map(({ row, id }) => <Doubt key={row.id + id} row={row} id={id} print={prints.find((p) => p.code === row.code)} picture={pictures[row.id]} busy={busy} onAnswer={(on) => void put(row, id, on)} />)}
                </ul>
                {unsure.length > 3 && <Button size="sm" variant="outline" className="mt-2" disabled={busy} onClick={() => void allFilled()}>All {unsure.length} are filled</Button>}
              </div>
            )}

            {score && (
              <table className="w-full">
                <tbody>{Object.entries(score.section_wise_scores).map(([name, s]) => (
                  <tr key={name} className="border-b last:border-0"><td className="py-1.5">{name}</td><td className="py-1.5 text-right tabular-nums">{s.marks} / {s.total_marks}</td></tr>
                ))}</tbody>
              </table>
            )}
            {asked === sheet.key && hasMarks && <p className="text-destructive">The saved marks of {student?.name || 'this student'} are removed too.</p>}
            <div className="flex flex-wrap gap-2">
              {sheet.problems.length > 0 && !stuck && !unsure.length && <Button disabled={busy || saving} onClick={() => void change(pages, { checked: true })}>It is right as it is</Button>}
              {canSave && <Button disabled={busy || saving} onClick={onSave}>{saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Save marks</Button>}
              {asked === sheet.key
                ? <Button variant="destructive" disabled={busy} onClick={() => void remove(all)}>Yes, delete this scan</Button>
                : <Button variant="outline" disabled={busy} onClick={() => setAsked(sheet.key)}><Trash2 className="mr-1.5 h-4 w-4" />Delete scan</Button>}
            </div>
          </div>
          <div className="min-w-0 space-y-4 lg:overflow-y-auto">
            {!has('print') && <p className="text-xs text-muted-foreground">Green: right. Red: wrong. Orange: not clear. Click a circle if it was read wrongly.</p>}
            {pages.map((row, i) => (
              <figure key={row.id} className="overflow-x-auto rounded border bg-white">
                {(pages.length > 1) && <figcaption className="px-3 py-1.5 text-xs text-neutral-600">{has('twice') ? `Scan ${i + 1}` : `Page ${(row.page ?? i) + 1}`}</figcaption>}
                <Picture row={row} print={prints.find((p) => p.code === row.code)} picture={pictures[row.id]} status={status} onClick={busy ? undefined : (id, on) => void put(row, id, on)} />
              </figure>
            ))}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function useUrl(picture: Blob | null | undefined) {
  const [url, setUrl] = useState('');
  useEffect(() => { if (!picture) { setUrl(''); return; } const u = URL.createObjectURL(picture); setUrl(u); return () => URL.revokeObjectURL(u); }, [picture]);
  return url;
}

/** The circles of a page at their places in the picture. The picture is 210 wide and 297 high here, whatever its size. */
const useCircles = (row: ScanRow, print: ScanPrint | undefined) => useMemo(() => {
  if (!print || row.page == null || !print.layout.pages[row.page]) return [];
  const at = placeOf(row.frame, 210, 297);
  return omrCircles(print.layout, row.page).map((c): Circle => { const [x, y] = at(c.x, c.y); return { ...c, x, y }; });
}, [row.frame, row.page, print]);

const named = (id: string) => { const [no, a, b] = id.split(':'); return no === 's' ? `Set ${a}` : no === 'n' ? `Hall ticket number, digit ${+a + 1}: ${b}` : b === undefined ? `Question ${no}, ${a}` : `Question ${no}, place ${+a + 1}: ${b}`; };

function Picture({ row, print, picture, status, onClick }: { row: ScanRow; print?: ScanPrint; picture?: Blob | null; status: Map<number, string>; onClick?: (id: string, on: boolean) => void }) {
  const url = useUrl(picture), circles = useCircles(row, print), [size, setSize] = useState<[number, number]>([210, 297]);
  const filled = new Set(row.filled), unsure = new Set(row.checked ? [] : row.unsure);
  return (
    <div className="relative min-w-[720px]" style={{ aspectRatio: `${size[0]} / ${size[1]}` }}>
      {url ? <img src={url} alt="Scanned sheet" className="absolute inset-0 h-full w-full" onLoad={(e) => setSize([e.currentTarget.naturalWidth, e.currentTarget.naturalHeight])} />
        : <p className="absolute inset-x-0 top-40 text-center text-sm text-neutral-600">{picture === null ? 'The picture is not kept any more (60 days). What was read is still here.' : 'Loading...'}</p>}
      <svg viewBox="0 0 210 297" preserveAspectRatio="none" className="absolute inset-0 h-full w-full">
        {circles.map((c) => {
          const on = filled.has(c.id), doubt = unsure.has(c.id), no = parseInt(c.id), s = status.get(no);
          return (
            <circle key={c.id} data-id={c.id} cx={c.x} cy={c.y} r={c.r + 0.35} fill="transparent" strokeWidth={0.7}
              stroke={doubt ? COLOR.unsure : on ? (s === 'correct' || s === 'partial' ? COLOR.right : s === 'wrong' ? COLOR.wrong : COLOR.plain) : 'transparent'}
              className={cn(onClick && 'cursor-pointer hover:stroke-neutral-400')} onClick={() => onClick?.(c.id, doubt ? true : !on)}><title>{named(c.id)}</title></circle>
          );
        })}
      </svg>
    </div>
  );
}

function Doubt({ row, id, print, picture, busy, onAnswer }: { row: ScanRow; id: string; print?: ScanPrint; picture?: Blob | null; busy: boolean; onAnswer: (on: boolean) => void }) {
  const url = useUrl(picture), c = useCircles(row, print).find((x) => x.id === id);
  if (!c) return null;
  return (
    <li className="p-2">
      <p className="text-xs text-muted-foreground">{named(id)}</p>
      <div className="mt-1 flex items-center gap-2">
        <svg viewBox={`${c.x - 11} ${c.y - 4} 22 8`} className="h-14 min-w-0 flex-1 rounded border bg-white">
          {url && <image href={url} x="0" y="0" width="210" height="297" preserveAspectRatio="none" />}
          <circle cx={c.x} cy={c.y} r={c.r + 0.5} fill="none" stroke={COLOR.unsure} strokeWidth={0.4} />
        </svg>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => onAnswer(true)}>Filled</Button>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => onAnswer(false)}>Empty</Button>
      </div>
    </li>
  );
}
