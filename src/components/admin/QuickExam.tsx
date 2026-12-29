import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { useAuth } from '@/contexts/AuthContext';
import { copyExam, createExam } from '@/lib/newExam';
import { duration } from '@/lib/dates';
import { cn } from '@/lib/utils';
import { EXAM_FORMATS, formatQuestions, formatTotal, getFormat } from '../../../supabase/functions/_shared/examFormats';

export interface CopyOf { id: string; exam_name: string; exam_time?: string | null; registration_amount?: number | null }

const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/** "Mock 4" becomes "Mock 5". */
const nextName = (name: string) => (/\d+\s*$/.test(name) ? name.replace(/(\d+)(\s*)$/, (n) => String(Number(n) + 1).padStart(n.trim().length, '0')) : `${name} 2`);

/** A new exam from four answers, or the copy of an exam. Everything else can be changed later in Edit. */
export function QuickExam({ open, onClose, copy }: { open: boolean; onClose: () => void; copy?: CopyOf | null }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [format, setFormat] = useState('');
  const [name, setName] = useState('');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('09:00');
  const [fee, setFee] = useState('0');
  const [camera, setCamera] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setFormat(''); setDate(''); setCamera(true);
    setName(copy ? nextName(copy.exam_name) : '');
    setTime(copy?.exam_time?.slice(0, 5) || '09:00');
    setFee(String(copy?.registration_amount || 0));
  }, [open, copy]);

  const chosen = getFormat(format);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!copy && !chosen) { toast.error('Choose what kind of exam it is'); return; }
    if (new Date(`${date}T${time}`) < new Date()) { toast.error('This date and time is over. Choose a later one.'); return; }
    setBusy(true);
    try {
      const values = { name, date, time, fee: Math.max(0, Number(fee) || 0) };
      let id: string;
      if (copy) {
        const made = await copyExam(copy.id, values, user?.id);
        id = made.id;
        toast.success(`Copied with ${made.questions} question${made.questions === 1 ? '' : 's'}. It is a draft.`);
      } else {
        id = await createExam({ ...values, format, camera }, user?.id);
        toast.success('Exam created as a draft');
      }
      onClose();
      navigate(`/admin/exams/${id}`);
    } catch (err) {
      console.error('[new exam]', err);
      toast.error(`The exam was not saved. ${(err as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-h-[92dvh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{copy ? `Copy ${copy.exam_name}` : 'New exam'}</DialogTitle>
          <DialogDescription>{copy ? 'Settings, subjects and all questions are copied. Students and results are not.' : 'Students see it when you open the registration.'}</DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="space-y-5">
          {!copy && (
            <fieldset>
              <legend className="mb-2 text-sm font-medium">Kind of exam</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {EXAM_FORMATS.map((f) => (
                  <button key={f.id} type="button" aria-pressed={format === f.id}
                    onClick={() => { setFormat(f.id); setName((n) => (!n || EXAM_FORMATS.some((x) => n === `${x.name} Mock`) ? `${f.name} Mock` : n)); }}
                    className={cn('rounded-md border px-3 py-2.5 text-left text-sm transition-[border-color,box-shadow,transform] active:scale-[0.98]', format === f.id ? 'border-gold shadow-[inset_0_0_0_1px_hsl(var(--gold))]' : 'hover:border-foreground/40')}>
                    <span className="block font-medium">{f.name}</span>
                    <span className="text-xs text-muted-foreground">{formatQuestions(f)} questions, {formatTotal(f)} marks, {duration(f.minutes)}</span>
                  </button>
                ))}
              </div>
            </fieldset>
          )}
          <div className="space-y-1.5"><Label htmlFor="q-name">Name</Label><Input id="q-name" required maxLength={200} value={name} onChange={(e) => setName(e.target.value)} /></div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div className="space-y-1.5"><Label htmlFor="q-date">Date</Label><Input id="q-date" type="date" required min={isoDay(new Date())} value={date} onChange={(e) => setDate(e.target.value)} /></div>
            <div className="space-y-1.5"><Label htmlFor="q-time">Start</Label><Input id="q-time" type="time" required value={time} onChange={(e) => setTime(e.target.value)} /></div>
            <div className="col-span-2 space-y-1.5 sm:col-span-1"><Label htmlFor="q-fee">Fee in ₹, 0 is free</Label><Input id="q-fee" type="number" inputMode="numeric" min={0} value={fee} onChange={(e) => setFee(e.target.value)} /></div>
          </div>
          {!copy && Number(fee) > 0 && <p className="text-sm text-muted-foreground">RKB app students write it free. You can set a fee for them in Edit exam.</p>}
          {!copy && <label className="flex items-center justify-between gap-4 text-sm"><span>Check the camera and microphone during the exam</span><Switch checked={camera} onCheckedChange={setCamera} /></label>}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
            {copy ? <span /> : <Link to="/admin/exams/new" onClick={onClose} className="text-sm underline underline-offset-4">Another kind of exam, or all settings</Link>}
            <Button type="submit" disabled={busy}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{copy ? (busy ? 'Copying' : 'Copy exam') : 'Create exam'}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
