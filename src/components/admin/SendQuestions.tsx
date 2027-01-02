import { useEffect, useState } from 'react';
import { Loader2, Send } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { supabase } from '@/integrations/supabase/client';
import { tellAppExamChanged } from '@/lib/appSync';
import { Refused } from '@/lib/arrangeQuestions';
import { sendQuestions, type Sent } from '@/lib/sendQuestions';

interface Exam { id: string; exam_name: string; exam_code: string; app_test_id?: string | null }
interface Props { open: boolean; onOpenChange: (open: boolean) => void; examId: string; ids: string[]; onSent: (sent: Sent, toApp: boolean) => void; onChanged: () => Promise<unknown> }

/** Asks for the other exam and sends the ticked questions there. */
export function SendQuestions({ open, onOpenChange, examId, ids, onSent, onChanged }: Props) {
  const [exams, setExams] = useState<Exam[] | null>(null);
  const [to, setTo] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    let here = true;
    setTo('');
    supabase.from('exams').select('*').neq('id', examId).order('exam_date', { ascending: false }).then(({ data, error }) => {
      if (!here) return;
      if (error) toast.error('The exams could not be read. Close this and try again.');
      setExams((data as unknown as Exam[]) ?? []);
    });
    return () => { here = false; };
  }, [open, examId]);

  const n = `${ids.length} question${ids.length === 1 ? '' : 's'}`;
  const send = async () => {
    const exam = exams!.find((e) => e.id === to)!;
    setBusy(true);
    try {
      const sent = await sendQuestions(examId, exam.id, exam.exam_name, ids);
      toast.success(sent.change.text);
      if (exam.app_test_id && sent.added.length) void tellAppExamChanged(exam.id);
      onSent(sent, !!exam.app_test_id);
      onOpenChange(false);
    } catch (e) {
      toast.error(e instanceof Refused ? e.message : `${(e as Error).message}. Check the list and try again.`);
    }
    await onChanged();
    setBusy(false);
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!busy) onOpenChange(o); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Send {n} to another exam</DialogTitle>
          <DialogDescription>They leave this exam and go into the one you choose, with their pictures, answers and solutions. They get the marks of that exam.</DialogDescription>
        </DialogHeader>
        {exams && !exams.length ? <p className="text-sm text-muted-foreground">There is no other exam yet. Create one on the Exams page first.</p> : (
          <div>
            <Label htmlFor="send-to">Exam</Label>
            <Select value={to} onValueChange={setTo} disabled={busy || !exams}>
              <SelectTrigger id="send-to" className="mt-1"><SelectValue placeholder={exams ? 'Choose an exam' : 'Loading exams'} /></SelectTrigger>
              <SelectContent>{exams?.map((e) => <SelectItem key={e.id} value={e.id}>{e.exam_name} ({e.exam_code})</SelectItem>)}</SelectContent>
            </Select>
          </div>
        )}
        <DialogFooter className="gap-2 sm:space-x-0">
          <Button variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={busy || !to || !ids.length} onClick={send}>{busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}Send {n}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
