import { useCallback, useEffect, useState } from 'react';
import { format } from 'date-fns';
import { toast } from 'sonner';
import { PhotoViewer, type Photo } from '@/components/admin/PhotoViewer';
import { ClipButton, loadClips, type Clip } from '@/components/admin/WarningVideos';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Loading } from '@/components/Loading';
import { supabase } from '@/integrations/supabase/client';
import { facts, inWords } from '../../../supabase/functions/_shared/warningText';
import { cancelWarning, eventLabel, signPictures, type ExamEvent } from '@/lib/liveExam';

/** One warning or note, with the picture, what the second AI said and a way to cancel it. */
export function EventLine({ sessionId, event: e, url, clips, onZoom, onChange }: { sessionId: string; event: ExamEvent; url?: string; clips?: Clip[]; onZoom: () => void; onChange: () => void }) {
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
      {url && <button type="button" onClick={onZoom} aria-label="Show the photo large" className="h-20 w-28 shrink-0 cursor-zoom-in overflow-hidden rounded border bg-muted"><img src={url} alt={`Camera at: ${e.type}`} className="h-full w-full object-cover" /></button>}
      <div className="min-w-0 flex-1 space-y-1">
        <p className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{e.type || 'Warning'}</span>
          <Badge variant={counted ? 'destructive' : 'secondary'}>{eventLabel(e)}</Badge>
          {e.check && <Badge variant="outline">{e.check === 'agrees' ? 'Second AI sees it too' : 'Second AI does not see it'}</Badge>}
        </p>
        <p className="text-muted-foreground">{inWords(e.type)}</p>
        <p className="text-xs text-muted-foreground">{[e.timestamp ? format(new Date(e.timestamp), 'pp') : '', ...facts(e)].filter(Boolean).join(' · ')}</p>
        <div className="flex flex-wrap items-center gap-2">
          {!!clips?.length && <ClipButton title={e.type || 'Warning'} clips={clips} />}
          {counted && e.id && <Button size="sm" variant="outline" disabled={busy} onClick={cancel}>Cancel this warning</Button>}
        </div>
      </div>
    </div>
  );
}

/** The photos taken with warnings, the newest first. */
export const eventPhotos = (sessionId: string, events: ExamEvent[], urls: Record<string, string>): Photo[] =>
  events.flatMap((e) => {
    const url = e.picture && urls[`${sessionId}/${e.picture}`];
    return url ? [{ key: e.picture!, url, title: e.type || 'Warning', note: e.timestamp ? format(new Date(e.timestamp), 'p') : undefined }] : [];
  });

/** Everything recorded about one student during the exam. */
export function StudentRecord({ sessionId, name, onClose, onChange }: { sessionId: string; name: string; onClose: () => void; onChange?: () => void }) {
  const [events, setEvents] = useState<ExamEvent[] | null>(null);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [zoom, setZoom] = useState<string | null>(null);
  const [clips, setClips] = useState<Record<string, Clip[]>>({});
  const load = useCallback(async () => {
    const { data, error } = await supabase.from('exam_sessions').select('proctoring_violations').eq('id', sessionId).maybeSingle();
    if (error) toast.error(error.message);
    const list = (Array.isArray(data?.proctoring_violations) ? data.proctoring_violations : []) as unknown as ExamEvent[];
    setUrls(await signPictures(list.filter((e) => e.picture).map((e) => `${sessionId}/${e.picture}`)));
    setClips(await loadClips(sessionId));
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
              <li key={e.id ?? i} className="py-3"><EventLine sessionId={sessionId} event={e} url={urls[`${sessionId}/${e.picture}`]} clips={clips[e.id ?? '']} onZoom={() => setZoom(e.picture!)} onChange={() => { load(); onChange?.(); }} /></li>
            ))}
          </ul>
        )}
        {zoom && <PhotoViewer name={name} photos={eventPhotos(sessionId, events ?? [], urls)} at={zoom} onChange={setZoom} onClose={() => setZoom(null)} />}
      </DialogContent>
    </Dialog>
  );
}
