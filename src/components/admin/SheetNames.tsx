import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { numbersIn, sheetNumber, typedNames } from '@/lib/omr';
import { loadSheetStudents, type SheetStudent } from '@/lib/omrData';
import type { PaperOptions, SheetsFor } from '@/lib/paper';

/** Whose names are printed on the OMR sheets: everyone, one kind of student, chosen ones, or typed names. */
export function SheetNames({ examId, o, set }: { examId: string; o: PaperOptions; set: (change: Partial<PaperOptions>) => void }) {
  const [students, setStudents] = useState<SheetStudent[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [find, setFind] = useState('');
  useEffect(() => {
    let here = true;
    loadSheetStudents(examId).then((s) => here && setStudents(s), () => here && setFailed(true));
    return () => { here = false; };
  }, [examId]);

  const all = useMemo(() => students ?? [], [students]), app = all.filter((s) => s.app).length;
  const count = (n: number) => (students ? ` (${n})` : '');
  const items: [SheetsFor, string][] = [
    ['all', `All approved students${count(all.length)}`], ['app', `RKB app students${count(app)}`], ['portal', `Registered on this website${count(all.length - app)}`],
    ['pick', 'Choose students'], ['names', 'Type names'], ['none', 'No names, one empty sheet to copy'],
  ];
  // "ravi" looks in names and numbers, "12, 15-20" takes these hall ticket numbers.
  const shown = useMemo(() => {
    const words = find.trim().toLowerCase(), wanted = /\d/.test(words) ? numbersIn(words) : null;
    return !words ? all : all.filter((s) => (wanted ? wanted(Number(sheetNumber(s.number) ?? NaN)) : `${s.name} ${s.number}`.toLowerCase().includes(words)));
  }, [all, find]);
  const picked = new Set(o.picked), known = all.filter((s) => picked.has(s.id)).length, everyShown = shown.length > 0 && shown.every((s) => picked.has(s.id));
  const pick = (ids: string[], on: boolean) => set({ picked: on ? [...new Set([...o.picked, ...ids])] : o.picked.filter((id) => !ids.includes(id)) });

  const typed = o.who === 'names' ? typedNames(o.names) : [], numbers = typed.map((t) => sheetNumber(t.number)).filter(Boolean);
  const owner = typed.map((t) => ({ t, s: all.find((s) => sheetNumber(t.number) && sheetNumber(s.number) === sheetNumber(t.number)) })).filter((x) => x.s && x.s.name.toLowerCase() !== x.t.name.toLowerCase());
  const twice = [...new Set(numbers.filter((n, i) => numbers.indexOf(n) !== i))];

  return (
    <div className="space-y-4 py-3">
      <div className="grid grid-cols-1 gap-4 min-[420px]:grid-cols-[1fr_7rem]">
        <div className="min-w-0">
          <Label htmlFor="omr-who">Names on the OMR sheets</Label>
          <Select value={o.who} onValueChange={(who) => set({ who: who as SheetsFor })}>
            <SelectTrigger id="omr-who" className="mt-1"><SelectValue /></SelectTrigger>
            <SelectContent>{items.map(([v, label]) => <SelectItem key={v} value={v}>{label}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        {o.who !== 'none' && (
          <div>
            <Label htmlFor="omr-spare">Spare sheets</Label>
            <Input id="omr-spare" className="mt-1" type="number" inputMode="numeric" min={0} max={200} value={o.spare} onChange={(e) => set({ spare: Math.min(200, Math.max(0, Math.floor(Number(e.target.value)) || 0)) })} />
          </div>
        )}
      </div>
      {failed && <p role="alert" className="text-sm text-destructive">The students could not be loaded. Close this window and open it again.</p>}
      {students && !all.length && o.who !== 'names' && o.who !== 'none' && <p className="text-sm text-muted-foreground">This exam has no approved students yet. Approve them on the Registrations page, or type names here.</p>}

      {o.who === 'pick' && all.length > 0 && (
        <div className="space-y-2">
          <Label htmlFor="omr-find" className="sr-only">Find students</Label>
          <Input id="omr-find" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Name, or numbers like 12, 15-20" autoComplete="off" />
          <div className="flex items-center justify-between gap-2 text-sm">
            <span role="status" className="text-muted-foreground">{known} of {all.length} chosen</span>
            <Button type="button" variant="ghost" size="sm" disabled={!shown.length} onClick={() => pick(shown.map((s) => s.id), !everyShown)}>{everyShown ? 'Clear' : 'Choose'} {shown.length === all.length ? 'all' : `these ${shown.length}`}</Button>
          </div>
          <ul className="max-h-64 divide-y overflow-y-auto rounded border" aria-label="Students">
            {shown.map((s) => (
              <li key={s.id}>
                <label className="flex min-h-11 cursor-pointer items-center gap-3 px-3 py-1.5 text-sm">
                  <Checkbox checked={picked.has(s.id)} onCheckedChange={(on) => pick([s.id], on === true)} />
                  <span className="min-w-0 flex-1"><span className="block truncate font-medium">{s.name || 'No name'}</span><span className="block truncate text-xs text-muted-foreground">{s.number || 'No number'}</span></span>
                  <span className="shrink-0 text-xs text-muted-foreground">{s.app ? 'RKB app' : 'Website'}</span>
                </label>
              </li>
            ))}
            {!shown.length && <li className="px-3 py-4 text-center text-sm text-muted-foreground">No student found</li>}
          </ul>
        </div>
      )}

      {o.who === 'names' && (
        <div>
          <Label htmlFor="omr-names">Names, one on each line</Label>
          <Textarea id="omr-names" className="mt-1" rows={6} value={o.names} onChange={(e) => set({ names: e.target.value })} placeholder={'Ravi Teja, 0101\nSai Kiran, 0102\nLakshmi'} aria-describedby="omr-names-help" />
          <p id="omr-names-help" className="mt-1 text-sm text-muted-foreground">{typed.length ? `${typed.length} name${typed.length === 1 ? '' : 's'}. ` : ''}A number after a comma is printed too. These students are not registered, so they get no hall ticket or result mail.</p>
          {(owner.length > 0 || twice.length > 0) && (
            <p role="alert" className="mt-2 rounded-md bg-gold/15 px-3 py-2 text-sm">
              {owner.slice(0, 3).map((x) => `Number ${sheetNumber(x.t.number)} already belongs to ${x.s!.name}. `).join('')}{twice.length > 0 && `Number ${twice.slice(0, 5).join(', ')} is there twice. `}Use other numbers, so the sheets are not mixed up.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
