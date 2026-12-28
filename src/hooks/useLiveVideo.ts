import { useEffect } from 'react';
import type { Room } from 'livekit-client';
import { callServer } from '@/lib/supabase';

/** Sends the camera to LiveKit only while a teacher is watching this student, because its free minutes are limited. */
export function useLiveVideo(watched: boolean, examId: string | undefined, sessionId: string | undefined, stream: MediaStream | null) {
  useEffect(() => {
    const camera = stream?.getVideoTracks()[0];
    if (!watched || !examId || !sessionId || !camera) return;
    let room: Room | null = null;
    let over = false;
    (async () => {
      try {
        const [{ Room }, { url, token }] = await Promise.all([
          import('livekit-client'),
          callServer<{ url: string; token: string }>('get-stream-token', { exam_id: examId, session_id: sessionId, role: 'student' }),
        ]);
        if (over) return;
        room = new Room();
        await room.connect(url, token, { autoSubscribe: false });
        if (over) return void room.disconnect();
        // A copy, so ending the live video does not switch the camera off.
        await room.localParticipant.publishTrack(camera.clone(), { name: 'camera', simulcast: false });
      } catch (e) {
        console.error('[live video] could not start:', e);
      }
    })();
    return () => { over = true; room?.disconnect(); };
  }, [watched, examId, sessionId, stream]);
}
