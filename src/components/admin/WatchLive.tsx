import { useEffect, useRef, useState } from 'react';
import type { RemoteTrackPublication, RemoteParticipant, Room } from 'livekit-client';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { callServer } from '@/lib/supabase';
import { watchStudent } from '@/lib/liveExam';

const RENEW_MS = 30_000; // the student stops sending 75 seconds after the last renewal
const PATIENCE_MS = 45_000;

/** Live video of one student. Their camera is sent only while this is open, so the free LiveKit minutes last. */
export function WatchLive({ examId, sessionId, name, onClose }: { examId: string; sessionId: string; name: string; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState('Connecting to the camera');

  useEffect(() => {
    let room: Room | null = null;
    let over = false;
    const problem = (e: unknown) => { if (!over) setState(`Live video does not work: ${(e as Error)?.message || 'unknown problem'}`); };
    const patience = setTimeout(() => setState((s) => (s ? 'No video yet. The student may be offline or have the camera off.' : s)), PATIENCE_MS);
    (async () => {
      try {
        const [{ Room, RoomEvent }, { url, token }] = await Promise.all([
          import('livekit-client'),
          callServer<{ url: string; token: string }>('get-stream-token', { exam_id: examId, session_id: `admin-${crypto.randomUUID()}`, role: 'admin' }),
        ]);
        if (over) return;
        room = new Room();
        const take = (pub: RemoteTrackPublication, who: RemoteParticipant) => { if (who.identity === sessionId) pub.setSubscribed(true); };
        room.on(RoomEvent.TrackPublished, take);
        room.on(RoomEvent.TrackSubscribed, (track, _pub, who) => {
          if (who.identity !== sessionId || !video.current) return;
          track.attach(video.current);
          setState('');
        });
        room.on(RoomEvent.TrackUnsubscribed, (_track, _pub, who) => { if (who.identity === sessionId && !over) setState('The video stopped. Waiting for it to come back'); });
        await room.connect(url, token, { autoSubscribe: false });
        if (over) return void room.disconnect();
        room.remoteParticipants.forEach((who) => who.trackPublications.forEach((pub) => take(pub as RemoteTrackPublication, who)));
        await watchStudent(sessionId, true);
      } catch (e) { problem(e); }
    })();
    const renew = setInterval(() => { watchStudent(sessionId, true, false).catch(problem); }, RENEW_MS);
    return () => {
      over = true;
      clearInterval(renew);
      clearTimeout(patience);
      room?.disconnect();
      watchStudent(sessionId, false).catch(() => {});
    };
  }, [examId, sessionId]);

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>{name}, live</DialogTitle>
          <DialogDescription>Close this when you have seen enough. It uses your free LiveKit minutes.</DialogDescription>
        </DialogHeader>
        <div className="relative aspect-[4/3] overflow-hidden rounded bg-black">
          <video ref={video} autoPlay playsInline muted className="h-full w-full object-contain" />
          {state && <p role="status" className="absolute inset-0 flex items-center justify-center p-6 text-center text-white">{state}</p>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
