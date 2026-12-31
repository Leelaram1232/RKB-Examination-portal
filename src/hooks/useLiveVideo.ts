import { useEffect, useState } from 'react';
import type { LocalTrack, Room } from 'livekit-client';
import { callServer } from '@/lib/supabase';

const AGAIN_MS = 5_000;

/** Sends a copy of the picture, so ending the live video does not switch the camera or the shared screen off. */
function useSend(room: Room | null, stream: MediaStream | null, name: 'camera' | 'screen') {
  useEffect(() => {
    const original = stream?.getVideoTracks()[0];
    if (!room || !original) return;
    const copy = original.clone();
    let over = false, sent: LocalTrack | undefined;
    const end = () => { if (sent) void room.localParticipant.unpublishTrack(sent, true).catch(() => undefined); copy.stop(); };
    (async () => {
      const { Track } = await import('livekit-client');
      if (over) return;
      const screen = name === 'screen';
      const encoding = screen ? { maxBitrate: 900_000, maxFramerate: 5 } : { maxBitrate: 350_000, maxFramerate: 15 };
      if (screen) copy.contentHint = 'detail'; // letters stay sharp
      const made = await room.localParticipant.publishTrack(copy, {
        name, simulcast: false, source: screen ? Track.Source.ScreenShare : Track.Source.Camera, videoEncoding: encoding, screenShareEncoding: encoding,
      });
      sent = made.track as LocalTrack | undefined;
      if (over) end();
    })().catch((e) => console.error(`[live video] ${name}:`, e));
    return () => { over = true; end(); };
  }, [room, stream, name]);
}

/** Sends the camera and the shared screen to LiveKit only while a teacher is watching this student, because its free minutes are limited. */
export function useLiveVideo(watched: boolean, examId: string | undefined, sessionId: string | undefined, camera: MediaStream | null, screen: MediaStream | null) {
  const [room, setRoom] = useState<Room | null>(null);
  const [round, setRound] = useState(0);
  const anything = !!camera || !!screen;

  useEffect(() => {
    if (!watched || !examId || !sessionId || !anything) return;
    let mine: Room | null = null, over = false, timer = 0;
    const again = () => { if (!over) { setRoom(null); timer = window.setTimeout(() => setRound((n) => n + 1), AGAIN_MS); } };
    (async () => {
      const [{ Room, RoomEvent }, { url, token }] = await Promise.all([
        import('livekit-client'),
        callServer<{ url: string; token: string }>('get-stream-token', { exam_id: examId, session_id: sessionId, role: 'student' }),
      ]);
      if (over) return;
      mine = new Room();
      await mine.connect(url, token, { autoSubscribe: false });
      if (over) return void mine.disconnect();
      mine.on(RoomEvent.Disconnected, again);
      setRoom(mine);
    })().catch((e) => { console.error('[live video] could not start:', e); again(); });
    return () => { over = true; clearTimeout(timer); setRoom(null); void mine?.disconnect(); };
  }, [watched, examId, sessionId, anything, round]);

  useSend(room, camera, 'camera');
  useSend(room, screen, 'screen');
}
