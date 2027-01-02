import { useCallback, useEffect, useState } from 'react';
import { Film, Loader2, Mail } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { supabase } from '@/integrations/supabase/client';
import { warningOf } from '../../../supabase/functions/_shared/warningText';
import { sendWaitingClips } from '@/lib/warningClips';

export interface Clip { record_id: string; kind: 'camera' | 'screen'; path: string; mailed_at: string | null }

/** The videos of one student's warnings, by warning. An older database has none. */
export async function loadClips(sessionId: string): Promise<Record<string, Clip[]>> {
  const { data } = await supabase.from('warning_clips' as never).select('record_id, kind, path, mailed_at').eq('session_id', sessionId).order('kind');
  const out: Record<string, Clip[]> = {};
  for (const clip of (data ?? []) as unknown as Clip[]) (out[warningOf(clip.record_id)] ??= []).push(clip);
  return out;
}

/** Plays the videos of one warning. After they were mailed only the mail has them. */
export function ClipButton({ title, clips }: { title: string; clips: Clip[] }) {
  const [open, setOpen] = useState(false);
  const [urls, setUrls] = useState<Record<string, string> | null>(null);
  if (clips.every((c) => c.mailed_at)) return <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground"><Mail className="h-3.5 w-3.5" />Video sent by mail</span>;
  const show = async () => {
    setUrls(null);
    setOpen(true);
    const { data } = await supabase.storage.from('warning-clips').createSignedUrls(clips.map((c) => c.path), 600);
    setUrls(Object.fromEntries((data ?? []).filter((d) => d.signedUrl && d.path).map((d) => [d.path!, d.signedUrl])));
  };
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => void show()}><Film className="mr-1.5 h-4 w-4" />Watch video</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-4xl">
          <DialogTitle className="pr-8">{title}</DialogTitle>
          <DialogDescription>From just before the warning to a few seconds after it. It has sound when the microphone was on.</DialogDescription>
          {!urls ? <Loader2 className="mx-auto my-10 h-6 w-6 animate-spin" /> : Object.keys(urls).length === 0 ? <p className="py-6 text-center text-sm text-muted-foreground">The video is not here yet, or it was just mailed.</p> : (
            <div className="grid gap-3 md:grid-cols-2">
              {clips.filter((c) => urls[c.path]).map((c) => (
                <figure key={c.path}>
                  <video src={urls[c.path]} controls muted={c.kind === 'screen' && clips.length > 1} playsInline autoPlay className="aspect-video w-full rounded border bg-black object-contain" />
                  <figcaption className="mt-1 text-sm text-muted-foreground">{c.kind === 'camera' ? 'Camera' : 'Screen'}</figcaption>
                </figure>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

/** How many videos are not mailed yet, and a button to send them. Nothing when there are none. */
export function WaitingVideos({ examId, refresh }: { examId?: string; /** Counts again when this changes. */ refresh?: unknown }) {
  const [waiting, setWaiting] = useState(0);
  const [busy, setBusy] = useState(false);
  const count = useCallback(async () => {
    let q = supabase.from('warning_clips' as never).select('id', { count: 'exact', head: true }).is('mailed_at', null);
    if (examId) q = q.eq('exam_id', examId);
    setWaiting((await q).count ?? 0);
  }, [examId]);
  useEffect(() => { void count(); }, [count, refresh]);
  if (!waiting) return null;
  const send = async () => {
    setBusy(true);
    try {
      const { sent, problem } = await sendWaitingClips({ exam_id: examId, force: true });
      if (problem) toast.error(problem);
      else if (sent) toast.success(`${sent} video${sent === 1 ? '' : 's'} mailed`);
      else toast.info('Nothing to send yet. Videos go out after a student has submitted.');
    } catch (e) { toast.error((e as Error).message); }
    await count();
    setBusy(false);
  };
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded border bg-card px-4 py-3 text-sm">
      <p><strong>{waiting} warning video{waiting === 1 ? '' : 's'}</strong> not mailed yet. They go out by themselves after each student submits.</p>
      <Button size="sm" variant="outline" disabled={busy} onClick={() => void send()}>{busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Mail className="mr-1.5 h-4 w-4" />}Send now</Button>
    </div>
  );
}
