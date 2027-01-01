import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { FileUp, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { AdminLayout } from '@/components/admin/AdminLayout';
import { Figures } from '@/components/admin/Figures';
import { ScanFolder } from '@/components/admin/ScanFolder';
import { SheetView } from '@/components/admin/SheetView';
import { Loading } from '@/components/Loading';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { alreadyRead, keepPage, loadScan, readFile, saveMarks, takeBack, type ScanData, type ScanRow } from '@/lib/omrScan';
import { takePassedScan } from '@/lib/omrData';
import { publishResults } from '@/lib/publishResults';
import { useScanFolder } from '@/lib/scanFolder';
import { cn } from '@/lib/utils';
import { changedSince, gatherSheets, needsConfirm, savedAnswers, type Sheet } from '../../../supabase/functions/_shared/omrSheet';
import { scoreExam, type ScoreResult } from '../../../supabase/functions/_shared/scoring';

interface Entry { sheet: Sheet; name: string; number: string; score: ScoreResult | null; status: Map<number, string>; state: 'look' | 'ready' | 'saved'; why: string; online: boolean; before: number | null }

/** Every sheet with its marks and what is left to do. The server counts the marks again when they are saved. */
function entriesOf(data: ScanData): Entry[] {
  const students = new Map(data.students.map((s) => [s.id, s])), prints = new Map(data.prints.map((p) => [p.code, p])), live = new Set(data.questions.map((q) => q.id));
  return gatherSheets(data.rows, data.prints, data.students).map((sheet): Entry => {
    const who = sheet.student ? students.get(sheet.student) : undefined, print = sheet.code ? prints.get(sheet.code) : undefined, status = new Map<number, string>();
    let score: ScoreResult | null = null;
    if (print && sheet.set) {
      score = scoreExam(data.exam, data.questions, savedAnswers(print, sheet.set, sheet.answers).filter((a) => live.has(a.question_id)));
      const of = new Map(score.per_question.map((q) => [q.question_id, q.status]));
      print.sets[sheet.set].forEach(([id], i) => status.set(i + 1, of.get(id) ?? ''));
    }
    const result = sheet.student ? data.results.get(sheet.student) : undefined, online = !!sheet.student && data.online.has(sheet.student);
    const saved = !!result && !online && [...sheet.pages, ...sheet.copies].every((p) => p.saved_at);
    const look = sheet.problems.length > 0 || online;
    return {
      sheet, score, status, online, name: who ? who.name || '(no name)' : 'Unknown student', number: who?.number ?? '', before: result?.marks ?? null,
      state: look ? 'look' : saved ? 'saved' : 'ready', why: sheet.problems[0]?.text ?? (online ? 'This student also has an online attempt.' : ''),
    };
  }).sort((a, b) => a.number.localeCompare(b.number, 'en', { numeric: true }));
}

const many = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

export default function OmrScan() {
  const { examId = '' } = useParams();
  const [data, setData] = useState<ScanData | null>(null), [failed, setFailed] = useState('');
  const [reading, setReading] = useState<{ no: number; of: number; name: string } | null>(null), [saving, setSaving] = useState('');
  const [lost, setLost] = useState<{ where: string; preview: string }[]>([]), [report, setReport] = useState('');
  const [open, setOpen] = useState<string | null>(null), [ask, setAsk] = useState<'publish' | { online: string } | null>(null), [over, setOver] = useState(false), [accepted, setAccepted] = useState(false);
  const stop = useRef(false), alive = useRef(true), picker = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try { const d = await loadScan(examId); if (alive.current) { setData(d); setFailed(''); } return d; }
    catch (e) { console.error(e); if (alive.current) setFailed((e as Error).message); return null; }
  }, [examId]);
  useEffect(() => { alive.current = true; void load(); return () => { alive.current = false; stop.current = true; }; }, [load]);
  useEffect(() => {
    if (!reading) return;
    const stay = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', stay);
    return () => window.removeEventListener('beforeunload', stay);
  }, [reading]);

  const entries = useMemo(() => (data ? entriesOf(data) : []), [data]);
  const changes = useMemo(() => {
    if (!data) return null;
    const used = new Set(data.rows.map((r) => r.code)), all = data.prints.filter((p) => used.has(p.code)).map((p) => changedSince(p, data.questions));
    return { confirm: all.some(needsConfirm), gone: all.flatMap((c) => c.gone), changed: all.flatMap((c) => c.changed), added: Math.max(0, ...all.map((c) => c.added)), key: all.flatMap((c) => c.key) };
  }, [data]);

  const save = async (ids: string[], more: { replaceOnline?: string[]; accept?: boolean } = {}) => {
    if (!ids.length) return;
    setSaving(`Saving the marks of ${many(ids.length, 'student')}...`);
    try {
      const reply = await saveMarks(examId, ids, { replaceOnline: more.replaceOnline, acceptChanges: more.accept ?? accepted }, (n) => setSaving(`Saved ${n} of ${ids.length}...`));
      if (reply.saved.length) toast.success(`Marks of ${many(reply.saved.length, 'student')} saved`);
      if (reply.failed.length) toast.error(`${many(reply.failed.length, 'student')} not saved: ${reply.failed[0].text}`);
    } catch (e) { toast.error((e as Error).message); }
    await load();
    if (alive.current) setSaving('');
  };

  /** True when all pages were read. `folder`: the file was found in the scan folder, where sheets of other exams can be too. */
  const add = async (files: File[], folder = false): Promise<boolean> => {
    const good = files.filter((f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name) || f.type.startsWith('image/'));
    if (!good.length) { toast.error('Add the PDF from your scanner, or pictures.'); return false; }
    if (reading || saving) return false;
    stop.current = false;
    if (!folder) setLost([]);
    setReport(''); setReading({ no: 0, of: 0, name: good[0].name });
    const fresh = await load(); // the paper may have been printed a moment ago
    if (!fresh) { setReading(null); toast.error('Check your internet and try again.'); return false; }
    const rows = [...fresh.rows], count = { sheets: 0, blank: 0, again: 0, pictures: 0, other: 0 };
    let whole = true;
    try {
      for (const file of good) {
        await readFile(file, fresh.prints, async (page, no, of) => {
          if (!alive.current) return;
          setReading({ no, of, name: file.name });
          if (page.kind === 'blank') count.blank++;
          else if (page.kind === 'lost') { const where = `${folder || good.length > 1 ? `${file.name}, page` : 'Page'} ${no}`; setLost((l) => [...l.filter((x) => x.where !== where), { where, preview: page.preview }]); }
          else if (folder && page.row.code && !fresh.prints.some((p) => p.code === page.row.code)) count.other++;
          else if (alreadyRead(rows, page.row)) count.again++;
          else {
            const kept = await keepPage(examId, page);
            rows.push(kept.row); count.sheets++; count.pictures += kept.pictureLost ? 1 : 0;
          }
        }, () => stop.current);
        if (stop.current) break;
      }
    } catch (e) {
      whole = false;
      console.error(e);
      toast.error(/password/i.test(String(e)) ? 'This PDF has a password.' : (e as Error)?.message?.startsWith('What was read') ? (e as Error).message : 'This file could not be read to the end. What was read before is kept.');
    }
    if (!alive.current) return false;
    if (stop.current) whole = false;
    setReading(null);
    setReport((folder ? `${good[0].name}: ` : '') + [`${many(count.sheets, 'new page')} read`, count.again && `${count.again} read before`, count.other && `${many(count.other, 'page')} of another exam left out`, count.blank && `${many(count.blank, 'empty page')} skipped`, count.pictures && `${many(count.pictures, 'picture')} could not be kept`].filter(Boolean).join(', ') + '.');
    const now = await load();
    if (!now) return whole;
    // Clear sheets of students without a result need no click. A result that is already there is only changed on purpose.
    const confirm = new Set(now.prints.filter((p) => needsConfirm(changedSince(p, now.questions))).map((p) => p.code));
    await save(entriesOf(now).filter((e) => e.state === 'ready' && e.before === null && (accepted || !confirm.has(e.sheet.code!))).map((e) => e.sheet.student!));
    return whole;
  };
  const scans = useScanFolder((file) => add([file], true), !data || !!reading || !!saving || !!open || !!ask);
  // A file that was shared with the Android app.
  const loaded = !!data, latest = useRef(add);
  latest.current = add;
  useEffect(() => { const file = loaded && takePassedScan(examId); if (file) void latest.current([file]); }, [loaded, examId]);

  /** Shows the changed rows. Who has no sheet any more loses the marks that came from it. */
  const apply = async (rows: ScanRow[]) => {
    if (!data) return;
    const whose = (list: ScanRow[]) => new Set(gatherSheets(list, data.prints, data.students).flatMap((s) => (s.student ? [s.student] : [])));
    const now = whose(rows), left = [...whose(data.rows)].filter((id) => !now.has(id) && data.paper.has(id));
    setData({ ...data, rows });
    if (left.length) await removeMarks(left);
  };
  const removeMarks = async (ids: string[]) => {
    setSaving('Removing the old marks...');
    try { for (let i = 0; i < ids.length; i += 25) await takeBack(examId, ids.slice(i, i + 25)); toast.success(`Old marks of ${many(ids.length, 'student')} removed`); }
    catch (e) { toast.error((e as Error).message); }
    await load();
    if (alive.current) setSaving('');
  };

  if (!data) return <AdminLayout title="Scan OMR sheets">{failed ? <div className="space-y-3 text-sm"><p>The sheets could not be loaded. {failed}</p><Button onClick={() => void load()}>Try again</Button></div> : <Loading />}</AdminLayout>;

  const look = entries.filter((e) => e.state === 'look'), ready = entries.filter((e) => e.state === 'ready'), saved = entries.filter((e) => e.state === 'saved');
  const seen = new Set(entries.flatMap((e) => (e.sheet.student ? [e.sheet.student] : [])));
  const orphans = entries.length || data.paper.size ? data.students.filter((s) => data.paper.has(s.id) && !seen.has(s.id)) : [];
  const without = data.students.filter((s) => !seen.has(s.id) && !data.results.has(s.id)), busy = !!reading || !!saving, blocked = !!changes?.confirm && !accepted;
  const current = open ? entries.find((e) => e.sheet.key === open || e.sheet.pages.some((p) => p.id === open)) : undefined;
  const publish = async () => {
    setAsk(null); setSaving('Publishing...');
    const at = await publishResults(data.exam);
    setSaving('');
    if (at) await load();
  };

  return (
    <AdminLayout title="Scan OMR sheets" description={data.exam.exam_name}>
      <div className="mx-auto max-w-6xl space-y-6">
        {!data.prints.length ? (
          <div className="rounded border bg-card p-5 text-sm">
            <p>No OMR sheets were printed for this exam yet. Open the exam, choose Download paper, turn on OMR sheets and press Print or Save. After the exam, scan the filled sheets here.</p>
            <Button asChild className="mt-3"><Link to={`/admin/exams/${examId}`}>Open the exam</Link></Button>
          </div>
        ) : (
          <section
            className={cn('rounded border border-dashed bg-card p-5 text-center sm:p-7', over && 'border-primary bg-primary/5')}
            onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
            onDrop={(e) => { e.preventDefault(); setOver(false); void add([...e.dataTransfer.files]); }}>
            {reading ? (
              <div role="status">
                <p className="font-medium">{reading.no ? `Reading page ${reading.no} of ${reading.of}` : 'Opening the file...'}</p>
                <div className="mx-auto mt-3 h-1.5 max-w-sm overflow-hidden rounded bg-muted"><div className="h-full bg-primary transition-[width] motion-reduce:transition-none" style={{ width: `${reading.of ? (reading.no / reading.of) * 100 : 0}%` }} /></div>
                <p className="mt-2 text-sm text-muted-foreground">Keep this page open. What is read stays, even if you stop.</p>
                <Button size="sm" variant="outline" className="mt-3" onClick={() => { stop.current = true; scans.stop(); }}>Stop</Button>
              </div>
            ) : (
              <>
                <Button disabled={busy} onClick={() => picker.current?.click()}><FileUp className="mr-2 h-4 w-4" />Add scanned sheets</Button>
                <p className="mt-3 text-sm text-muted-foreground">Scan all sheets into one PDF: A4, 200 dpi, grey. Then add it here or drag it onto this box. The order and the direction of the pages do not matter.</p>
                {report && <p role="status" className="mt-2 break-words text-sm font-medium">{report}</p>}
                <ScanFolder folder={scans} disabled={busy} />
              </>
            )}
            <input ref={picker} type="file" multiple accept="application/pdf,image/jpeg,image/png" className="hidden" aria-label="Scanned sheets" onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ''; if (files.length) void add(files); }} />
          </section>
        )}

        {lost.length > 0 && (
          <section className="rounded border border-warning/40 bg-warning/10 p-4 text-sm">
            <p className="font-medium">{many(lost.length, 'page')} could not be read. Scan {lost.length === 1 ? 'it' : 'them'} again.</p>
            <p className="mt-1">The black squares in all four corners must be on the scan.</p>
            <ul className="mt-3 flex flex-wrap gap-3">{lost.slice(0, 12).map((l) => <li key={l.where} className="w-28"><img src={l.preview} alt="" className="w-full rounded border bg-white" /><span className="block break-words text-xs">{l.where}</span></li>)}</ul>
            <Button size="sm" variant="outline" className="mt-3" onClick={() => setLost([])}>Clear this list</Button>
          </section>
        )}

        {orphans.length > 0 && (
          <section className="rounded border border-warning/40 bg-warning/10 p-4 text-sm">
            <p className="font-medium">Marks from paper, but no sheet any more</p>
            <p className="mt-1">{orphans.map((s) => `${s.name || '(no name)'} (${s.number})`).join(', ')}</p>
            <Button size="sm" variant="outline" className="mt-3" disabled={busy} onClick={() => void removeMarks(orphans.map((s) => s.id))}>Remove these marks</Button>
          </section>
        )}
        {entries.length > 0 && (
          <>
            <Figures items={[['Marks saved', saved.length], ['Need a look', look.length], ['Not saved yet', ready.length], ['Students without a sheet', without.length]]} />

            {changes?.confirm && (
              <section className="rounded border border-warning/40 bg-warning/10 p-4 text-sm">
                <p className="font-medium">The exam was changed after the paper was printed.</p>
                <p className="mt-1">{[changes.gone.length && `Deleted: question ${changes.gone.join(', ')}.`, changes.changed.length && `Changed: question ${changes.changed.join(', ')}.`, changes.added && `${many(changes.added, 'question')} added, which nobody could answer on paper.`].filter(Boolean).join(' ')} Numbers are those of Set A. Marks are counted with the exam as it is now.</p>
                {!accepted && <Button size="sm" className="mt-3" onClick={() => setAccepted(true)}>That is fine, count the marks</Button>}
              </section>
            )}
            {!!changes?.key.length && <p className="text-sm text-muted-foreground">The answer of question {changes.key.join(', ')} (Set A) was corrected after printing. The marks use the new answer.</p>}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
                {saving ? <><Loader2 className="h-4 w-4 animate-spin" />{saving}</> : look.length ? 'Open the sheets that need a look. The others are done.' : ready.length ? '' : 'All sheets are done.'}
              </p>
              <div className="flex flex-wrap gap-2">
                {ready.length > 0 && <Button variant="outline" disabled={busy || blocked} onClick={() => void save(ready.map((e) => e.sheet.student!))}>Save marks of {many(ready.length, 'student')}</Button>}
                <Button variant="outline" asChild><Link to={`/admin/results/${examId}`}>Open results</Link></Button>
                <Button disabled={busy || !data.results.size} onClick={() => setAsk('publish')}>{data.exam.results_published ? 'Publish again' : 'Publish results'}</Button>
              </div>
            </div>

            <div className="rounded border bg-card">
              <Table>
                <TableHeader><TableRow><TableHead>Student</TableHead><TableHead className="text-center">Set</TableHead><TableHead className="text-right">Marks</TableHead><TableHead className="whitespace-nowrap text-right">Right / wrong</TableHead><TableHead>Sheet</TableHead><TableHead><span className="sr-only">Open</span></TableHead></TableRow></TableHeader>
                <TableBody>
                  {[...look, ...ready, ...saved].map((e) => {
                    const marks = e.state === 'saved' ? e.before : e.score?.obtained_marks;
                    return (
                      <TableRow key={e.sheet.key} data-state-is={e.state} className="cursor-pointer" onClick={(ev) => { if (!(ev.target as HTMLElement).closest('button')) setOpen(e.sheet.key); }}>
                        <TableCell><p className="font-medium">{e.name}</p><p className="text-xs text-muted-foreground">{e.number}</p></TableCell>
                        <TableCell className="text-center">{e.sheet.set ?? '-'}</TableCell>
                        <TableCell className="whitespace-nowrap text-right tabular-nums">{marks ?? '-'}{e.state !== 'saved' && e.before !== null && <span className="block text-xs text-muted-foreground">saved: {e.before}</span>}</TableCell>
                        <TableCell className="whitespace-nowrap text-right tabular-nums">{e.score ? `${e.score.correct_count} / ${e.score.wrong_count}` : '-'}</TableCell>
                        <TableCell>
                          <span className={cn('status-badge whitespace-nowrap', e.state === 'saved' ? 'status-approved' : e.state === 'look' ? 'status-pending' : 'status-draft')}>{e.state === 'saved' ? 'Saved' : e.state === 'look' ? 'Needs a look' : 'Not saved yet'}</span>
                          {e.why && <p className="mt-1 max-w-sm text-xs text-muted-foreground">{e.why}{e.sheet.problems.length > 1 ? ` And ${e.sheet.problems.length - 1} more.` : ''}</p>}
                        </TableCell>
                        <TableCell className="text-right"><Button size="sm" variant="outline" onClick={() => setOpen(e.sheet.key)}>Open</Button></TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>

            {without.length > 0 && (
              <details className="rounded border bg-card p-4 text-sm">
                <summary className="cursor-pointer font-medium">{many(without.length, 'student')} without a sheet</summary>
                <p className="mt-2 text-muted-foreground">They were absent, or their sheet was not scanned.</p>
                <ul className="mt-2 columns-1 gap-6 sm:columns-2 lg:columns-3">{without.map((s) => <li key={s.id} className="break-inside-avoid py-0.5">{s.name || '(no name)'} <span className="text-muted-foreground">{s.number}</span></li>)}</ul>
              </details>
            )}
          </>
        )}
      </div>

      {current && (
        <SheetView sheet={current.sheet} prints={data.prints} students={data.students} taken={seen} score={current.score} status={current.status} saving={!!saving}
          note={current.online ? 'This student also has an online attempt. If you save this sheet, the online answers are deleted.' : current.state === 'ready' && current.before !== null ? `${current.before} marks are saved for this student. Saving replaces them, also answers that were changed by hand.` : undefined}
          canSave={!current.sheet.problems.length && current.state !== 'saved' && !blocked}
          hasMarks={!!current.sheet.student && data.paper.has(current.sheet.student)}
          onRows={(ids, change) => { setOpen(ids[0]); setData((d) => d && { ...d, rows: d.rows.map((r) => (ids.includes(r.id) ? { ...r, ...change } : r)) }); if ('registration_id' in change) void apply(data.rows.map((r) => (ids.includes(r.id) ? { ...r, ...change } : r))); }}
          onRemoved={(ids) => { setOpen(current.sheet.pages.find((p) => !ids.includes(p.id))?.id ?? null); void apply(data.rows.filter((r) => !ids.includes(r.id))); }}
          onSave={() => { const id = current.sheet.student!; if (current.online) setAsk({ online: id }); else void save([id]).then(() => setOpen(null)); }}
          onClose={() => setOpen(null)} />
      )}

      <AlertDialog open={!!ask} onOpenChange={(on) => !on && setAsk(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{ask === 'publish' ? 'Publish the results?' : 'Use the sheet instead of the online attempt?'}</AlertDialogTitle>
            <AlertDialogDescription>
              {ask === 'publish'
                ? [`Ranks are calculated, then ${many(data.results.size, 'student')} can see their marks and get a message.`, look.length + ready.length > 0 && `${many(look.length + ready.length, 'sheet')} ${look.length + ready.length === 1 ? 'is' : 'are'} not saved yet. For those students the marks saved before count, or none.`, without.length > 0 && `${many(without.length, 'student')} without a sheet will count as absent.`].filter(Boolean).join(' ')
                : 'The answers this student gave online are deleted and the marks of the sheet are saved. This cannot be undone.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => { if (ask === 'publish') void publish(); else if (ask) { const id = ask.online; setAsk(null); void save([id], { replaceOnline: [id] }).then(() => setOpen(null)); } }}>{ask === 'publish' ? 'Publish' : 'Use the sheet'}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AdminLayout>
  );
}
