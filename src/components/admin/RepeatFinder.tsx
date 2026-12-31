import { useMemo, useState } from 'react';
import { CopyX, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { MathRenderer } from '@/components/exam/MathRenderer';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { supabase } from '@/integrations/supabase/client';
import { repeatGroups } from '@/lib/repeats';
import { chunks, examSessions } from '@/lib/rows';
import { withoutTables } from '../../../supabase/functions/_shared/tables';

interface Question {
  id: string; question_number: number; question_text: string; question_type?: string | null; image_url?: string | null; section_name: string;
  option_a?: string | null; option_b?: string | null; option_c?: string | null; option_d?: string | null;
}

/** Shows only when an exam has a question more than once. The first one is kept, the teacher ticks which of the others go. */
export function RepeatFinder({ examId, questions, onChanged }: { examId: string; questions: Question[]; onChanged: () => Promise<unknown> | void }) {
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const groups = useMemo(() => repeatGroups(questions.map((q) => ({ text: q.question_text, options: [q.option_a, q.option_b, q.option_c, q.option_d], type: q.question_type, picture: !!q.image_url }))), [questions]);
  const count = groups.reduce((n, g) => n + g.others.length, 0);
  if (!count && !open) return null;

  const show = () => {
    // Only real copies are ticked. One that is only alike may be wanted.
    setPicked(new Set(groups.flatMap((g) => g.others.filter((o) => o.kind === 'same').map((o) => questions[o.at].id))));
    setOpen(true);
  };
  const remove = async () => {
    setBusy(true);
    let tried = false;
    try {
      if ((await examSessions(examId, 'id, registration_id')).length) throw new Error('Students have already started this exam, so no question can be deleted here any more.');
      tried = true;
      for (const ids of chunks([...picked])) {
        const { error } = await supabase.from('questions').delete().in('id', ids);
        if (error) throw new Error(error.message);
      }
      toast.success(`${picked.size} repeated question${picked.size === 1 ? '' : 's'} deleted`);
      setOpen(false);
    } catch (e) { toast.error((e as Error).message); }
    if (tried) await onChanged();
    setBusy(false);
  };
  const line = (q: Question) => <div className="min-w-0 flex-1 text-sm"><span className="mr-1.5 font-medium">{q.question_number}.</span><span className="line-clamp-3"><MathRenderer content={withoutTables(q.question_text || 'Only a picture')} /></span></div>;

  return (
    <>
      <Button variant="outline" onClick={show} className="flex-1 border-warning xl:flex-none"><CopyX className="mr-2 h-4 w-4 text-warning" />Repeated questions ({count})</Button>
      <Dialog open={open} onOpenChange={(o) => { if (!busy) setOpen(o); }}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Repeated questions</DialogTitle>
            <DialogDescription>The first of each group stays. Tick the ones to delete.</DialogDescription>
          </DialogHeader>
          <ul className="divide-y rounded border">
            {groups.map((g) => (
              <li key={questions[g.first].id} className="space-y-3 px-4 py-3">
                {line(questions[g.first])}
                {g.others.map((o) => { const q = questions[o.at]; return (
                  <label key={q.id} className="flex items-start gap-3 border-l-2 border-warning pl-3">
                    <Checkbox className="mt-0.5" checked={picked.has(q.id)} disabled={busy} aria-label={`Delete question ${q.question_number}`}
                      onCheckedChange={(on) => setPicked((s) => { const n = new Set(s); if (on) n.add(q.id); else n.delete(q.id); return n; })} />
                    {line(q)}
                    <Badge variant={o.kind === 'same' ? 'destructive' : 'secondary'} className="shrink-0">{o.kind === 'same' ? 'The same' : 'Very alike'}</Badge>
                  </label>
                ); })}
              </li>
            ))}
          </ul>
          <DialogFooter className="gap-2 sm:space-x-0">
            <Button variant="outline" disabled={busy} onClick={() => setOpen(false)}>Close</Button>
            <Button variant="destructive" disabled={busy || !picked.size} onClick={remove}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Delete {picked.size} for good</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
