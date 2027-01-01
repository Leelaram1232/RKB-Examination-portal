import { useEffect, useMemo, useState } from 'react';
import { Loader2, Smartphone } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import type { SendExam } from '@/lib/appSync';
import { clock, shortDate } from '@/lib/dates';
import { supabase } from '@/integrations/supabase/client';
import { invokeExternalFunction } from '@/lib/supabase';
import { cn } from '@/lib/utils';

interface Student { id: string; full_name: string; batch: string | null }
type Mode = 'batches' | 'students' | 'all';

const many = (n: number) => `${n} student${n === 1 ? '' : 's'}`;
const turn = (list: string[], item: string) => (list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);

/** Gives an exam made here to students of the RKB app: the app gets the test and sends its results back there. */
export function SendToApp({ exam, onClose, onSent }: { exam: SendExam; onClose: () => void; onSent: () => void }) {
  const [students, setStudents] = useState<Student[] | null>(null), [failed, setFailed] = useState(''), [attempt, setAttempt] = useState(0);
  const [mode, setMode] = useState<Mode>('batches'), [batches, setBatches] = useState<string[]>([]), [picked, setPicked] = useState<string[]>([]);
  const [find, setFind] = useState(''), [tell, setTell] = useState(true), [sending, setSending] = useState(false);

  useEffect(() => {
    let here = true;
    setFailed(''); setStudents(null);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    void invokeExternalFunction<any>('publish-results', { action: 'app_students' }).then(({ data, error }) => {
      if (!here) return;
      if (error || !data?.success || !Array.isArray(data.students)) setFailed(data?.error || 'The students of the RKB app could not be loaded.');
      else setStudents(data.students);
    });
    return () => { here = false; };
  }, [attempt]);

  // Who registered here cannot be told from a name in the app, so the admin has to look.
  const [registered, setRegistered] = useState(0), [fee, setFee] = useState<number | null>(null);
  useEffect(() => {
    let here = true;
    void supabase.from('registrations').select('id', { count: 'exact', head: true }).eq('exam_id', exam.id).then(({ count }) => here && setRegistered(count ?? 0));
    void supabase.from('exams').select('*').eq('id', exam.id).maybeSingle().then(({ data }) => {
      const e = data as { registration_type?: string | null; registration_amount?: number | null; app_student_fee?: number | null } | null;
      if (here && e?.registration_type === 'paid') setFee(Math.min(Number(e.app_student_fee) || 0, Number(e.registration_amount) || 0));
    });
    return () => { here = false; };
  }, [exam.id]);

  const all = useMemo(() => students ?? [], [students]);
  const inBatch = useMemo(() => {
    const count = new Map<string, number>();
    for (const s of all) if (s.batch?.trim()) count.set(s.batch.trim(), (count.get(s.batch.trim()) ?? 0) + 1);
    return [...count].sort((a, b) => a[0].localeCompare(b[0]));
  }, [all]);
  const words = find.trim().toLowerCase(), shown = all.filter((s) => `${s.full_name} ${s.batch ?? ''}`.toLowerCase().includes(words));
  const everyShown = shown.length > 0 && shown.every((s) => picked.includes(s.id));
  const reached = mode === 'all' ? all.length : mode === 'students' ? picked.length : inBatch.filter(([b]) => batches.includes(b)).reduce((n, [, c]) => n + c, 0);

  const send = async () => {
    setSending(true);
    const audience = mode === 'students' ? { student_ids: picked } : { batch: mode === 'all' ? 'All' : batches.join(', ') };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data, error } = await invokeExternalFunction<any>('publish-results', { exam_id: exam.id, action: 'send_to_app', audience, tell });
    if (error || !data?.success) {
      // The two servers may have connected the exam before something went wrong.
      const { data: now } = await supabase.from('exams').select('*').eq('id', exam.id).maybeSingle();
      setSending(false);
      if (!(now as { app_test_id?: string | null } | null)?.app_test_id) return void toast.error(`${data?.error || 'The exam could not be sent.'} Press Send again: it is not sent twice.`, { duration: 10000 });
      toast.warning('The exam is in the RKB app, but perhaps not for all students. Open Tests in the RKB app and press "Send again" on this exam.', { duration: 15000 });
      return onSent();
    }
    setSending(false);
    toast.success(`The exam is in the RKB app for ${many(data.students ?? reached)}.`);
    onSent();
  };

  return (
    <Dialog open onOpenChange={(on) => !on && !sending && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Send to RKB app</DialogTitle>
          <DialogDescription>{exam.exam_name}, {shortDate(exam.exam_date)}, {clock(exam.exam_time)}</DialogDescription>
        </DialogHeader>
        {failed ? (
          <div role="alert" className="space-y-3 text-sm"><p>{failed}</p><Button variant="outline" size="sm" onClick={() => setAttempt((n) => n + 1)}>Try again</Button></div>
        ) : !students ? (
          <p role="status" className="flex items-center gap-2 py-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Loading the students of the RKB app</p>
        ) : (
          <div className="space-y-4">
            <div role="group" aria-label="Who writes this exam" className="grid grid-cols-3 rounded-md border p-0.5">
              {([['batches', 'Batches'], ['students', 'Choose'], ['all', 'Everyone']] as [Mode, string][]).map(([m, label]) => (
                <button key={m} type="button" aria-pressed={m === mode} onClick={() => setMode(m)} className={cn('min-h-10 rounded px-2 text-sm transition-colors', m === mode ? 'bg-primary font-medium text-primary-foreground' : 'text-muted-foreground hover:text-foreground')}>{label}</button>
              ))}
            </div>
            {mode === 'batches' && (
              <ul className="max-h-64 divide-y overflow-y-auto rounded border" aria-label="Batches">
                {inBatch.map(([b, n]) => (
                  <li key={b}><label className="flex min-h-11 cursor-pointer items-center gap-3 px-3 py-1.5 text-sm"><Checkbox checked={batches.includes(b)} onCheckedChange={() => setBatches(turn(batches, b))} /><span className="min-w-0 flex-1 break-words">{b}</span><span className="text-xs text-muted-foreground">{many(n)}</span></label></li>
                ))}
                {!inBatch.length && <li className="px-3 py-4 text-center text-sm text-muted-foreground">No batches in the RKB app</li>}
              </ul>
            )}
            {mode === 'students' && (
              <div className="space-y-2">
                <Input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Search by name or batch" aria-label="Search students" autoComplete="off" />
                <div className="flex items-center justify-between gap-2 text-sm">
                  <span role="status" className="text-muted-foreground">{picked.length} of {all.length} chosen</span>
                  <Button type="button" variant="ghost" size="sm" disabled={!shown.length} onClick={() => { const ids = shown.map((s) => s.id); setPicked(everyShown ? picked.filter((id) => !ids.includes(id)) : [...new Set([...picked, ...ids])]); }}>{everyShown ? 'Clear' : 'Choose'} these {shown.length}</Button>
                </div>
                <ul className="max-h-56 divide-y overflow-y-auto rounded border" aria-label="Students">
                  {shown.map((s) => (
                    <li key={s.id}><label className="flex min-h-11 cursor-pointer items-center gap-3 px-3 py-1.5 text-sm"><Checkbox checked={picked.includes(s.id)} onCheckedChange={() => setPicked(turn(picked, s.id))} /><span className="min-w-0 flex-1 break-words">{s.full_name}</span><span className="text-xs text-muted-foreground">{s.batch}</span></label></li>
                  ))}
                  {!shown.length && <li className="px-3 py-4 text-center text-sm text-muted-foreground">No student found</li>}
                </ul>
              </div>
            )}
            {fee !== null && <p className="text-sm">{fee ? `Students of the RKB app pay ₹${fee} for this exam.` : 'This exam is free for students of the RKB app.'} You can change it in Edit Exam.</p>}
            {registered > 0 && <p className="rounded-md bg-gold/15 px-3 py-2 text-sm">{many(registered)} already registered on this website. Do not choose the same students here, or they are in the exam twice.</p>}
            <label className="flex cursor-pointer items-center justify-between gap-4 border-t pt-4 text-sm">
              <span><span className="block font-medium">Tell the students now</span><span className="block text-muted-foreground">A notification in the app and an email with the exam details.</span></span>
              <Switch aria-label="Tell the students now" checked={tell} onCheckedChange={setTell} />
            </label>
            <p className="text-sm text-muted-foreground">Registration on this website stays open as it is. When you publish the results, the marks of these students go to the app.</p>
          </div>
        )}
        <DialogFooter className="gap-2">
          <Button variant="outline" disabled={sending} onClick={onClose}>Cancel</Button>
          <Button disabled={!reached || sending} onClick={() => void send()}>{sending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Smartphone className="mr-2 h-4 w-4" />}{sending ? 'Sending' : reached ? `Send to ${many(reached)}` : 'Send'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
