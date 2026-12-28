import { useCallback, useEffect, useState } from 'react';
import { format } from 'date-fns';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Loading } from '@/components/Loading';
import { supabase } from '@/integrations/supabase/client';
import { cancelWarning, eventLabel, signPictures, type ExamEvent } from '@/lib/liveExam';

/** One warning or note, with the picture, what the second AI said and a way to cancel it. */
export function EventLine({ sessionId, event: e, url, onChange }: { sessionId: string; event: ExamEvent; url?: string; onChange: () => void }) {
  const [busy, setBusy] = useState(false);
  const cancel = async () => {
    setBusy(true);
    try {
      if (await cancelWarning(sessionId, e.id!)) toast.success('Cancelled. It no longer counts.');
      onChange();
    } catch (err) { toast.error((err as Error).message); }
    setBusy(false);
  };
  const counted = e.counted !== false;
  return (
    <div className="flex gap-3 text-sm">
      {url && <a href={url} target="_blank" rel="noreferrer" className="shrink-0"><img src={url} alt={`Camera at: ${e.type}`} className="h-20 w-28 rounded border bg-muted object-cover" /></a>}
      <div className="min-w-0 flex-1 space-y-1">
        <p className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{e.type || 'Warning'}</span>
          <Badge variant={counted ? 'destructive' : 'secondary'}>{eventLabel(e)}</Badge>
          {e.check && <Badge variant="outline">{e.check === 'agrees' ? 'Second AI sees it too' : 'Second AI does not see it'}</Badge>}
        </p>
        <p className="text-xs text-muted-foreground">{e.timestamp ? format(new Date(e.timestamp), 'p') : ''}{e.details && !/^client count/.test(e.details) ? `, ${e.details}` : ''}</p>
        {counted && e.id && <Button size="sm" variant="outline" disabled={busy} onClick={cancel}>Cancel this warning</Button>}
      </div>
    </div>
  );
}

/** Everything recorded about one student during the exam. */
export function StudentRecord({ sessionId, name, onClose, onChange }: { sessionId: string; name: string; onClose: () => void; onChange?: () => void }) {
  const [events, setEvents] = useState<ExamEvent[] | null>(null);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const load = useCallback(async () => {
    const { data, error } = await supabase.from('exam_sessions').select('proctoring_violations').eq('id', sessionId).maybeSingle();
    if (error) toast.error(error.message);
    const list = (Array.isArray(data?.proctoring_violations) ? data.proctoring_violations : []) as unknown as ExamEvent[];
    setUrls(await signPictures(list.filter((e) => e.picture).map((e) => `${sessionId}/${e.picture}`)));
    setEvents([...list].reverse());
  }, [sessionId]);
  useEffect(() => { load(); }, [load]);
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{name}</DialogTitle>
          <DialogDescription>Warnings and notes, the newest first.</DialogDescription>
        </DialogHeader>
        {!events ? <Loading className="min-h-[8rem]" /> : events.length === 0 ? <p className="py-6 text-center text-muted-foreground">Nothing was recorded.</p> : (
          <ul className="divide-y">
            {events.map((e, i) => (
              <li key={e.id ?? i} className="py-3"><EventLine sessionId={sessionId} event={e} url={urls[`${sessionId}/${e.picture}`]} onChange={() => { load(); onChange?.(); }} /></li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
